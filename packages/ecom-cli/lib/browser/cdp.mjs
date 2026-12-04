import fs from 'node:fs/promises';
import path from 'node:path';
import {fail} from '../common.mjs';

export async function cdpCommand(command, options) {
  if (!options.profile || !path.isAbsolute(options.profile)) {
    throw fail('INVALID_ARGUMENT', 'Specify the absolute Ecom Dev --profile path');
  }
  const target = options['cdp-target'];
  if (command === 'snapshot' && !/^[\da-f]{32}$/i.test(target ?? ''))
    throw fail('INVALID_ARGUMENT', 'Select a page target ID from cdp tabs');
  let endpoint;
  try {
    const file = path.join(options.profile, 'DevToolsActivePort');
    const info = await fs.lstat(file);
    if (!info.isFile() || info.size > 256) throw new Error();
    endpoint = (await fs.readFile(file, 'utf8')).trim().split(/\r?\n/);
  } catch {
    throw fail('CDP_NOT_ENABLED', 'No CDP endpoint in this profile. Start Ecom Dev in CDP mode.');
  }
  const [rawPort, browserPath] = endpoint;
  const port = Number(rawPort);
  if (!/^\d{1,5}$/.test(rawPort) || port < 1 || port > 65535 ||
      !/^\/devtools\/browser\/[\da-f-]+$/i.test(browserPath ?? '')) {
    throw fail('CDP_ENDPOINT_INVALID', 'Invalid Ecom CDP endpoint record');
  }
  const host = '127.0.0.1:' + port;
  const httpUrl = 'http://' + host;
  const webSocketDebuggerUrl = 'ws://' + host + browserPath;
  async function read(route) {
    try {
      const response = await fetch(httpUrl + route, {redirect: 'error', signal: AbortSignal.timeout(3000)});
      if (!response.ok) throw new Error();
      return await response.json();
    } catch {
      throw fail('CDP_UNREACHABLE', 'Ecom CDP did not respond on loopback');
    }
  }
  const version = await read('/json/version');
  if (version.webSocketDebuggerUrl !== webSocketDebuggerUrl) {
    throw fail('CDP_ENDPOINT_INVALID', 'The live CDP endpoint does not match the selected profile');
  }
  if (command === 'endpoint') return {ok: true, httpUrl, webSocketDebuggerUrl};
  if (command === 'tabs') return {ok: true, targets: await read('/json/list')};
  if (command === 'snapshot') {
    const targets = await read('/json/list');
    if (!targets.some(entry => entry.id === target && entry.type === 'page'))
      throw fail('CDP_PAGE_UNAVAILABLE', 'Select a live page from cdp tabs');
    return pageSnapshot('ws://' + host + '/devtools/page/' + target, target);
  }
  const method = options['cdp-method'];
  if (!/^[A-Za-z]+\.[A-Za-z][A-Za-z0-9]*$/.test(method ?? '') ||
      (target && !/^[\da-f]+$/i.test(target))) {
    throw fail('INVALID_ARGUMENT', 'Specify a CDP Domain.method and optionally a target ID from cdp tabs');
  }
  let params;
  try {
    params = JSON.parse(options['params-json'] ?? '{}');
    if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error();
  } catch {
    throw fail('INVALID_ARGUMENT', 'CDP parameters must be a JSON object');
  }
  const url = target ? 'ws://' + host + '/devtools/page/' + target : webSocketDebuggerUrl;
  const socket = new WebSocket(url);
  try {
    const result = await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(fail('CDP_TIMEOUT', 'No CDP reply; execution outcome is unknown')), 15000);
      const finish = (error, value) => {
        clearTimeout(deadline);
        if (error) reject(error);
        else resolve(value);
      };
      socket.addEventListener('open', () => socket.send(JSON.stringify({id: 1, method, params})), {once: true});
      socket.addEventListener('message', event => {
        const reply = JSON.parse(event.data);
        if (reply.id !== 1) return;
        if (reply.error) finish(fail('CDP_COMMAND_FAILED', reply.error.message));
        else finish(null, reply.result);
      });
      socket.addEventListener('error', () => finish(fail('CDP_DISCONNECTED', 'CDP socket failed; check the target before retrying')), {once: true});
      socket.addEventListener('close', () => finish(fail('CDP_DISCONNECTED', 'CDP socket closed before reply')), {once: true});
    });
    return {ok: true, result};
  } finally {
    socket.close();
  }
}

async function pageSnapshot(url, targetId) {
  return withCdpTarget(url, () => {}, async request => {
    const before = (await request('Page.getFrameTree')).frameTree?.frame;
    if (!before?.loaderId || !/^https?:\/\//i.test(before.url))
      throw fail('CDP_PAGE_UNAVAILABLE', 'Select a loaded HTTP or HTTPS page');
    const {nodes} = await request('Accessibility.getFullAXTree', {frameId:before.id});
    const after = (await request('Page.getFrameTree')).frameTree?.frame;
    if (after?.id !== before.id || after.loaderId !== before.loaderId || after.url !== before.url)
      throw fail('CDP_PAGE_CHANGED', 'The page navigated during capture; inspect the target and retry');

    const byId = new Map(nodes.map(node => [node.nodeId, node]));
    const roots = nodes.filter(node => !byId.has(node.parentId)).reverse();
    const pending = roots.map(node => ({node, depth:0}));
    const entries = [];
    while (pending.length) {
      const {node, depth} = pending.pop();
      const role = node.role?.value;
      const rawName = node.name?.value;
      const name = typeof rawName === 'string' ? rawName.trim().slice(0, 400) : '';
      const include = !node.ignored && typeof role === 'string' && role !== 'InlineTextBox' &&
        (name || !['generic', 'none'].includes(role));
      if (include) {
        if (entries.length === 250)
          return {ok:true, targetId, url:before.url, entries, truncated:true};
        entries.push({role, name, depth});
      }
      if (role === 'textbox' || role === 'searchbox') continue;
      for (const id of (node.childIds ?? []).slice().reverse()) {
        const child = byId.get(id);
        if (child) pending.push({node:child, depth:include ? depth + 1 : depth});
      }
    }
    return {ok:true, targetId, url:before.url, entries, truncated:false};
  });
}

export async function withCdpTarget(url, onEvent, action) {
  const socket = new WebSocket(url);
  const pending = new Map();
  let sequence = 0;
  const request = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(fail('CDP_TIMEOUT', 'Timed out waiting for the bound CDP tab'));
    }, 5000);
    pending.set(id, {resolve, reject, timer});
    try {
      socket.send(JSON.stringify({id, method, params}));
    } catch {
      clearTimeout(timer);
      pending.delete(id);
      reject(fail('CDP_DISCONNECTED', 'The bound CDP tab disconnected'));
    }
  });
  socket.addEventListener('message', ({data}) => {
    const message = JSON.parse(data);
    if (!message.id) { onEvent(message, request); return; }
    const response = pending.get(message.id);
    if (!response) return;
    pending.delete(message.id);
    clearTimeout(response.timer);
    if (message.error) response.reject(fail('CDP_COMMAND_FAILED', 'The bound tab rejected a CDP command'));
    else response.resolve(message.result);
  });
  socket.addEventListener('close', () => {
    for (const response of pending.values()) {
      clearTimeout(response.timer);
      response.reject(fail('CDP_DISCONNECTED', 'The bound CDP tab disconnected'));
    }
    pending.clear();
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(fail('CDP_TIMEOUT', 'Unable to attach to the bound CDP tab')), 5000);
      socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, {once:true});
      socket.addEventListener('error', () => { clearTimeout(timer); reject(fail('CDP_DISCONNECTED', 'Unable to attach to the bound CDP tab')); }, {once:true});
    });
    return await action(request);
  } finally {
    socket.close();
  }
}

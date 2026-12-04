import {randomUUID} from 'node:crypto';
import {fail} from '../common.mjs';
import {
  callMailbox, discover, instanceOf, readMailbox, resolveContainer,
} from './session.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function taskPayload(command, options) {
  const action = command.slice(5);
  if (action === 'list') return {method:'task.list'};
  const taskId = options['task-id'] ?? (action === 'open' ? randomUUID() : '');
  if (!uuid.test(taskId)) throw fail('INVALID_ARGUMENT', 'Specify a task UUID');
  const payload = {method:`task.${action}`, taskId};
  if (action === 'handoff' && options.defer) payload.deferActivation = true;
  if (action === 'open') {
    let url;
    try { url = new URL(options.url); } catch {}
    if (!options.container?.trim() || !url || url.username || url.password ||
        url.href.length > 8192 ||
        !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'))) {
      throw fail('INVALID_ARGUMENT', 'Specify a container and a credential-free HTTPS or loopback fixture URL');
    }
    return {...payload, url:url.href};
  }
  if (action === 'click' || action === 'fill') {
    const snapshotId = options['snapshot-id'];
    const ref = options.ref ?? '';
    if (!uuid.test(snapshotId ?? '') || !/^[1-9][0-9]{0,2}$/.test(ref) || Number(ref) > 150)
      throw fail('INVALID_ARGUMENT', 'Specify the latest snapshot UUID and the element ref (1 to 150)');
    Object.assign(payload, {snapshotId, ref:Number(ref)});
  }
  if (action === 'fill') {
    let input;
    try { input = JSON.parse(options['params-json']); } catch {}
    if (!input || typeof input.value !== 'string' || Object.keys(input).length !== 1 ||
        Buffer.byteLength(input.value) > 4096) {
      throw fail('INVALID_ARGUMENT', 'Provide a JSON object with a single text value up to 4096 UTF-8 bytes');
    }
    payload.value = input.value;
  }
  return payload;
}

export async function taskCommand(command, options) {
  const payload = taskPayload(command, options);
  const connection = discover(options, {allowFixedDevCdp:true});
  if (connection.endpoint.shopTaskProtocol !== 1)
    throw fail('BROWSER_UPGRADE_REQUIRED', 'Use an Ecom build that supports native shop tasks');
  if (['list', 'show', 'finish'].includes(command.slice(5)) || payload.deferActivation) {
    if (connection.endpoint.shopTaskPanelProtocol !== 1)
      throw fail('BROWSER_UPGRADE_REQUIRED', 'Use an Ecom build that supports the shop task panel');
  }
  if (command === 'task open') {
    const {containers} = await readMailbox(connection);
    payload.containerId = resolveContainer(containers, options.container).id;
  }
  const result = await callMailbox(connection, payload);
  if (command === 'task list') {
    if (!Array.isArray(result.tasks) || result.tasks.some(task =>
      !uuid.test(task?.taskId ?? '') || typeof task.containerId !== 'string' ||
      !['running', 'waiting', 'human', 'completed'].includes(task.panelState))) {
      throw fail('PROTOCOL_MISMATCH', 'Ecom returned an invalid task list',
        {operationId:result.operationId, executed:false});
    }
    return {...result, instance:instanceOf(connection)};
  }
  if (result.taskId !== payload.taskId || typeof result.containerId !== 'string' ||
      (payload.containerId && result.containerId !== payload.containerId)) {
    throw fail('PROTOCOL_MISMATCH', 'Response did not match the selected task',
      {operationId:result.operationId, executed:'unknown'});
  }
  return {...result, instance:instanceOf(connection)};
}

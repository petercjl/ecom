import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {callMailbox, discover} from '../packages/ecom-cli/lib/browser/session.mjs';

const profile = process.argv[2];
const skillRoot = process.argv[3];
if (!profile || !path.isAbsolute(profile) || (skillRoot && !path.isAbsolute(skillRoot))) {
  throw new Error('Specify an absolute Ecom Dev profile and optionally an absolute installed Skill directory');
}
const connection = discover({profile}, {allowFixedDevCdp:true});
assert.equal(connection.channel, 'dev');
assert.equal(connection.endpoint.shopTaskProtocol, 1);
const cli = skillRoot ? path.join(skillRoot, '.runtime', 'bin', 'ecom-cli.mjs')
  : fileURLToPath(new URL('../packages/ecom-cli/bin/ecom-cli.mjs', import.meta.url));
const execute = promisify(execFile);
const cookieName = 'ecom_task_' + randomUUID().replaceAll('-', '');
const temporaryContainers = [];
const tasks = new Set();

const fixture = createServer((req, res) => {
  const seeded = req.url === '/seed';
  const sawSeed = req.headers.cookie?.includes(cookieName + '=yes');
  if (seeded) res.setHeader('Set-Cookie', cookieName + '=yes; Path=/; HttpOnly');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><title>Ecom task fixture</title>
    <h1>Shop task fixture</h1><output>Cookie: ${sawSeed ? 'present' : 'absent'}</output>
    <label>Task note <input id="note" type="text"></label>
    <label>Secret field <input type="password" role="button" value="Fixture secret"></label>
    <label>One-time code <input autocomplete="one-time-code"></label>
    <button id="apply" type="button">Apply note</button><output id="result">Pending</output>
    <script>
      const note = document.querySelector('#note');
      document.querySelector('#apply').addEventListener('click', () => {
        document.querySelector('#result').textContent = 'Applied: ' + note.value;
      });
    </script>`);
});

async function run(...args) {
  try {
    const targetOptions = ['task', 'cdp'].includes(args[0]) ? ['--profile', profile] : [];
    const {stdout} = await execute(process.execPath, [cli, ...args, ...targetOptions, '--json']);
    return JSON.parse(stdout);
  } catch (error) {
    if (!error.stdout) throw error;
    const body = JSON.parse(error.stdout);
    throw Object.assign(new Error(body.error.code), {code:body.error.code});
  }
}

async function createContainer() {
  const name = 'Ecom task fixture ' + randomUUID();
  const {createdContainerId} = await callMailbox(connection, {
    method:'shops.create', name, platform:'custom', customPlatformName:'Ecom fixture',
    entryUrl:'https://example.com/',
  });
  temporaryContainers.push(createdContainerId);
  return createdContainerId;
}

async function open(container, url) {
  const taskId = randomUUID();
  tasks.add(taskId);
  const opened = await run('task', 'open', '--task-id', taskId, '--container', container, '--url', url);
  assert.equal(opened.containerId, container);
  return opened;
}

async function eventually(action, codes) {
  for (let attempt = 0; attempt < 40; attempt++) {
    try { return await action(); }
    catch (error) {
      if (!codes.includes(error.code)) throw error;
      await delay(100);
    }
  }
  throw new Error('Timed out waiting for fixture state');
}

const call = (task, method, params = {}) => run('cdp', 'call', '--cdp-target',
  task.targetId, '--cdp-method', method, '--params-json', JSON.stringify(params));
const snapshot = task => eventually(
  () => run('task', 'snapshot', '--task-id', task.taskId), ['TASK_PAGE_NOT_READY']);
const find = (snap, name) => {
  const item = snap.result.entries.find(entry => entry.name === name);
  assert.ok(item, 'Missing snapshot element: ' + name);
  return String(item.ref);
};
const action = (task, name, snap, ref, ...extra) => run('task', name,
  '--task-id', task.taskId, '--snapshot-id', snap.snapshotId, '--ref', ref, ...extra);

if (skillRoot) {
  const skill = await readFile(path.join(skillRoot, 'SKILL.md'), 'utf8');
  assert.ok(skill.includes('references/topics/shop-tasks.md'));
  await readFile(path.join(skillRoot, 'references/topics/shop-tasks.md'), 'utf8');
  const version = await run('version');
  assert.equal(version.package, '@lumyne/ecom-cli');
  const capabilities = await run('capabilities');
  for (const command of ['open', 'status', 'snapshot', 'click', 'fill', 'handoff', 'resume', 'close']) {
    assert.equal(capabilities.commandContracts['task ' + command].requires.shopTaskProtocol, 1);
  }
  console.log('Using the installed Skill runtime for all task commands.');
}

await new Promise((resolve, reject) => fixture.once('error', reject).listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + fixture.address().port;
let failure;
try {
  const firstContainer = await createContainer();
  const secondContainer = await createContainer();
  const first = await open(firstContainer, origin + '/seed');
  const repeat = await run('task', 'open', '--task-id', first.taskId,
    '--container', firstContainer, '--url', origin + '/seed');
  assert.equal(repeat.targetId, first.targetId);
  await assert.rejects(run('task', 'open', '--task-id', first.taskId,
    '--container', secondContainer, '--url', origin + '/seed'), {code:'TASK_ID_CONFLICT'});

  await snapshot(first);
  await call(first, 'Page.navigate', {url:origin + '/read'});
  let snap = await eventually(async () => {
    const current = await snapshot(first);
    if (!current.result.entries.some(entry => entry.name === 'Cookie: present'))
      throw Object.assign(new Error('Waiting for fixture navigation'), {code:'FIXTURE_LOADING'});
    return current;
  }, ['FIXTURE_LOADING']);
  const second = await open(secondContainer, origin + '/read');
  const secondSnapshot = await snapshot(second);
  find(secondSnapshot, 'Cookie: absent');
  assert.notEqual(first.targetId, second.targetId);
  const beforeHandoff = await callMailbox(connection, {method:'memory.snapshot'}, 15000);
  const fixtureTabs = beforeHandoff.tabs.filter(tab => temporaryContainers.includes(tab.containerId));
  assert.equal(fixtureTabs.length, 2);
  assert.ok(fixtureTabs.every(tab => !tab.selected));
  assert.ok(!snap.result.entries.some(entry =>
    ['Secret field', 'Fixture secret', 'One-time code'].includes(entry.name)));
  await assert.rejects(action(first, 'click', secondSnapshot, find(secondSnapshot, 'Apply note')),
    {code:'TASK_SNAPSHOT_STALE'});

  const field = find(snap, 'Task note');
  const filled = await action(first, 'fill', snap, field, '--params-json', '{"value":"Agent value"}');
  assert.equal(filled.result.outcome, 'filled');
  await assert.rejects(action(first, 'fill', snap, field, '--params-json', '{"value":"Stale"}'),
    {code:'TASK_SNAPSHOT_STALE'});
  snap = await snapshot(first);
  await call(first, 'Runtime.evaluate', {expression:"document.querySelector('#note').autocomplete = 'one-time-code'"});
  await assert.rejects(action(first, 'fill', snap, find(snap, 'Task note'),
    '--params-json', '{"value":"Must not fill after mutation"}'), {code:'TASK_ELEMENT_STALE'});
  await call(first, 'Runtime.evaluate', {expression:"document.querySelector('#note').removeAttribute('autocomplete')"});
  snap = await snapshot(first);
  const clicked = await action(first, 'click', snap, find(snap, 'Apply note'));
  assert.equal(clicked.result.outcome, 'dispatched');
  snap = await snapshot(first);
  find(snap, 'Applied: Agent value');

  const human = await run('task', 'handoff', '--task-id', first.taskId);
  assert.equal(human.state, 'human');
  assert.equal(human.tabActivated, true);
  const afterHandoff = await callMailbox(connection, {method:'memory.snapshot'}, 15000);
  assert.ok(afterHandoff.tabs.some(tab => tab.containerId === firstContainer && tab.selected));
  await assert.rejects(snapshot(first), {code:'TASK_HUMAN_CONTROL'});
  await assert.rejects(action(first, 'click', snap, find(snap, 'Apply note')),
    {code:'TASK_HUMAN_CONTROL'});
  await assert.rejects(action(first, 'fill', snap, find(snap, 'Task note'),
    '--params-json', '{"value":"Agent must not type"}'), {code:'TASK_HUMAN_CONTROL'});
  await assert.rejects(run('task', 'close', '--task-id', first.taskId),
    {code:'TASK_HUMAN_CONTROL'});
  // Use CDP only as the test driver for manual input, on this local fixture.
  await call(first, 'Runtime.evaluate', {expression:"document.querySelector('#note').focus(); document.querySelector('#note').select()"});
  await call(first, 'Input.insertText', {text:'Human value'});
  const resumed = await run('task', 'resume', '--task-id', first.taskId);
  assert.equal(resumed.state, 'agent');
  await assert.rejects(action(first, 'click', snap, find(snap, 'Apply note')),
    {code:'TASK_SNAPSHOT_STALE'});
  snap = await snapshot(first);
  await action(first, 'click', snap, find(snap, 'Apply note'));
  find(await snapshot(first), 'Applied: Human value');
  console.log('Verified separate container cookies, snapshot/fill/click, stale references, handoff, blocked agent actions and resume.');
} catch (error) {
  failure = error;
} finally {
  const cleanupErrors = [];
  for (const taskId of tasks) {
    try {
      const status = await run('task', 'status', '--task-id', taskId);
      if (status.state === 'human') await run('task', 'resume', '--task-id', taskId);
      await run('task', 'close', '--task-id', taskId);
      await eventually(async () => {
        await assert.rejects(run('task', 'status', '--task-id', taskId), {code:'TASK_NOT_FOUND'})
          .catch(() => { throw Object.assign(new Error('Task still open'), {code:'FIXTURE_CLOSING'}); });
      }, ['FIXTURE_CLOSING']);
    } catch (error) {
      if (error.code !== 'TASK_NOT_FOUND') cleanupErrors.push(error);
    }
  }
  for (const containerId of temporaryContainers) {
    try {
      const {deletion} = await callMailbox(connection, {method:'shops.delete-preview', containerId});
      assert.equal(deletion.openTabs, 0);
      const restored = await callMailbox(connection, {method:'shops.delete', containerId, confirmationId:deletion.confirmationId});
      assert.ok(restored.shops.every(shop => shop.id !== containerId));
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  await new Promise(resolve => fixture.close(resolve));
  if (failure || cleanupErrors.length)
    throw new AggregateError([failure, ...cleanupErrors].filter(Boolean), 'Ecom task fixture failed');
  console.log('Closed both fixture tabs and removed both temporary containers.');
}

import assert from 'node:assert/strict';
import test from 'node:test';
import {parse} from '../lib/cli.mjs';
import {readSycmChatRecords} from '../lib/data/taobao/sycm-chat-records.mjs';

const options = {container: 'Shop', 'start-date': '2026-12-04', 'end-date': '2026-12-05'};
const container = {id: 'stable-id', name: 'Shop'};
const account = {accountId: 203, accountNick: '店铺:客服'};
const consultations = Array.from({length: 11}, (_, index) => ({
  dateId: index < 10 ? 20261205 : 20261204,
  sellerId: 109, accountId: 203, buyerId: `buyer${index}`, optionalField: null,
}));

function fixture({rows = consultations, override} = {}) {
  const calls = [];
  const waits = [];
  const order = [];
  const deps = {
    discover: () => ({endpoint: {instanceId: 'dev', pid: 123}, channel: 'dev'}),
    list: async () => ({containers: [container]}),
    pause: async milliseconds => { waits.push(milliseconds); order.push('delay'); },
    randomInt: (lower, upper) => {
      assert.deepEqual([lower, upper], [300, 501]);
      return waits.length % 2 ? 500 : 300;
    },
    request: async (connection, request) => {
      assert.equal(connection.endpoint.instanceId, 'dev');
      assert.equal(request.container, container.id);
      const url = new URL(request.url);
      assert.equal(url.origin, 'https://sycm.taobao.com');
      const query = Object.fromEntries(url.searchParams);
      const path = url.pathname;
      const page = Number(query.pageNo);
      calls.push({path, query});
      order.push('request');
      let data = override?.({path, query, page});
      if (!data) {
        if (path.endsWith('/account/search.json')) data = {count: 1, result: [account]};
        else if (path.endsWith('/ww/consultation/detail/list')) {
          data = {count: rows.length, dataSource: rows.slice((page - 1) * 10, page * 10)};
        } else {
          data = {count: 2, dataSource: [{msgId: String(page), msg: 'sample', fieldFromPlatform: null}]};
        }
      }
      return {operationId: String(calls.length), httpStatus: 200, data: {code: 200, success: true, data}};
    },
  };
  return {deps, calls, waits, order};
}

test('CLI accepts date bounds, an exact Wangwang name and a positive page cap', () => {
  const command = ['sycm', 'chat-records', '--container', 'Shop', '--start-date', '2026-12-04', '--end-date', '2026-12-05'];
  assert.equal(parse([...command, '--account-nick', account.accountNick, '--pages', '2']).command, 'sycm chat-records');
  for (const extra of [['--pages', '0'], ['--pages', '1.5'], ['--pages', '9007199254740992'], ['--account-nick', ' ']]) {
    assert.throws(() => parse([...command, ...extra]), {code: 'INVALID_ARGUMENT'});
  }
  for (const end of ['2026-02-30', '20261205', '2026-12-03']) {
    assert.throws(() => parse([...command.slice(0, -1), end]), {code: 'INVALID_ARGUMENT'});
  }
  assert.throws(() => parse(command.slice(0, -2)), {code: 'INVALID_ARGUMENT'});
});

test('default reads all consultation pages before all message pages, with an inter-request delay', async () => {
  const {deps, calls, waits, order} = fixture();
  const output = await readSycmChatRecords(options, deps);
  assert.equal(output.status, 'complete');
  assert.equal(output.completedChats, 11);
  assert.equal(output.requestedPages, null);
  assert.equal(output.account, null);
  assert.deepEqual(calls.slice(0, 2).map(call => call.query), [1, 2].map(page => ({
    pageNo: String(page), pageSize: '10', orderBy: 'dateId', order: 'desc', dateType: 'day',
    startDate: '20261204', endDate: '20261205', dateRange: '2d',
  })));
  assert.deepEqual(calls[2].query, {dataId: '20261205_109_203_buyer0', pageNo: '1', dateType: '1', dateRange: '1', startDate: '1', endDate: '1'});
  assert.equal(calls[3].query.pageNo, '2');
  assert.deepEqual(output.listPages[1].response.data.dataSource[0], consultations[10]);
  assert.equal(output.chats[10].listPage, 2);
  assert.equal(output.chats[10].rowIndex, 0);
  assert.equal(output.chats[10].pages[1].response.data.dataSource[0].fieldFromPlatform, null);
  assert.equal(output.requestCount, 24);
  assert.equal(waits.length, calls.length - 1);
  assert.deepEqual([...new Set(waits)], [300, 500]);
  assert.deepEqual(order, calls.flatMap((_, index) => index ? ['delay', 'request'] : ['request']));
});

test('platform account filter and consultation page cap leave detail pagination intact', async () => {
  const {deps, calls} = fixture();
  const output = await readSycmChatRecords({...options, 'account-nick': account.accountNick, pages: '1'}, deps);
  assert.equal(output.totalConsultations, 11);
  assert.equal(output.totalPages, 2);
  assert.equal(output.listPages.length, 1);
  assert.equal(output.completedChats, 10);
  assert.ok(output.chats.every(chat => chat.pages.length === 2));
  assert.match(calls[0].path, /account\/search\.json$/);
  assert.equal(calls[1].query.accountId, String(account.accountId));
  assert.deepEqual(output.account, {accountNick: account.accountNick});
});

test('unknown Wangwang name does not fall back to an unfiltered query', async () => {
  const {deps, calls} = fixture();
  await assert.rejects(readSycmChatRecords({...options, 'account-nick': 'unknown'}, deps), {code: 'ACCOUNT_NOT_FOUND'});
  assert.equal(calls.length, 1);
});

test('empty date range response is complete and does not issue detail calls', async () => {
  const {deps, calls} = fixture({rows: []});
  const output = await readSycmChatRecords({...options, 'start-date': options['end-date']}, deps);
  assert.equal(output.status, 'complete');
  assert.equal(output.totalConsultations, 0);
  assert.equal(output.totalPages, 0);
  assert.deepEqual(output.chats, []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].query.dateRange, '1d');
});

test('incomplete detail pagination preserves collected pages and stops subsequent calls', async () => {
  const {deps, calls} = fixture({override: ({path, page}) => {
    if (path.endsWith('/api/detail/list') && page === 2) return {count: 2, dataSource: []};
  }});
  const output = await readSycmChatRecords({...options, pages: '1'}, deps);
  assert.equal(output.status, 'partial');
  assert.equal(output.error.code, 'PAGINATION_INCOMPLETE');
  assert.equal(output.error.stage, 'messages');
  assert.equal(output.error.page, 2);
  assert.equal(output.chats[0].messageCount, 1);
  assert.equal(output.chats[0].pages.length, 1);
  assert.equal(calls.length, 3);
});

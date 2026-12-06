import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parse} from '../lib/cli.mjs';
import {itemLossPeriod, readItemLoss} from '../lib/data/taobao/item-loss.mjs';

const itemId = '1234567890';
const container = {id: 'fixture-store', name: 'Fixture store'};
const connection = {endpoint: {instanceId: 'fixture-instance', pid: 1}, channel: 'dev'};
const now = () => new Date('2026-12-06T02:00:00Z');
const statDate = {value: Date.parse('2026-12-04T16:00:00Z')};
const response = data => ({data: {code: 0, data}, httpStatus: 200});
const options = {container: container.name, 'item-id': itemId, 'recover-login': true};

test('item-loss dispatch exposes the expected options and Shanghai default period', () => {
  assert.equal(parse(['sycm', 'item-loss', '--container', container.name, '--item-id', itemId]).command,
    'sycm item-loss');
  assert.throws(() => parse(['sycm', 'item-loss', '--container', container.name, '--item-id', 'x']),
    {code: 'INVALID_ARGUMENT'});
  assert.deepEqual(itemLossPeriod(new Date('2026-01-01T16:00:00Z')), {
    dateType: 'recent7', startDate: '2025-12-26', endDate: '2026-01-01', timeZone: 'Asia/Shanghai', days: 7,
  });
});

test('item-loss reads all rank pages sequentially and distinguishes an unavailable rank group', async () => {
  const calls = [];
  const gaps = [];
  const platformModule = {
    detailType: {value: 'sku'}, itemId: {value: itemId}, statDate,
    itemExposeUv: {value: 100, rivalAvg: 90}, itemLossUv: {value: 71},
  };
  const result = await readItemLoss(options, {
    now, discover: () => connection, list: async () => ({containers: [container]}),
    pause: async ms => gaps.push(ms),
    read: async (given, deps) => {
      assert.equal(deps.discover(), connection);
      assert.equal(given.container, container.id);
      const params = JSON.parse(given['params-json']);
      assert.equal(params.dateRange, '2026-11-29|2026-12-05');
      calls.push([given.operation, params.level1LossStatus ?? null, params.page ?? null, given['recover-login']]);
      if (given.operation === 'item.detail-list') return response([platformModule]);
      assert.equal(params.detailType, 'all');
      if (params.level1LossStatus === 'cate-not-pay') return response({isBlocked: true});
      return response({data: {recordCount: 21, data:
        Array.from({length: params.page === 1 ? 20 : 1}, (_, i) => ({
          itemId: {value: 10001 + (params.page - 1) * 20 + i}, statDate,
          level1LossStatus: {value: 'cate-pay'}, itemLossUvIndex: {value: 1},
        }))}});
    },
  });
  assert.deepEqual(calls, [
    ['item.detail-list', null, null, true],
    ['item.loss-rank', 'cate-pay', 1, false],
    ['item.loss-rank', 'cate-pay', 2, false],
    ['item.loss-rank', 'cate-not-pay', 1, false],
  ]);
  assert.deepEqual(gaps, [4000, 4000, 4000]);
  assert.equal(result.status, 'partial');
  assert.equal(result.tables.destinations.returnedCount, 21);
  assert.equal(result.tables.destinations.rows.at(-1).itemId, '10021');
  assert.equal(result.tables.destinations.groups[1].reportedCount, null);
  assert.equal(result.tables.destinations.groups[1].status, 'blocked');
  assert.deepEqual(result.tables.modules.rows[0].platform, platformModule);
});

test('item-loss rejects a detail response belonging to another product', async () => {
  await assert.rejects(() => readItemLoss(options, {
    now, discover: () => connection, list: async () => ({containers: [container]}),
    read: async () => response([{detailType: {value: 'sku'}, itemId: {value: '1234'}, statDate}]),
  }), {code: 'BUSINESS_RESPONSE_INVALID'});
});

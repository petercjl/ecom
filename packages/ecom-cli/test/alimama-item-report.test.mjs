import test from 'node:test';
import assert from 'node:assert/strict';
import {main, parse} from '../lib/cli.mjs';
import {alimamaItemReport} from '../lib/data/taobao/alimama-item-report.mjs';

const selector = {container:'Test Taobao'};
const period = {'start-date':'2026-11-27', 'end-date':'2026-11-28'};
const target = {id:'fixed-taobao', name:selector.container};
const sample = (id, date) => ({promotionId:id, campaignId:53, thedate:date, charge:0});
const page = (count, list) => ({info:{ok:true}, data:{count, list}});

function reportFixture(pages) {
  const connection = {};
  const offsets = [];
  const waits = [];
  return {
    offsets,
    waits,
    discover:() => connection,
    list:async found => {
      assert.equal(found, connection);
      return {containers:[target]};
    },
    wait:async duration => waits.push(duration),
    read:async (options, deps) => {
      assert.equal(deps.discover(), connection);
      assert.equal(options.container, target.id);
      assert.equal(options.operation, 'data.alimama-item-report');
      const params = JSON.parse(options['params-json']);
      assert.equal(params.byPageWithoutCount, params.offset > 0);
      offsets.push(params.offset);
      return {instance:{id:'test-instance'}, container:target, operationId:String(offsets.length),
        data:pages.shift()};
    },
  };
}

test('CLI discovers the fixed report and accepts only a complete range or one date', async () => {
  const args = ['alimama', 'item-report', '--container', target.name];
  assert.equal(parse([...args, '--date', '2026-12-03']).command, 'alimama item-report');
  for (const flags of [
    ['--date', '2026-02-30'],
    ['--start-date', '2026-12-03'],
    ['--start-date', '2026-12-03', '--end-date', '2026-12-02'],
    ['--date', '2026-12-03', '--end-date', '2026-12-03'],
    ['--date', '2026-12-03', '--params-json', '{}'],
  ]) assert.throws(() => parse([...args, ...flags]), {code:'INVALID_ARGUMENT'});
  const {operation} = await main(['data', 'schema', '--operation', 'data.alimama-item-report']);
  assert.deepEqual(operation.body.queryDomains, ['promotion', 'campaign', 'date']);
  assert.equal(operation.body.splitType, 'day');
});

test('multi-date report retries one incomplete page and returns daily groups with all row fields', async () => {
  const recent = Array.from({length:40}, (_, idx) => sample(idx + 1, period['end-date']));
  const older = sample(1, period['start-date']);
  const fixture = reportFixture([page(41, recent), page(0, []), page(0, [older])]);
  const report = await alimamaItemReport({...selector, ...period}, fixture);
  assert.deepEqual(fixture.offsets, [0, 40, 40]);
  assert.deepEqual(fixture.waits, [1000, 2000]);
  assert.equal(report.pagination.pageCount, 2);
  assert.deepEqual(report.pagination.operationIds, ['1', '2', '3']);
  assert.deepEqual(report.data, {rowCount:41, days:[
    {date:period['start-date'], rows:[older]},
    {date:period['end-date'], rows:recent},
  ]});
});

test('report rejects persistent truncation and out-of-period rows, but accepts an empty result', async () => {
  const options = {...selector, date:'2026-12-03'};
  await assert.rejects(alimamaItemReport(options, reportFixture([page(1, []), page(1, [])])),
    {code:'BUSINESS_RESPONSE_INVALID', operationId:'2'});
  await assert.rejects(alimamaItemReport(options, reportFixture([page(1, [sample(1, '2026-12-02')])])),
    {code:'BUSINESS_RESPONSE_INVALID'});
  const repeated = sample(1, options.date);
  await assert.rejects(alimamaItemReport(options, reportFixture([page(2, [repeated, repeated])])),
    {code:'BUSINESS_RESPONSE_INVALID', message:'Alimama returned a duplicate product and campaign row for 2026-12-03'});
  const empty = await alimamaItemReport(options, reportFixture([page(0, [])]));
  assert.deepEqual(empty.data, {rowCount:0, days:[]});
  assert.equal(empty.pagination.pageCount, 1);
});

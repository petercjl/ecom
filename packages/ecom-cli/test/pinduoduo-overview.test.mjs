import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from '../lib/cli.mjs';
import {dataRoutes} from '../lib/data/managed-routes.mjs';
import {productPeriod} from '../lib/data/pinduoduo/product-overview.mjs';

const now = new Date('2026-12-03T18:00:00Z');
const container = 'sample-pinduoduo';

test('the Pinduoduo overview uses exact dates in the Shanghai timezone', () => {
  assert.equal(productPeriod({container,date:'2026-12-04'},now).mode,'realtime');
  assert.equal(productPeriod({container,date:'2026-12-03'},now).mode,'hourly');
  assert.deepEqual(productPeriod({container,date:'2026-11-30'},now),{
    startDate:'2026-11-30',endDate:'2026-11-30',mode:'daily',timezone:'Asia/Shanghai',
  });
  assert.deepEqual(productPeriod({container,'start-date':'2026-12-01','end-date':'2026-12-03'},now),{
    startDate:'2026-12-01',endDate:'2026-12-03',mode:'daily',timezone:'Asia/Shanghai',
  });
  for (const options of [
    {container}, {container,date:'2026-12-05'}, {container,date:'2026-02-29'},
    {container,date:'2026-12-01','start-date':'2026-12-01'},
    {container,'start-date':'2026-12-03','end-date':'2026-12-01'},
  ]) assert.throws(()=>productPeriod(options,now),{code:'INVALID_ARGUMENT'});
});

test('platform routes remain discoverable after grouping by platform', () => {
  const operations = dataRoutes().operations;
  assert.equal(operations.find(op=>op.id==='data.alimama-material-items').platform,'taobao');
  assert.equal(operations.find(op=>op.id==='data.pinduoduo-product-overview-hourly').platform,'pinduoduo');
  assert.equal(parse(['pinduoduo','product-overview','--container',container,'--date','2026-12-03']).command,
    'pinduoduo product-overview');
});

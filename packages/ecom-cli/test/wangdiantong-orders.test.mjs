import assert from 'node:assert/strict';
import test from 'node:test';
import {parse} from '../lib/cli.mjs';
import {exportWangdiantongOrders} from '../lib/data/erp/wangdiantong/export.mjs';

const day = '2026-12-02';
const options = {container:'ERP fixture','shop-name':'杉居旗舰店','start-date':day,'end-date':day};
const connection = {};
const deps = {
  discover:()=>connection,
  inspect:async (actual,selector)=>{
    assert.equal(actual,connection);
    assert.equal(selector,options.container);
    return {instance:{id:'fixture'},container:{id:'stable',name:selector,platform:'wangdiantong'}};
  },
  wait:async()=>{},
};
const order = (tradeId, shopId='1', shopName='天猫 杉居旗舰店') => ({
  tradeId,tradeNo:'no-'+tradeId,shopId,shopName,platformName:'天猫',
  payTime:day+'T13:15:00',paid:'10.00',
  items:[{id:tradeId+'-1',paid:'0',goodsCost:'0.76'},{id:tradeId+'-2',paid:'10.00',goodsCost:'4.15'}],
});

test('ERP command requires a shop selector and valid inclusive dates',()=>{
  const args=['erp','wangdiantong-orders','--container',options.container,
    '--start-date',day,'--end-date',day];
  assert.throws(()=>parse(args),{code:'INVALID_ARGUMENT'});
  assert.equal(parse([...args,'--shop-name','杉居旗舰店']).command,'erp wangdiantong-orders');
  assert.throws(()=>parse([...args.slice(0,-1),'2026-02-30','--shop-id','1']),{code:'INVALID_ARGUMENT'});
});

test('ERP export matches the pinned shop and preserves all item rows in a separate table',async()=>{
  const exported=await exportWangdiantongOrders(options,{
    ...deps,
    read:async (opts, injected)=>{
      assert.equal(opts.container,'stable');
      assert.equal(injected.discover(),connection);
      assert.deepEqual(JSON.parse(opts['params-json']),{
        payTimeBegin:day+' 00:00:00',payTimeEnd:day+' 23:59:59',currentPage:1,pageSize:75,
      });
      return {data:{pagination:{totalCount:3,totalPage:1},
        orders:[order('1'),order('2','9','其他店'),order('3')]}};
    },
  });
  assert.equal(exported.shop.id,'1');
  assert.deepEqual(exported.coverage.days,[{date:day,pages:1,scannedOrderCount:3,orderCount:2}]);
  assert.equal(exported.data.orders.length,2);
  assert.ok(exported.data.orders.every(o=>!Object.hasOwn(o,'items')));
  assert.deepEqual(exported.data.orderItems.map(i=>[i.orderTradeId,i.itemIndex,i.paid]),
    [['1',1,'0'],['1',2,'10.00'],['3',1,'0'],['3',2,'10.00']]);
});

test('ERP export refuses ambiguous shops and incomplete pages',async()=>{
  const read = rows => async()=>({data:{pagination:{totalCount:2,totalPage:1},orders:rows}});
  await assert.rejects(exportWangdiantongOrders(options,{
    ...deps,read:read([order('a'),order('b','2','杉居旗舰店')]),
  }),{code:'SHOP_AMBIGUOUS'});
  await assert.rejects(exportWangdiantongOrders(options,{
    ...deps,read:read([order('a')]),
  }),{code:'INCOMPLETE_ORDER_EXPORT'});
  await assert.rejects(exportWangdiantongOrders(options,{
    ...deps,read:read([order('a'),order('a')]),
  }),{code:'INCOMPLETE_ORDER_EXPORT'});
});

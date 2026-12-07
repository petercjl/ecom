import test from 'node:test';
import assert from 'node:assert/strict';
import {main,parse} from '../lib/cli.mjs';
import {readSycmShopOverview} from '../lib/data/taobao/sycm-shop-overview.mjs';

const date='2026-12-05';
const container={id:'pinned-store',name:'Example store'};
const options={container:container.name,date};
const connection={channel:'dev',endpoint:{instanceId:'dev-id',pid:42}};
const envelope=data=>({content:{code:0,data,traceId:'fixture-trace'},hasError:false});
const sources={
  '/portal/month/overview.json':envelope({rank:320,payAmt:110942.66,additionalMetric:{value:0}}),
  '/portal/month/trend.json':envelope({rank:[319,320],newColumn:[null,'source text']}),
  '/portal/new/experience/scorecard.json':envelope({dateId:'20261204',npsValueOut:'4.91'}),
};
const dependencies = {
  discover:()=>connection,
  list:async()=>({containers:[container]}),
  pause:async()=>{},
};

test('homepage shop overview advertises a read-only dated command',async()=>{
  const argv=['sycm','shop-overview','--container',container.name,'--date',date,'--json'];
  assert.equal(parse(argv).command,'sycm shop-overview');
  const help=await main(['sycm','shop-overview','--help','--json']);
  assert.equal(help.sideEffects,'none');
  assert.equal(help.options['--date'].required,true);
  assert.throws(()=>parse(['sycm','shop-overview','--container',container.name]),{code:'INVALID_ARGUMENT'});
  assert.throws(()=>parse(argv.map(v=>v===date?'2026-02-30':v)),{code:'INVALID_ARGUMENT'});
});

test('shop overview pins one store and preserves all three raw envelopes',async()=>{
  const calls=[];
  const result=await readSycmShopOverview(options,{...dependencies,pause:async ms=>{
    assert.equal(ms,500);
    calls.push('pause');
  },request:async(selected,request)=>{
    assert.equal(selected,connection);
    assert.equal(request.container,container.id);
    const url=new URL(request.url);
    assert.equal(url.origin,'https://sycm.taobao.com');
    calls.push(url.pathname);
    assert.deepEqual(Object.fromEntries(url.searchParams),
      url.pathname.includes('/experience/')?{}:{dateType:'day',dateRange:date+'|'+date,sellerType:'online'});
    return {httpStatus:200,operationId:'op-'+calls.length,data:sources[url.pathname]};
  }});
  assert.deepEqual(calls,[
    '/portal/month/overview.json','pause','/portal/month/trend.json','pause','/portal/new/experience/scorecard.json',
  ]);
  assert.deepEqual(result.container,container);
  assert.equal(result.instance.id,'dev-id');
  assert.deepEqual(Object.values(result.responses).map(x=>x.response),Object.values(sources));
  assert.equal(result.responses.experienceScorecard.response.content.data.dateId,'20261204');
});

test('shop overview stops on platform verification and names the failed section',async()=>{
  let requests=0;
  await assert.rejects(readSycmShopOverview(options,{...dependencies,request:async()=>{
    requests++;
    return {httpStatus:200,operationId:'operation-'+requests,data:requests===1
      ?envelope({rank:320}):{content:{code:403,message:'需要风控验证'}}};
  }}),{code:'RISK_VERIFICATION_REQUIRED',operationId:'operation-2',
    diagnostics:{section:'monthlyTrend',completedSections:['monthlyOverview']}});
  assert.equal(requests,2);
});

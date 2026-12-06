import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parse} from '../lib/cli.mjs';
import {fail} from '../lib/common.mjs';
import {dmpCompetitorOptions, readDmpCompetitor} from '../lib/data/taobao/dmp-competitor.mjs';
import {runRead} from '../lib/data/taobao/sycm.mjs';

const now=()=>new Date('2026-12-05T16:00:00Z');
const options={container:'sample','item-id':'12345'};
const container={id:'sample-id',name:'sample'};
const connection={endpoint:{businessReadProtocol:1,businessRouteProtocol:1,instanceId:'fixture',pid:1},channel:'dev'};
const deps={now,discover:()=>connection,list:async()=>({containers:[container]}),pause:async()=>{}};

test('DMP calendar windows use completed Shanghai dates and keep audience days independent',()=>{
  assert.equal(parse(['dmp','competitor-report','--container','sample','--item-id','12345']).command,'dmp competitor-report');
  const expected={startDate:'2026-11-06',endDate:'2026-12-05',days:30,timeZone:'Asia/Shanghai'};
  assert.deepEqual(dmpCompetitorOptions(options,now()).growth,expected);
  for (const days of ['7','15','30','90']) {
    const {growth,audience}=dmpCompetitorOptions({...options,days,'audience-days':days},now());
    assert.equal(growth.days,Number(days));
    assert.equal(audience.days,Number(days));
  }
  const explicit=dmpCompetitorOptions({...options,
    'start-date':'2026-11-05','end-date':'2026-12-05',
    'comparison-start-date':'2026-11-05','comparison-end-date':'2026-11-13','audience-days':'90'},now());
  assert.equal(explicit.growth.days,31);
  assert.equal(explicit.comparison.days,9);
  assert.equal(explicit.audience.days,90);
  for(const extra of [{'start-date':'2026-12-05'}, {days:'91'}, {'audience-days':'14'},
    {'start-date':'2026-11-01','end-date':'2026-12-06'}, {'comparison-end-date':'2026-12-05'}]) {
    assert.throws(()=>dmpCompetitorOptions({...options,...extra},now()),{code:'INVALID_ARGUMENT'});
  }
});

test('DMP growup reads preserve both product sides and all raw fields',async()=>{
  const raw={info:{ok:true},data:{newField:null,both:{itemValue:0,succItemValue:'0~10'}}};
  const calls=[];
  const report=await readDmpCompetitor(options,{...deps,read:async(opts,hooks)=>{
    assert.equal(hooks.discover(),connection);
    assert.equal(opts.container,container.id);
    const params=JSON.parse(opts['params-json']);
    calls.push([opts.operation,params]);
    if(opts.operation==='dmp.competitor-audience') {
      return {businessStatus:'success',dimensions:{age:{status:'returned',data:raw}}};
    }
    if(opts.operation==='dmp.growth-owned-items')return {data:{data:{list:[{id:'12345'},{itemId:'34567'}]}}};
    return {data:raw,httpStatus:200,operationId:'receipt'};
  }});
  assert.equal(report.status,'complete');
  assert.deepEqual(calls.map(([operation])=>operation),[
    'dmp.competitor-audience', 'dmp.growth-owned-items', 'dmp.growth-indicators',
    'dmp.growth-scenes', 'dmp.growth-keywords', 'dmp.growth-crowd', 'dmp.growth-trend',
  ]);
  assert.equal(report.ownedItemContext.itemId,'34567');
  assert.equal(report.modules.audience.dimensions.age.data,raw);
  assert.equal(report.modules.promotion.response,raw);
  assert.deepEqual(calls.find(([op])=>op==='dmp.growth-indicators')[1],{
    itemId:34567,succItemIds:['12345'],startDate:'2026-11-06',endDate:'2026-12-05',
    succStartDate:'2026-11-06',succEndDate:'2026-12-05',
  });
  assert.equal(calls.at(-1)[1].successItemId,'12345');
});

test('audience defaults to all five dimensions and stops for platform verification',async()=>{
  const raw={info:{ok:true},data:{result:{chartDataFull:[{optionNum:'3',rate:'0.5',unknownField:null}]}}};
  const options={container:'sample',operation:'dmp.competitor-audience','params-json':'{"itemId":"12345","days":15}'};
  const execute=async (stop)=>{
    const requested=[];
    const output=await runRead(options,{...deps,registeredRequest:async(c,o,op,p,hash,route)=>{
      assert.equal(c,connection);
      assert.equal(o.container,container.id);
      assert.equal(op,'dmp.audience-dimension');
      assert.equal(route.path,'/api/dmp/insight/tag/chart');
      assert.equal(p.selectTagOptionSetDTO.selectTagOptionSetDTO[0].selects[2].values,'15');
      requested.push(p.tagId);
      if(stop&&p.tagId===114555)throw fail('RISK_VERIFICATION_REQUIRED','Verification required');
      return {data:raw};
    }});
    return {requested,output};
  };
  const all=await execute(false);
  assert.deepEqual(all.requested,[114554,114555,163535,213510,266238]);
  assert.equal(all.output.dimensions.segments.data.data.result.chartDataFull[0].unknownField,null);
  const stopped=await execute(true);
  assert.deepEqual(stopped.requested,[114554,114555]);
  assert.equal(stopped.output.businessStatus,'partial');
  assert.equal(stopped.output.stopped,'RISK_VERIFICATION_REQUIRED');
  assert.equal(stopped.output.dimensions.consumption.status,'skipped');
});

test('DMP report keeps partial data and sends no subsequent reads after verification',async()=>{
  const calls=[];
  const x=await readDmpCompetitor({...options,'anchor-id':'34567'},{
    ...deps,read:async ({operation})=>{
      calls.push(operation);
      if(operation==='dmp.competitor-audience')return {businessStatus:'success',dimensions:{age:{status:'returned'}}};
      if(operation==='dmp.growth-indicators')return {data:{data:{count:1}}};
      throw fail('RISK_VERIFICATION_REQUIRED','Verification required');
    },
  });
  assert.deepEqual(calls,['dmp.competitor-audience','dmp.growth-indicators','dmp.growth-scenes']);
  assert.equal(x.status,'partial');
  assert.equal(x.modules.growthPath.status,'skipped');
  assert.equal(x.stopped,'RISK_VERIFICATION_REQUIRED');
});

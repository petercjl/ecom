import assert from 'node:assert/strict';
import test from 'node:test';
import {parse} from '../lib/cli.mjs';
import {alimamaKeywordTrendOptions,readAlimamaKeywordTrend} from '../lib/data/taobao/alimama-keyword-trend.mjs';
import {operationSchema} from '../lib/data/taobao/sycm.mjs';

const options = {container:'Test shop',keyword:'示例词'};
const now = () => new Date('2026-12-06T16:10:00Z');
const container = {id:'test-id',name:options.container};
const categories = [{cateId:123,cateName:'示例类目',optionalValue:null},{cateId:-999,cateName:'全部'}];
const metrics = ['impressionIndex','clickIndex','ctr','cvr','competitionIndex','avgPrice'];
const date = '2026-12-06';
const render = compExt => ({operationId:'op', data:{info:{ok:true},data:{data:{compList:{chapter:{compExt}}}}}});

test('keyword trend help and the native registry expose the two fixed modules', () => {
  const parsed = parse(['alimama','keyword-trend','--container',options.container,'--keyword',options.keyword,'--period','13m']);
  assert.equal(parsed.command,'alimama keyword-trend');
  assert.equal(operationSchema('alimama.keyword-categories').moduleId,1571);
  assert.equal(operationSchema('alimama.keyword-market-trend').moduleId,1541);
});

test('trend periods match the Asia/Shanghai calendar and custom dates do not exceed platform history', () => {
  const valid = [
    ['', '2026-11-07'], ['yesterday',date], ['7d','2026-11-30'], ['14d','2026-11-23'],
    ['30d','2026-11-07'], ['1y','2025-12-07'], ['13m','2025-11-07'],
  ];
  for (const [period,startDate] of valid) {
    const actual = alimamaKeywordTrendOptions({...options,...(period ? {period} : {})},now());
    assert.deepEqual(actual.period,{kind:period || '30d',startDate,endDate:date,timeZone:'Asia/Shanghai'});
  }
  const custom = {'start-date':'2025-11-14','end-date':date};
  assert.equal(alimamaKeywordTrendOptions({...options,...custom},now()).period.kind,'custom');
  for (const invalid of [{period:'14m'},{...custom,period:'13m'},{'start-date':date},
    {...custom,'start-date':'2025-10-07'},{...custom,'end-date':'2026-12-07'},{...custom,'end-date':'2026-02-31'},
    {...custom,'end-date':'2025-11-13'}]) {
    assert.throws(() => alimamaKeywordTrendOptions({...options,...invalid},now()),{code:'INVALID_ARGUMENT'});
  }
});

function fixture({trend,categoryList=categories}={}) {
  const calls = [], waits = [];
  const rows = Object.fromEntries(metrics.map((key,index) => [options.keyword + key,index]));
  const deps = {now,discover:()=>({endpoint:{instanceId:'dev',pid:12},channel:'dev'}),
    list:async()=>({containers:[container]}),pause:async ms=>{waits.push(ms);},
    runRead:async(opts,{discover})=>{
      assert.equal(discover().endpoint.instanceId,'dev');
      assert.equal(opts.container,container.id);
      assert.equal(opts['start-date'],undefined);
      assert.equal(opts['end-date'],undefined);
      const params = JSON.parse(opts['params-json']);
      calls.push({operation:opts.operation,params});
      if (opts.operation === 'alimama.keyword-categories') {
        return render({list:[{word:options.keyword,cateList:categoryList}]});
      }
      const chartGroup = metrics.map(key=>({key,data:[{theDate:date,...rows}]}));
      return trend ? trend(params,chartGroup) : render({chartGroup});
    }};
  return {deps,calls,waits,rows};
}

test('reads every returned category in order and keeps original fields and responses', async () => {
  const {deps,calls,waits,rows} = fixture();
  const result = await readAlimamaKeywordTrend({...options,'start-date':date,'end-date':date},deps);
  assert.equal(result.status,'complete');
  assert.deepEqual(calls[0],{operation:'alimama.keyword-categories',params:{originalWordList:[options.keyword]}});
  assert.deepEqual(calls.slice(1).map(call=>call.params),[123,'-999'].map(cateId=>({
    wordCategoryList:[{word:options.keyword,cateId}],startTime:date,endTime:date,
    wordList:options.keyword,strategyBidwordNameEqual:options.keyword,
  })));
  assert.deepEqual(waits,[1200,1200]);
  assert.deepEqual(result.results[0].category,categories[0]);
  assert.deepEqual(result.results[0].rows,[{theDate:date,...rows}]);
  assert.ok(result.results[0].receipt.data.data.data.compList.chapter.compExt.chartGroup.length);
});

test('partial metrics retain raw response; a platform challenge stops further requests', async () => {
  const {deps,calls} = fixture({categoryList:[...categories,{cateId:456,cateName:'另一个类目'}],
    trend:(params,chartGroup)=>{
      if (params.wordCategoryList[0].cateId === '-999') {
        throw Object.assign(new Error('request stopped'),{code:'RISK_VERIFICATION_REQUIRED',executed:false});
      }
      return render({chartGroup:chartGroup.slice(1)});
    }});
  const result = await readAlimamaKeywordTrend({...options,period:'yesterday'},deps);
  assert.equal(result.status,'partial');
  assert.deepEqual(result.results.map(x=>x.status),['partial','unavailable','skipped']);
  assert.equal(result.results[0].rows.length,1);
  assert.ok(result.results[0].receipt.data);
  assert.equal(result.results[2].reason,'RISK_VERIFICATION_REQUIRED');
  assert.equal(calls.length,3);
});

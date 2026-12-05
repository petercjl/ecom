import test from 'node:test';
import assert from 'node:assert/strict';
import {main, parse} from '../lib/cli.mjs';
import {runRead} from '../lib/data/taobao/sycm.mjs';

const target = {id:'fixed-taobao', name:'Test Taobao'};
const options = {operation:'alimama.report', container:target.name};
const period = {'start-date':'2026-11-27', 'end-date':'2026-11-28'};
const sample = (id, date) => ({promotionId:id, campaignId:53, thedate:date, charge:0});
const page = (count, list) => ({info:{ok:true}, data:{count, list}});
const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());

const expectedItemFields = `
  adPv click charge ctr ecpc ecpm
  prepayInshopAmt prepayInshopNum prepayDirAmt prepayDirNum prepayIndirAmt prepayIndirNum gmvInshopNum gmvInshopAmt
  alipayDirAmt alipayIndirAmt alipayInshopAmt alipayInshopNum alipayDirNum alipayIndirNum cvr roi alipayPrepayInshopRoi
  alipayInshopCost inshopPotentialUv alipayInshopUv alipayInshopNumAvg alipayInshopAmtAvg
  cartInshopNum cartDirNum cartIndirNum cartRate itemColInshopNum shopColDirNum shopColInshopCost colCartNum colCartCost
  itemColCart itemColCartCost colNum itemColInshopCost itemColInshopRate cartCost itemColDirNum itemColIndirNum
  couponShopNum shoppingNum shoppingAmt
  wwNum
  inshopPv inshopUv inshopPotentialUvRate inshopPvRate deepInshopPv avgAccessPageNum
  rhRate rhNum hySgUv hyPayAmt hyPayNum
  newAlipayInshopUv newAlipayInshopUvRate
  naturalPayAmt orgNaturalPv
  xxHxAlipayInshopAmt xxHxNewAlipayAmt xxHxItemNum xxHxNewAlipayNum
`.trim().split(/\s+/);
const sharedFields = [
  'adPv', 'click', 'charge', 'ctr', 'ecpc', 'alipayInshopAmt', 'alipayInshopNum',
  'cvr', 'cartInshopNum', 'itemColInshopNum', 'shopColDirNum', 'colNum', 'itemColInshopCost',
];

function reportFixture(pages, reportType = 'item_promotion', countedRecoveryRequest) {
  const connection = {endpoint:{businessReadProtocol:1, businessRouteProtocol:1}};
  const events = [];
  const requestedPageSizes = [];
  let attempts = 0;
  return {
    events,
    requestedPageSizes,
    discover:() => connection,
    list:async selected => {
      assert.equal(selected, connection);
      return {containers:[target]};
    },
    randomInt:(min, max) => {
      events.push(['jitter', min, max]);
      return min + 437;
    },
    wait:async duration => events.push(['wait', duration]),
    registeredRequest:async (selected, options, operation, params, hash, route) => {
      assert.equal(selected, connection);
      assert.equal(options.container, target.id);
      assert.equal(operation, 'alimama.report');
      assert.equal(route.path, '/report/query.json');
      assert.equal(route.method, 'POST');
      assert.equal(hash, undefined);
      const usesCount = !params.offset || ['area','creative','real_time'].includes(reportType) ||
        attempts + 1 === countedRecoveryRequest;
      assert.equal(params.byPageWithoutCount, !usesCount);
      assert.equal(params.rptType, reportType);
      if (reportType === 'item_promotion') {
        assert.deepEqual(params.queryFieldIn, expectedItemFields);
        assert.equal(params.unifyType, 'zhai');
        assert.equal(params.effectEqual, 15);
      } else if (reportType !== 'coupon') {
        const expected = reportType === 'bidword' ? [...sharedFields, 'avgRank'] : sharedFields;
        assert.deepEqual(params.queryFieldIn, expected);
      }
      if (reportType === 'crowd') {
        assert.deepEqual(params.queryDomains, ['crowd','promotion','date','campaign','adgroup']);
        assert.equal(params.filterAppendSubwayChannel, true);
        assert.equal(params.filterNullCrowdSubwayTag, true);
        assert.equal(Object.hasOwn(params, 'subPromotionTypes'), false);
      } else if (reportType === 'area') {
        assert.deepEqual(params.queryDomains, ['province','city','date','campaign']);
        assert.equal(Object.hasOwn(params, 'subPromotionTypes'), false);
        assert.equal(Object.hasOwn(params, 'filterAppendSubwayChannel'), false);
      } else if (reportType === 'creative') {
        assert.deepEqual(params.queryDomains, ['creative','promotion','date','campaign']);
        assert.equal(Object.hasOwn(params, 'subPromotionTypes'), false);
      } else if (reportType === 'adgroup') {
        assert.deepEqual(params.queryDomains, ['adgroup','date','campaign']);
        assert.deepEqual(params.bizCodeIn, ['onebpSearch']);
      } else if (reportType === 'bidword') {
        assert.deepEqual(params.queryDomains, ['word','date','campaign','adgroup']);
        assert.deepEqual(params.bizCodeIn, ['onebpSearch']);
        assert.equal(params.isKeyWordNotContainChase, 'true');
        assert.ok(params.queryFieldIn.includes('avgRank'));
      } else if (reportType === 'other_promotion') {
        assert.deepEqual(params.queryDomains, ['promotion','date','campaign']);
        assert.deepEqual(params.strategySubPromotionTypeNotIn, ['11']);
        assert.equal(params.needCountAccelerate, false);
        assert.equal(Object.hasOwn(params, 'subPromotionTypes'), false);
      } else if (reportType === 'coupon') {
        assert.deepEqual(params.queryDomains, ['adgroup','coupon','date','campaign']);
        assert.deepEqual(params.bizCodeIn, ['onebpSearch']);
        assert.equal(params.needCountAccelerate, false);
        assert.equal(params.from, undefined);
        assert.deepEqual(params.queryFieldIn, [
          'newImpressionUv','clickUv','newAlipayInshopUv','newCartInshopUv',
          'newItemColInshopUv','newAlipayInshopAmt','newCtr','newCvr','newRoi',
          'adPv','click','charge','ctr','ecpc',
        ]);
      } else if (reportType === 'real_time') {
        assert.deepEqual(params.queryDomains, ['scene','campaign','date','original_scene']);
        assert.equal(params.fromRealTime, true);
        assert.equal(params.needCountAccelerate, false);
        assert.equal(params.from, undefined);
        assert.equal(params.effectEqual, undefined);
      } else if (reportType === 'campaign' || reportType === 'account') {
        assert.deepEqual(params.queryDomains, [reportType === 'account' ? 'scene' : 'campaign', 'date']);
        assert.equal(Object.hasOwn(params, 'subPromotionTypes'), false);
        assert.equal(Object.hasOwn(params, 'filterAppendSubwayChannel'), false);
      } else {
        assert.deepEqual(params.queryDomains, ['promotion', 'campaign', 'date']);
        assert.deepEqual(params.subPromotionTypes, ['ITEM']);
      }
      assert.equal(params.splitType, reportType === 'real_time' ? 'hour' : 'day');
      if (reportType === 'area') assert.ok([100,20].includes(params.pageSize));
      else if (reportType === 'bidword') assert.equal(params.pageSize, 100);
      else assert.equal(params.pageSize, ['campaign', 'account', 'creative', 'adgroup', 'other_promotion', 'coupon', 'real_time'].includes(reportType) ? 20 : 40);
      requestedPageSizes.push(params.pageSize);
      if (reportType === 'real_time') {
        assert.equal(params.startTime, today);
        assert.equal(params.endTime, today);
      } else if (reportType === 'area' && !options.date) {
        assert.equal(params.startTime, params.endTime);
        assert.ok(params.startTime >= options['start-date'] && params.endTime <= options['end-date']);
      } else {
        assert.equal(params.startTime, options.date ?? options['start-date']);
        assert.equal(params.endTime, options.date ?? options['end-date']);
      }
      events.push(['read', params.offset]);
      const response = pages.shift();
      if (response instanceof Error) throw response;
      return {instance:{id:'test-instance'}, container:target, operationId:String(++attempts), data:response};
    },
  };
}

test('registered report advertises the fixed product mode and accepts only a complete range or one date', async () => {
  const args = ['sycm', 'run', '--operation', 'alimama.report', '--container', target.name];
  assert.equal(parse([...args, '--date', '2026-12-03']).command, 'sycm run');
  for (const flags of [
    ['--date', '2026-02-30'],
    ['--start-date', '2026-12-03'],
    ['--start-date', '2026-12-03', '--end-date', '2026-12-02'],
    ['--date', '2026-12-03', '--end-date', '2026-12-03'],
    ['--date', '2026-12-03', '--params-json', '{}'],
    ['--date', '2026-12-03', '--recover-login'],
    ['--report', 'unit', '--date', '2026-12-03'],
    ['--report', 'crowd'],
    ['--report', 'crowd', '--date', '2026-12-03', '--params-json', '{}'],
  ]) assert.throws(() => parse([...args, ...flags]), {code:'INVALID_ARGUMENT'});
  const {operation} = await main(['sycm', 'schema', '--operation', 'alimama.report']);
  assert.deepEqual(operation.pageQuery.dimensions, ['product','campaign','date']);
  assert.equal(operation.pageQuery.grain, 'day');
  const {requestedFields, metricGroups} = operation.pageQuery;
  assert.equal(new Set(requestedFields).size, 68);
  assert.deepEqual(requestedFields, expectedItemFields);
  assert.equal(Object.keys(metricGroups).length, 10);
  assert.deepEqual(Object.values(metricGroups).flatMap(group => Object.keys(group)), requestedFields);
  assert.equal(metricGroups['潜在转化'].shopColInshopCost, '店铺收藏成本');
  assert.equal(Object.hasOwn(operation.pageQueries.crowd, 'requestedFields'), false);
  assert.deepEqual(operation.pageQuery.paging.countedPageRecovery, {maxAttempts:1,byPageWithoutCount:false});
  assert.equal(parse([...args, '--report', 'crowd', '--date', '2026-12-03']).options.report, 'crowd');
  assert.deepEqual(Object.keys(operation.pageQueries), ['item_promotion','crowd','area','campaign','account','creative','adgroup','bidword','other_promotion','coupon','real_time']);
  assert.deepEqual(operation.pageQueries.account.dimensions, ['scene','date']);
  assert.deepEqual(operation.pageQueries.creative.dimensions, ['creative','promotion','date','campaign']);
  assert.equal(operation.pageQueries.creative.paging.countEveryPage, true);
  assert.deepEqual(operation.pageQueries.adgroup.dimensions, ['adgroup','date','campaign']);
  assert.deepEqual(operation.pageQueries.bidword.dimensions, ['word','date','campaign','adgroup']);
  assert.deepEqual(operation.pageQueries.other_promotion.dimensions, ['content','date','campaign']);
  assert.deepEqual(operation.pageQueries.coupon.dimensions, ['adgroup','coupon','date','campaign']);
  assert.deepEqual(operation.pageQueries.real_time.dimensions, ['scene','campaign','date','original_scene']);
  assert.equal(operation.pageQueries.real_time.grain, 'hour');
  assert.deepEqual(operation.pageQueries.crowd.dimensions, ['crowd','promotion','date','campaign','adgroup']);
});

test('creative mode retains the same creative across subjects, campaigns and dates', async () => {
  const creative = (promotionId, campaignId, thedate) =>
    ({creativeId:23,promotionId,campaignId,thedate,creativeVedioPath:null,charge:0});
  const recent = Array.from({length:20}, (_, index) => creative(index + 1, 53, period['end-date']));
  const older = creative(1, 53, period['start-date']);
  const otherPlan = creative(1, 54, period['end-date']);
  const fixture = reportFixture([page(22,recent),page(22,[older,otherPlan])], 'creative');
  const report = await runRead({...options, report:'creative', ...period}, fixture);
  assert.deepEqual(fixture.events, [['read',0],['jitter',1000,2001],['wait',1437],['read',20]]);
  assert.equal(report.pagination.pageCount, 2);
  assert.deepEqual(report.data, {rowCount:22,days:[
    {date:older.thedate,rows:[older]},
    {date:period['end-date'],rows:[...recent,otherPlan]},
  ]});
});

test('adgroup mode reads every keyword-promotion unit page and preserves its plan and day', async () => {
  const unit = (adgroupId, campaignId, thedate) => ({adgroupId,campaignId,thedate,charge:0});
  const recent = Array.from({length:20}, (_, index) => unit(index + 1, 53, period['end-date']));
  const older = unit(1, 53, period['start-date']);
  const otherPlan = unit(1, 54, period['end-date']);
  const fixture = reportFixture([page(22,recent),page(0,[older,otherPlan])], 'adgroup');
  const report = await runRead({...options, report:'adgroup', ...period}, fixture);
  assert.deepEqual(fixture.events, [['read',0],['jitter',1000,2001],['wait',1437],['read',20]]);
  assert.equal(report.pagination.pageCount, 2);
  assert.deepEqual(report.data, {rowCount:22,days:[
    {date:older.thedate,rows:[older]},
    {date:period['end-date'],rows:[...recent,otherPlan]},
  ]});
});

test('bidword mode reads the final page and preserves keyword and package rows with matching IDs', async () => {
  const recent = Array.from({length:100}, (_, index) => ({
    bidwordId:index+1,bidWordType:'word',bidwordPkgId:5,campaignId:53,adgroupId:17,
    thedate:period['end-date'],avgRank:4,
  }));
  const older = {...recent[0],thedate:period['start-date']};
  const wordPackage = {...recent[0],bidWordType:'wordPkg',avgRank:null};
  const fixture = reportFixture([page(102,recent),page(0,[older,wordPackage])], 'bidword');
  const report = await runRead({...options, report:'bidword', ...period}, fixture);
  assert.deepEqual(fixture.events, [['read',0],['jitter',1000,2001],['wait',1437],['read',100]]);
  assert.equal(report.pagination.pageCount, 2);
  assert.deepEqual(report.data, {rowCount:102,days:[
    {date:older.thedate,rows:[older]},
    {date:period['end-date'],rows:[...recent,wordPackage]},
  ]});
});

test('content mode reads all pages and preserves a successful empty report', async () => {
  const recent = Array.from({length:20}, (_, index) => sample(index+1,period['end-date']));
  const older = {...sample(1,period['start-date']), promotionName:'Example content'};
  const otherPlan = {...recent[0],campaignId:54};
  const fixture = reportFixture([page(22,recent),page(0,[older,otherPlan])], 'other_promotion');
  const report = await runRead({...options, report:'other_promotion', ...period}, fixture);
  assert.deepEqual(fixture.events, [['read',0],['jitter',1000,2001],['wait',1437],['read',20]]);
  assert.equal(report.pagination.pageCount, 2);
  assert.deepEqual(report.data, {rowCount:22,days:[
    {date:older.thedate,rows:[older]},
    {date:period['end-date'],rows:[...recent,otherPlan]},
  ]});
  const emptyFixture = reportFixture([page(0,[])], 'other_promotion');
  const empty = await runRead({...options, report:'other_promotion', ...period}, emptyFixture);
  assert.deepEqual(emptyFixture.events, [['read',0]]);
  assert.deepEqual(empty.data, {rowCount:0,days:[]});
});

test('coupon mode reads all pages and preserves distinct benefit types for an ad group', async () => {
  const coupon = (adgroupId, couponTypeName, thedate) =>
    ({adgroupId,couponTypeName,thedate,campaignId:53,newImpressionUv:2,newRoi:null});
  const recent = Array.from({length:20}, (_, index) => coupon(index+1,'Example A',period['end-date']));
  const older = coupon(1,'Example A',period['start-date']);
  const otherType = coupon(1,'Example B',period['end-date']);
  const fixture = reportFixture([page(22,recent),page(0,[older,otherType])], 'coupon');
  const report = await runRead({...options, report:'coupon', ...period}, fixture);
  assert.deepEqual(fixture.events, [['read',0],['jitter',1000,2001],['wait',1437],['read',20]]);
  assert.equal(report.pagination.pageCount, 2);
  assert.deepEqual(report.data, {rowCount:22,days:[
    {date:older.thedate,rows:[older]},
    {date:period['end-date'],rows:[...recent,otherType]},
  ]});
});

test('realtime mode is today-only, keeps hourly rows distinct and verifies the final page', async () => {
  const args = ['sycm','run','--operation','alimama.report','--report','real_time','--container',target.name];
  assert.equal(parse(args).options.report, 'real_time');
  assert.equal(parse([...args,'--date',today]).options.date, today);
  assert.throws(() => parse([...args,'--date','2020-01-01']), {code:'INVALID_ARGUMENT'});
  assert.throws(() => parse([...args,'--start-date',today,'--end-date',today]), {code:'INVALID_ARGUMENT'});

  const row = (hour, originalSceneId = 17) => ({
    hourId:hour,thedate:`${today} ${String(hour).padStart(2,'0')}:00`,
    sceneId:12,campaignId:53,originalSceneId,charge:0,
  });
  const recent = Array.from({length:20}, (_, index) => row(index));
  const tail = [row(20),row(0,18)];
  const fixture = reportFixture([page(22,recent),page(22,tail)], 'real_time');
  const report = await runRead({...options,report:'real_time'}, fixture);
  assert.deepEqual(fixture.events, [['read',0],['jitter',1000,2001],['wait',1437],['read',20]]);
  assert.deepEqual(report.period, {startDate:today,endDate:today,timezone:'Asia/Shanghai',grain:'hour'});
  assert.equal(report.pagination.pageCount, 2);
  assert.deepEqual(report.data, {rowCount:22,days:[{date:today,rows:[...recent,...tail]}]});
  const invalid = reportFixture([page(1,[{...row(0),thedate:`${today} 24:00`}])], 'real_time');
  await assert.rejects(runRead({...options,report:'real_time'}, invalid), {code:'BUSINESS_RESPONSE_INVALID'});
});

test('account mode reads the last scene page and keeps the same scene across days', async () => {
  const scene = (sceneId, thedate) => ({sceneId,thedate,scene1Name:'Example',charge:0});
  const recent = Array.from({length:20}, (_, index) => scene(index + 1, period['end-date']));
  const older = scene(1, period['start-date']);
  const fixture = reportFixture([page(21,recent),page(0,[older])], 'account');
  const report = await runRead({...options, report:'account', ...period}, fixture);
  assert.deepEqual(fixture.events, [['read',0],['jitter',1000,2001],['wait',1437],['read',20]]);
  assert.equal(report.pagination.pageCount, 2);
  assert.deepEqual(report.data, {rowCount:21,days:[
    {date:older.thedate,rows:[older]},
    {date:period['end-date'],rows:recent},
  ]});
});

test('daily product mode reads all pages with bounded random waits and preserves every field', async () => {
  const recent = Array.from({length:40}, (_, idx) => sample(idx + 1, period['end-date']));
  recent[0] = {...recent[0],imgUrl:'https://example.com/item.png',shopColInshopCost:null};
  const older = {...sample(1, period['start-date']), promotionName:'Test item', click:5, shopColInshopCost:0};
  const fixture = reportFixture([page(41, recent), page(0, []), page(0, [older])]);
  const report = await runRead({...options, ...period}, fixture);
  assert.deepEqual(fixture.events, [
    ['read', 0], ['jitter', 1000, 2001], ['wait', 1437], ['read', 40],
    ['jitter', 2000, 3001], ['wait', 2437], ['read', 40],
  ]);
  assert.equal(report.operation, 'alimama.report');
  assert.deepEqual(report.requestedFields, expectedItemFields);
  assert.equal(report.pagination.pageCount, 2);
  assert.deepEqual(report.pagination.operationIds, ['1', '2', '3']);
  assert.deepEqual(report.data, {rowCount:41, days:[
    {date:period['start-date'], rows:[older]},
    {date:period['end-date'], rows:recent},
  ]});
});

test('daily product mode rejects persistent truncation, duplicate IDs and out-of-period rows', async () => {
  const single = {...options, date:'2026-12-03'};
  await assert.rejects(runRead(single, reportFixture([page(1, []), page(1, [])])),
    {code:'BUSINESS_RESPONSE_INVALID', operationId:'2'});
  await assert.rejects(runRead(single, reportFixture([page(1, [sample(1, '2026-12-02')])])),
    {code:'BUSINESS_RESPONSE_INVALID'});
  const repeated = sample(1, single.date);
  await assert.rejects(runRead(single, reportFixture([page(2, [repeated, repeated])])),
    {code:'BUSINESS_RESPONSE_INVALID', message:'Alimama returned a duplicate dimension row for 2026-12-03'});
  const empty = await runRead(single, reportFixture([page(0, [])]));
  assert.deepEqual(empty.data, {rowCount:0, days:[]});
  assert.deepEqual(empty.requestedFields, expectedItemFields);
  assert.equal(empty.pagination.pageCount, 1);
  const dimensionsOnly = {promotionId:5,campaignId:6,thedate:single.date};
  const noMetrics = await runRead(single, reportFixture([page(1, [dimensionsOnly])]));
  assert.deepEqual(noMetrics.requestedFields, expectedItemFields);
  assert.deepEqual(noMetrics.data.days[0].rows, [dimensionsOnly]);
});

test('daily product mode recovers a short page at the same offset then resumes normal pagination', async () => {
  const date = '2026-12-03';
  const rows = Array.from({length:81}, (_, index) => sample(index + 1, date));
  const middle = rows.slice(40, 80);
  const pages = [page(81, rows.slice(0, 40)), page(0, []), page(0, middle.slice(0, 1)),
    page(81, middle), page(0, rows.slice(80))];
  const fixture = reportFixture(pages, 'item_promotion', 4);
  const report = await runRead({...options, date}, fixture);
  assert.deepEqual(fixture.events, [
    ['read',0], ['jitter',1000,2001], ['wait',1437], ['read',40],
    ['jitter',2000,3001], ['wait',2437], ['read',40],
    ['jitter',2000,3001], ['wait',2437], ['read',40],
    ['jitter',1000,2001], ['wait',1437], ['read',80],
  ]);
  assert.deepEqual(report.data, {rowCount:81,days:[{date,rows}]});
  assert.deepEqual(report.pagination, {pageSize:40,pageCount:3,operationIds:['1','2','3','4','5']});
});

test('daily product mode fails with a receipt if counted recovery is short or disagrees with the total', async () => {
  const date = '2026-12-03';
  const first = Array.from({length:40}, (_, index) => sample(index + 1, date));
  for (const last of [page(41, []), page(42, [sample(41, date)])]) {
    const fixture = reportFixture([page(41, first), page(0, []), page(0, []), last], 'item_promotion', 4);
    await assert.rejects(runRead({...options, date}, fixture), {
      code:'BUSINESS_RESPONSE_INVALID', operationId:'4', executed:true,
      diagnostics:{
        phase:'report-pagination',reportType:'item_promotion',
        period:{startDate:date,endDate:date,timezone:'Asia/Shanghai',grain:'day'},
        offset:40,pageSize:40,totalRows:41,expectedRows:1,
        attempts:[
          {operationId:'2',byPageWithoutCount:true,actualRows:0,reportedTotalRows:0},
          {operationId:'3',byPageWithoutCount:true,actualRows:0,reportedTotalRows:0},
          {operationId:'4',byPageWithoutCount:false,actualRows:last.data.list.length,reportedTotalRows:last.data.count},
        ],
      },
    });
    assert.equal(fixture.events.filter(event => event[0] === 'read').length, 4);
  }
});

test('daily product mode budgets one counted recovery and stops on service failures', async () => {
  const date = '2026-12-03';
  const rows = Array.from({length:80}, (_, index) => sample(index + 1, date));
  const start = [page(81, rows.slice(0, 40)), page(0, []), page(0, [])];
  const fixture = reportFixture([...start, page(81, rows.slice(40)), page(0, []), page(0, [])],
    'item_promotion', 4);
  await assert.rejects(runRead({...options, date}, fixture), {code:'BUSINESS_RESPONSE_INVALID',operationId:'6'});
  assert.equal(fixture.events.filter(event => event[0] === 'read').length, 6);

  for (const code of ['RISK_VERIFICATION_REQUIRED', 'AUTH_REQUIRED', 'PERMISSION_REQUIRED']) {
    const blocked = reportFixture([...start, Object.assign(new Error('Service requires user action'), {code})],
      'item_promotion', 4);
    await assert.rejects(runRead({...options, date}, blocked), {code});
    assert.equal(blocked.events.filter(event => event[0] === 'read').length, 4);
  }
});

test('rate limit stops subsequent pages and generic Alimama queries preserve their contract', async () => {
  const recent = Array.from({length:40}, (_, idx) => sample(idx + 1, period['end-date']));
  const limit = Object.assign(new Error('Rate limited'), {code:'REQUEST_FAILED', httpStatus:429});
  const fixture = reportFixture([page(41, recent), limit]);
  await assert.rejects(runRead({...options, ...period}, fixture), {httpStatus:429});
  assert.deepEqual(fixture.events.map(event => event[0]), ['read', 'jitter', 'wait', 'read']);

  const summary = {rptType:'area', queryDomains:['province']};
  const result = await runRead({...options, 'params-json':JSON.stringify(summary)}, {
    discover:() => ({endpoint:{businessReadProtocol:1, businessRouteProtocol:1}}),
    registeredRequest:async (_connection, _options, operation, params) => {
      assert.equal(operation, 'alimama.report');
      assert.deepEqual(params, summary);
      return {data:page(0, [])};
    },
  });
  assert.equal(result.businessStatus, 'success');
  assert.deepEqual(result.data, page(0, []));
  assert.equal(Object.hasOwn(result, 'requestedFields'), false);
});

test('crowd mode keeps five dimensions and separates rows by crowd, unit and date', async () => {
  const crowdSample = (id, date, account, unit = 18) => ({
    ...sample(id, date), bpCrowdId:account, crowdType:5, adgroupId:unit, crowdName:'Crowd sample',
  });
  const recent = Array.from({length:40}, (_, idx) =>
    crowdSample(8, period['end-date'], idx + 1));
  const differentUnit = crowdSample(8, period['end-date'], 1, 19);
  const older = crowdSample(8, period['start-date'], 1);
  const fixture = reportFixture([page(42, recent), page(0, [differentUnit, older])], 'crowd');
  const result = await runRead({...options, report:'crowd', ...period}, fixture);
  assert.equal(result.reportType, 'crowd');
  assert.deepEqual(result.dimensions, ['crowd','promotion','date','campaign','adgroup']);
  assert.deepEqual(result.data, {rowCount:42, days:[
    {date:period['start-date'], rows:[older]},
    {date:period['end-date'], rows:[...recent, differentUnit]},
  ]});
  assert.deepEqual(fixture.events, [['read', 0], ['jitter', 1000, 2001], ['wait', 1437], ['read', 40]]);
});

test('area mode reads each date independently, retries inconsistent totals and preserves every row', async () => {
  const areaRow = (cityId, date, campaignId = 53) =>
    ({thedate:date, provinceId:10, cityId, campaignId, adPv:5});
  const firstDate = period['start-date'];
  const lastDate = period['end-date'];
  const older = Array.from({length:100}, (_, i) => areaRow(i + 1, firstDate));
  const anotherCampaign = areaRow(1, firstDate, 54);
  const recent = areaRow(1, lastDate);
  const fixture = reportFixture([
    page(101, older), page(103, [anotherCampaign]), page(101, [anotherCampaign]), page(1, [recent]),
  ], 'area');
  const report = await runRead({...options, report:'area', ...period}, fixture);
  assert.equal(report.reportType, 'area');
  assert.deepEqual(report.dimensions, ['province','city','date','campaign']);
  assert.deepEqual(report.data, {rowCount:102, days:[
    {date:firstDate, rows:[...older, anotherCampaign]},
    {date:lastDate, rows:[recent]},
  ]});
  assert.deepEqual(fixture.events, [
    ['read', 0], ['jitter', 1000, 2001], ['wait', 1437], ['read', 100],
    ['jitter', 2000, 3001], ['wait', 2437], ['read', 100],
    ['jitter', 1000, 2001], ['wait', 1437], ['read', 0],
  ]);
  assert.equal(report.pagination.pageSize, 100);
  assert.equal(report.pagination.pageCount, 3);
  assert.equal(report.period.startDate, firstDate);
  assert.equal(report.period.endDate, lastDate);
});

test('area mode uses smaller pages at the same offset when the original size stays inconsistent', async () => {
  const date = '2026-12-04';
  const rows = Array.from({length:121}, (_, i) =>
    ({thedate:date, provinceId:10, cityId:i+1, campaignId:53}));
  const fixture = reportFixture([
    page(121, rows.slice(0,100)), page(0, []), page(0, []),
    page(121, rows.slice(100,120)), page(121, rows.slice(120)),
  ], 'area');
  const result = await runRead({...options, report:'area', date}, fixture);
  assert.deepEqual(fixture.requestedPageSizes, [100,100,100,20,20]);
  assert.deepEqual(fixture.events.filter(e => e[0] === 'read').map(e => e[1]), [0,100,100,100,120]);
  assert.deepEqual(result.data, {rowCount:121,days:[{date,rows}]});
  assert.equal(result.pagination.pageCount, 3);
});

test('area mode fails if counted pages remain inconsistent even at the smaller page size', async () => {
  const date = '2026-12-04';
  const rows = Array.from({length:100}, (_, i) =>
    ({thedate:date, provinceId:10, cityId:i+1, campaignId:53}));
  const inconsistent = page(102, [{thedate:date, provinceId:10, cityId:101, campaignId:53}]);
  const fixture = reportFixture([page(101, rows), inconsistent, inconsistent, inconsistent], 'area');
  await assert.rejects(runRead({...options, report:'area', date}, fixture), {
    code:'BUSINESS_RESPONSE_INVALID',
    message:'Alimama changed the reported row count at offset 100',
  });
});

test('campaign mode reads through the partial final page and preserves the same plan on different days', async () => {
  const plan = (campaignId, thedate) => ({campaignId,thedate,charge:7});
  const recent = Array.from({length:20}, (_, i) => plan(i+1, period['end-date']));
  const older = [plan(1, period['start-date']), plan(2, period['start-date'])];
  const fixture = reportFixture([page(22,recent),page(0,older)], 'campaign');
  const report = await runRead({...options, report:'campaign', ...period}, fixture);
  assert.equal(report.reportType, 'campaign');
  assert.deepEqual(report.dimensions, ['campaign','date']);
  assert.deepEqual(report.data, {rowCount:22,days:[
    {date:period['start-date'],rows:older},
    {date:period['end-date'],rows:recent},
  ]});
  assert.deepEqual(fixture.events, [['read',0],['jitter',1000,2001],['wait',1437],['read',20]]);
  assert.equal(report.pagination.pageCount, 2);
});

import {randomInt} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';
import itemReportMetricGroups from './alimama-item-report-fields.json' with {type:'json'};

const itemReportFields = Object.values(itemReportMetricGroups).flatMap(group => Object.keys(group));

export const alimamaReportOperation = 'alimama.report';
const commonReport = {
  bizCode:'universalBP',
  fromRealTime:false,
  source:'baseReport',
  from:'pcBaseReport',
  byPage:true,
  totalTag:true,
  needCountAccelerate:true,
  pageSize:40,
  havingList:[],
  unifyType:'zhai',
  effectEqual:15,
  queryFieldIn:[
    'adPv', 'click', 'charge', 'ctr', 'ecpc', 'alipayInshopAmt', 'alipayInshopNum',
    'cvr', 'cartInshopNum', 'itemColInshopNum', 'shopColDirNum', 'colNum', 'itemColInshopCost',
  ],
};
const nextPageDelay = [1000, 2000];
const incompletePageRetryDelay = [2000, 3000];
const itemCountedPageRecovery = {maxAttempts:1, byPageWithoutCount:false};
const reports = {
  item_promotion:{
    name:'万相台-报表-商品报表-商品数据明细',
    aliases:['万相台商品报表', '万相台商品数据明细', '万相台商品分日报表'],
    dimensions:['product', 'campaign', 'date'],
    queryDomains:['promotion', 'campaign', 'date'],
    requiredIds:['promotionId', 'campaignId'],
    rowKey:['promotionId', 'campaignId'],
    filters:{subPromotionTypes:['ITEM'],queryFieldIn:itemReportFields},
  },
  crowd:{
    name:'万相台-报表-人群报表-人群数据明细',
    aliases:['万相台人群报表', '万相台人群数据明细', '万相台人群分日报表'],
    dimensions:['crowd', 'promotion', 'date', 'campaign', 'adgroup'],
    queryDomains:['crowd', 'promotion', 'date', 'campaign', 'adgroup'],
    requiredIds:['bpCrowdId', 'promotionId', 'campaignId', 'adgroupId'],
    rowKey:['bpCrowdId', 'crowdType', 'promotionId', 'campaignId', 'adgroupId'],
    filters:{filterAppendSubwayChannel:true, filterNullCrowdSubwayTag:true},
  },
  area:{
    name:'万相台-报表-地域报表-地域数据明细',
    aliases:['万相台地域报表', '万相台地域数据明细', '万相台地域分日报表'],
    dimensions:['province', 'city', 'date', 'campaign'],
    queryDomains:['province', 'city', 'date', 'campaign'],
    requiredIds:['provinceId', 'cityId', 'campaignId'],
    rowKey:['provinceId', 'cityId', 'campaignId'],
    filters:{},
    pageSize:100,
    fallbackPageSize:20,
    countEveryPage:true,
    partitionByDay:true,
  },
  campaign:{
    name:'万相台-报表-计划报表-计划数据明细',
    aliases:['万相台计划报表', '万相台计划数据明细', '万相台计划分日报表'],
    dimensions:['campaign', 'date'],
    queryDomains:['campaign', 'date'],
    requiredIds:['campaignId'],
    rowKey:['campaignId'],
    filters:{},
    pageSize:20,
  },
  account:{
    name:'万相台-报表-营销场景报表-营销场景数据明细',
    aliases:['万相台营销场景报表', '万相台营销场景数据明细', '万相台营销场景分日报表'],
    dimensions:['scene', 'date'],
    queryDomains:['scene', 'date'],
    requiredIds:['sceneId'],
    rowKey:['sceneId'],
    filters:{},
    pageSize:20,
  },
  creative:{
    name:'万相台-报表-创意报表-创意数据明细',
    aliases:['万相台创意报表', '万相台创意数据明细', '万相台创意分日报表'],
    dimensions:['creative', 'promotion', 'date', 'campaign'],
    queryDomains:['creative', 'promotion', 'date', 'campaign'],
    requiredIds:['creativeId', 'promotionId', 'campaignId'],
    rowKey:['creativeId', 'promotionId', 'campaignId'],
    filters:{},
    pageSize:20,
    countEveryPage:true,
  },
  adgroup:{
    name:'万相台-报表-单元报表-单元数据明细',
    aliases:['万相台单元报表', '万相台单元数据明细', '万相台单元分日报表'],
    dimensions:['adgroup', 'date', 'campaign'],
    queryDomains:['adgroup', 'date', 'campaign'],
    requiredIds:['adgroupId', 'campaignId'],
    rowKey:['adgroupId', 'campaignId'],
    filters:{bizCodeIn:['onebpSearch']},
    pageSize:20,
  },
  bidword:{
    name:'万相台-报表-关键词报表-关键词数据明细',
    aliases:['万相台关键词报表', '万相台关键词数据明细', '万相台关键词分日报表'],
    dimensions:['word', 'date', 'campaign', 'adgroup'],
    queryDomains:['word', 'date', 'campaign', 'adgroup'],
    requiredIds:['bidwordId', 'campaignId', 'adgroupId'],
    rowKey:['bidwordId', 'bidWordType', 'bidwordPkgId', 'campaignId', 'adgroupId'],
    filters:{
      bizCodeIn:['onebpSearch'],
      isKeyWordNotContainChase:'true',
      queryFieldIn:[...commonReport.queryFieldIn, 'avgRank'],
    },
    pageSize:100,
  },
  other_promotion:{
    name:'万相台-报表-内容报表-内容数据明细',
    aliases:['万相台内容报表', '万相台内容数据明细', '万相台内容分日报表'],
    dimensions:['content', 'date', 'campaign'],
    queryDomains:['promotion', 'date', 'campaign'],
    requiredIds:['promotionId', 'campaignId'],
    rowKey:['promotionId', 'campaignId'],
    filters:{
      needCountAccelerate:false,
      strategySubPromotionTypeNotIn:['11'],
    },
    pageSize:20,
  },
  coupon:{
    name:'万相台-报表-权益报表-权益数据明细',
    aliases:['万相台权益报表', '万相台权益数据明细', '万相台权益分日报表'],
    dimensions:['adgroup', 'coupon', 'date', 'campaign'],
    queryDomains:['adgroup', 'coupon', 'date', 'campaign'],
    requiredIds:['adgroupId', 'couponTypeName', 'campaignId'],
    rowKey:['adgroupId', 'couponTypeName', 'campaignId'],
    filters:{
      from:undefined,
      bizCodeIn:['onebpSearch'],
      needCountAccelerate:false,
      queryFieldIn:[
        'newImpressionUv', 'clickUv', 'newAlipayInshopUv', 'newCartInshopUv',
        'newItemColInshopUv', 'newAlipayInshopAmt', 'newCtr', 'newCvr', 'newRoi',
        'adPv', 'click', 'charge', 'ctr', 'ecpc',
      ],
    },
    pageSize:20,
  },
  real_time:{
    name:'万相台-报表-实时报表-实时数据明细',
    aliases:['万相台实时报表', '万相台实时数据明细', '万相台实时分小时报表'],
    dimensions:['scene', 'campaign', 'date', 'original_scene'],
    queryDomains:['scene', 'campaign', 'date', 'original_scene'],
    requiredIds:['sceneId', 'campaignId', 'originalSceneId'],
    rowKey:['sceneId', 'campaignId', 'originalSceneId'],
    filters:{from:undefined, fromRealTime:true, needCountAccelerate:false, effectEqual:undefined},
    pageSize:20,
    grain:'hour',
    countEveryPage:true,
  },
};

export const alimamaReportPageQueries = Object.fromEntries(
  Object.entries(reports).map(([reportType, {name, aliases, dimensions, grain = 'day', pageSize = commonReport.pageSize, fallbackPageSize, countEveryPage = false, partitionByDay = false}]) => [reportType, {
    name, aliases, reportType, dimensions, grain,
    ...(reportType === 'item_promotion' ? {
      requestedFields:[...itemReportFields],
      metricGroups:itemReportMetricGroups,
    } : {}),
    mode:reportType === 'real_time'
      ? 'Select --report real_time for hourly detail for today in Asia/Shanghai. The --date option is optional.'
      : 'Select --report and --date or --start-date and --end-date on sycm run',
    paging:{pageSize,countEveryPage,nextPageDelayMs:nextPageDelay,
      incompletePageRetryDelayMs:incompletePageRetryDelay,
      ...(reportType === 'item_promotion' ? {countedPageRecovery:itemCountedPageRecovery} : {}),
      ...(partitionByDay?{dateWindow:'day',fallbackPageSize}:{})},
  }]),
);
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value).toJSON()?.slice(0, 10) === value;
const shanghaiToday = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'});
const hourTimestamp = /^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):00$/;

export function alimamaRegisteredReportQuery(options) {
  if (!['report', 'date', 'start-date', 'end-date'].some(flag => Object.hasOwn(options, flag))) return;
  if (options.operation !== alimamaReportOperation || Object.hasOwn(options, 'params-json') ||
      options['recover-login']) {
    throw fail('INVALID_ARGUMENT',
      'Report and date flags select a detail mode of alimama.report and cannot be combined with --params-json or --recover-login');
  }
  const reportType = options.report ?? 'item_promotion';
  if (!Object.hasOwn(reports, reportType)) {
    throw fail('INVALID_ARGUMENT', 'Select --report from: ' + Object.keys(reports).join(', '));
  }
  const single = Object.hasOwn(options, 'date');
  const hasRange = Object.hasOwn(options, 'start-date') || Object.hasOwn(options, 'end-date');
  if (reportType === 'real_time') {
    const today = shanghaiToday.format(new Date());
    if (!options.container?.trim() || hasRange || (single && options.date !== today)) {
      throw fail('INVALID_ARGUMENT', 'Realtime detail requires --container and accepts only today in Asia/Shanghai as --date');
    }
    return {reportType, period:{startDate:today, endDate:today, timezone:'Asia/Shanghai', grain:'hour'}};
  }
  const startDate = single ? options.date : options['start-date'];
  const endDate = single ? options.date : options['end-date'];
  if (!options.container?.trim() || (single && hasRange) ||
      !isDate(startDate) || !isDate(endDate) || startDate > endDate) {
    throw fail('INVALID_ARGUMENT',
      'Specify --container and --date or an inclusive --start-date and --end-date (YYYY-MM-DD)');
  }
  return {reportType, period:{startDate, endDate, timezone:'Asia/Shanghai', grain:'day'}};
}

export async function readAlimamaReport({reportType, period}, read, deps = {}) {
  const query = {reportType, period};
  if (!reports[reportType].partitionByDay || period.startDate === period.endDate) {
    return readAlimamaReportWindow(query, read, deps);
  }
  const wait = deps.wait ?? pause;
  const jitter = deps.randomInt ?? randomInt;
  const days = [];
  const operationIds = [];
  let result;
  let rowCount = 0;
  let pageCount = 0;
  const start = Date.parse(period.startDate);
  const end = Date.parse(period.endDate);
  for (let day = start; day <= end; day += 86400000) {
    if (result) await wait(jitter(nextPageDelay[0], nextPageDelay[1] + 1));
    const date = new Date(day).toISOString().slice(0, 10);
    result = await readAlimamaReportWindow({
      reportType, period:{...period,startDate:date,endDate:date},
    }, read, deps);
    days.push(...result.data.days);
    operationIds.push(...result.pagination.operationIds);
    rowCount += result.data.rowCount;
    pageCount += result.pagination.pageCount;
  }
  return {...result,period,data:{rowCount,days},
    pagination:{...result.pagination,pageCount,operationIds}};
}

async function readAlimamaReportWindow({reportType, period}, read, deps) {
  const reportSpec = reports[reportType];
  const itemReport = reportType === 'item_promotion';
  const {dimensions, queryDomains, requiredIds, rowKey, filters,
    pageSize:initialPageSize = commonReport.pageSize, fallbackPageSize, countEveryPage = false} = reportSpec;
  const hourly = period.grain === 'hour';
  let pageSize = initialPageSize;
  let pageCount = 0;
  const wait = deps.wait ?? pause;
  const jitter = deps.randomInt ?? randomInt;
  const days = new Map();
  const identities = new Set();
  const operationIds = [];
  let countedRecoveryUsed = false;
  let result, rowCount;
  const readPage = async (offset, requireCount) => {
    const selected = await read({
      ...commonReport,...filters,rptType:reportType,queryDomains,pageSize,
      startTime:period.startDate, endTime:period.endDate, offset,
      splitType:period.grain,
      byPageWithoutCount:!requireCount,
    });
    if (selected.data?.info?.ok !== true || !Array.isArray(selected.data.data?.list)) {
      throw fail('BUSINESS_RESPONSE_INVALID', 'Alimama did not return a successful report page',
        {operationId:selected.operationId, executed:true});
    }
    operationIds.push(selected.operationId);
    return selected;
  };
  for (let offset = 0; offset === 0 || offset < rowCount;) {
    if (offset > 0) await wait(jitter(nextPageDelay[0], nextPageDelay[1] + 1));
    let checkCount = offset === 0 || countEveryPage;
    const attempts = [];
    let report;
    const load = async () => {
      result = await readPage(offset, checkCount);
      report = result.data.data;
      if (itemReport) {
        attempts.push({
          operationId:result.operationId, byPageWithoutCount:!checkCount,
          actualRows:report.list.length,
          reportedTotalRows:Number.isSafeInteger(report.count) ? report.count : null,
        });
      }
    };
    await load();
    if (offset === 0) rowCount = report.count;
    const invalid = message => fail('BUSINESS_RESPONSE_INVALID', message,
      {operationId:result.operationId, executed:true});
    if (!Number.isSafeInteger(rowCount) || rowCount < 0 || rowCount > 2147483647) {
      throw invalid('Alimama did not return a valid total row count');
    }
    const expected = () => Math.min(pageSize, rowCount - offset);
    const invalidPage = message => {
      const error = invalid(message);
      if (itemReport) {
        error.diagnostics = {
          phase:'report-pagination', reportType, period, offset, pageSize,
          totalRows:rowCount, expectedRows:expected(), attempts,
        };
      }
      return error;
    };
    const inconsistent = () => report.list.length !== expected() || (checkCount && report.count !== rowCount);
    const retry = async () => {
      await wait(jitter(incompletePageRetryDelay[0], incompletePageRetryDelay[1] + 1));
      await load();
    };
    if (inconsistent()) await retry();
    if (inconsistent() && itemReport && !checkCount && !countedRecoveryUsed) {
      countedRecoveryUsed = true;
      checkCount = true;
      await retry();
    }
    if (inconsistent() && fallbackPageSize && pageSize > fallbackPageSize) {
      pageSize = fallbackPageSize;
      await retry();
    }
    if (checkCount && report.count !== rowCount) {
      throw invalidPage('Alimama changed the reported row count at offset ' + offset);
    }
    if (report.list.length !== expected()) {
      throw invalidPage('Alimama report page at offset ' + offset + ' returned ' +
        report.list.length + ' rows, expected ' + expected() + ' for the original total of ' + rowCount);
    }
    for (const row of report.list) {
      const timestamp = row?.thedate;
      const date = hourly && typeof timestamp === 'string' ? timestamp.slice(0, 10) : timestamp;
      if (!isDate(date) || date < period.startDate || date > period.endDate ||
          (hourly && !hourTimestamp.test(timestamp)) ||
          requiredIds.some(field => row[field] === undefined || row[field] === null || row[field] === '')) {
        throw invalid('Alimama returned a row outside the requested date or without a required dimension ID');
      }
      const identity = JSON.stringify([timestamp, ...rowKey.map(field => String(row[field] ?? ''))]);
      if (identities.has(identity)) {
        throw invalid('Alimama returned a duplicate dimension row for ' + date);
      }
      identities.add(identity);
      if (!days.has(date)) days.set(date, []);
      days.get(date).push(row);
    }
    pageCount += 1;
    if (rowCount === 0) break;
    offset += report.list.length;
  }
  return {
    ...result,
    period,
    reportType,
    dimensions,
    ...(itemReport ? {requestedFields:[...filters.queryFieldIn]} : {}),
    data:{
      rowCount,
      days:[...days.keys()].sort().map(date => ({date, rows:days.get(date)})),
    },
    pagination:{pageSize:initialPageSize,pageCount,operationIds},
  };
}

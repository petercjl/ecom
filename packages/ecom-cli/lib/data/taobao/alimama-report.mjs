import {randomInt} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';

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
  splitType:'day',
  queryFieldIn:[
    'adPv', 'click', 'charge', 'ctr', 'ecpc', 'alipayInshopAmt', 'alipayInshopNum',
    'cvr', 'cartInshopNum', 'itemColInshopNum', 'shopColDirNum', 'colNum', 'itemColInshopCost',
  ],
};
const nextPageDelay = [1000, 2000];
const incompletePageRetryDelay = [2000, 3000];
const reports = {
  item_promotion:{
    name:'万相台-报表-商品报表-商品数据明细',
    aliases:['万相台商品报表', '万相台商品数据明细', '万相台商品分日报表'],
    dimensions:['product', 'campaign', 'date'],
    queryDomains:['promotion', 'campaign', 'date'],
    requiredIds:['promotionId', 'campaignId'],
    rowKey:['promotionId', 'campaignId'],
    filters:{subPromotionTypes:['ITEM']},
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
};

export const alimamaReportPageQueries = Object.fromEntries(
  Object.entries(reports).map(([reportType, {name, aliases, dimensions}]) => [reportType, {
    name, aliases, reportType, dimensions, grain:'day',
    mode:'Select --report and --date or --start-date and --end-date on sycm run',
    paging:{pageSize:commonReport.pageSize,nextPageDelayMs:nextPageDelay,incompletePageRetryDelayMs:incompletePageRetryDelay},
  }]),
);
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value).toJSON()?.slice(0, 10) === value;

export function alimamaRegisteredReportQuery(options) {
  if (!['report', 'date', 'start-date', 'end-date'].some(flag => Object.hasOwn(options, flag))) return;
  if (options.operation !== alimamaReportOperation || Object.hasOwn(options, 'params-json') ||
      options['recover-login']) {
    throw fail('INVALID_ARGUMENT',
      'Report and date flags select a daily detail mode of alimama.report and cannot be combined with --params-json or --recover-login');
  }
  const reportType = options.report ?? 'item_promotion';
  if (!Object.hasOwn(reports, reportType)) {
    throw fail('INVALID_ARGUMENT', 'Select --report item_promotion or crowd');
  }
  const single = Object.hasOwn(options, 'date');
  const hasRange = Object.hasOwn(options, 'start-date') || Object.hasOwn(options, 'end-date');
  const startDate = single ? options.date : options['start-date'];
  const endDate = single ? options.date : options['end-date'];
  if (!options.container?.trim() || (single && hasRange) ||
      !isDate(startDate) || !isDate(endDate) || startDate > endDate) {
    throw fail('INVALID_ARGUMENT',
      'Specify --container and --date or an inclusive --start-date and --end-date (YYYY-MM-DD)');
  }
  return {reportType, period:{startDate, endDate, timezone:'Asia/Shanghai', grain:'day'}};
}

export async function readAlimamaDailyReport({reportType, period}, read, deps = {}) {
  const reportSpec = reports[reportType];
  const {dimensions, queryDomains, requiredIds, rowKey, filters} = reportSpec;
  const wait = deps.wait ?? pause;
  const jitter = deps.randomInt ?? randomInt;
  const {pageSize} = commonReport;
  const days = new Map();
  const identities = new Set();
  const operationIds = [];
  let result, rowCount;
  const readPage = async offset => {
    const selected = await read({
      ...commonReport,...filters,rptType:reportType,queryDomains,
      startTime:period.startDate, endTime:period.endDate, offset,
      byPageWithoutCount:offset > 0,
    });
    if (selected.data?.info?.ok !== true || !Array.isArray(selected.data.data?.list)) {
      throw fail('BUSINESS_RESPONSE_INVALID', 'Alimama did not return a successful report page',
        {operationId:selected.operationId, executed:true});
    }
    operationIds.push(selected.operationId);
    return selected;
  };
  for (let offset = 0; offset === 0 || offset < rowCount; offset += pageSize) {
    if (offset > 0) await wait(jitter(nextPageDelay[0], nextPageDelay[1] + 1));
    result = await readPage(offset);
    let report = result.data.data;
    if (offset === 0) rowCount = report.count;
    const invalid = message => fail('BUSINESS_RESPONSE_INVALID', message,
      {operationId:result.operationId, executed:true});
    if (!Number.isSafeInteger(rowCount) || rowCount < 0 || rowCount > 2147483647) {
      throw invalid('Alimama did not return a valid total row count');
    }
    const expected = Math.min(pageSize, rowCount - offset);
    if (report.list.length !== expected) {
      await wait(jitter(incompletePageRetryDelay[0], incompletePageRetryDelay[1] + 1));
      result = await readPage(offset);
      report = result.data.data;
    }
    if (report.list.length !== expected || (offset === 0 && report.count !== rowCount)) {
      throw invalid('Alimama report page at offset ' + offset + ' returned ' +
        report.list.length + ' rows, expected ' + expected + ' for the original total of ' + rowCount);
    }
    for (const row of report.list) {
      const date = row?.thedate;
      if (!isDate(date) || date < period.startDate || date > period.endDate ||
          requiredIds.some(field => row[field] === undefined || row[field] === null || row[field] === '')) {
        throw invalid('Alimama returned a row outside the requested date or without a required dimension ID');
      }
      const identity = JSON.stringify([date, ...rowKey.map(field => String(row[field] ?? ''))]);
      if (identities.has(identity)) {
        throw invalid('Alimama returned a duplicate dimension row for ' + date);
      }
      identities.add(identity);
      if (!days.has(date)) days.set(date, []);
      days.get(date).push(row);
    }
  }
  return {
    ...result,
    period,
    reportType,
    dimensions,
    data:{
      rowCount,
      days:[...days.keys()].sort().map(date => ({date, rows:days.get(date)})),
    },
    pagination:{pageSize, pageCount:Math.max(1, Math.ceil(rowCount / pageSize)), operationIds},
  };
}

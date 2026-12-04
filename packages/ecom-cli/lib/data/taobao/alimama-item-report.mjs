import {randomInt} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';

export const alimamaReportOperation = 'alimama.report';
const productReport = {
  bizCode:'universalBP',
  fromRealTime:false,
  source:'baseReport',
  from:'pcBaseReport',
  byPage:true,
  totalTag:true,
  needCountAccelerate:true,
  rptType:'item_promotion',
  pageSize:40,
  havingList:[],
  unifyType:'zhai',
  effectEqual:15,
  splitType:'day',
  subPromotionTypes:['ITEM'],
  queryFieldIn:[
    'adPv', 'click', 'charge', 'ctr', 'ecpc', 'alipayInshopAmt', 'alipayInshopNum',
    'cvr', 'cartInshopNum', 'itemColInshopNum', 'shopColDirNum', 'colNum', 'itemColInshopCost',
  ],
  queryDomains:['promotion', 'campaign', 'date'],
};
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value).toJSON()?.slice(0, 10) === value;

export function alimamaRegisteredReportPeriod(options) {
  if (!['date', 'start-date', 'end-date'].some(flag => Object.hasOwn(options, flag))) return;
  if (options.operation !== alimamaReportOperation || Object.hasOwn(options, 'params-json') ||
      options['recover-login']) {
    throw fail('INVALID_ARGUMENT',
      'Date flags select the product detail mode of alimama.report and cannot be combined with --params-json or --recover-login');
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
  return {startDate, endDate, timezone:'Asia/Shanghai', grain:'day'};
}

export async function readAlimamaRegisteredItemReport(period, read, deps = {}) {
  const wait = deps.wait ?? pause;
  const jitter = deps.randomInt ?? randomInt;
  const {pageSize} = productReport;
  const days = new Map();
  const identities = new Set();
  const operationIds = [];
  let result, rowCount;
  const readPage = async offset => {
    const selected = await read({
      ...productReport,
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
    if (offset > 0) await wait(jitter(1000, 2001));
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
      await wait(jitter(2000, 3001));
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
          !row.promotionId || !row.campaignId) {
        throw invalid('Alimama returned a row outside the requested date or without a product or campaign ID');
      }
      const identity = JSON.stringify([date, String(row.promotionId), String(row.campaignId)]);
      if (identities.has(identity)) {
        throw invalid('Alimama returned a duplicate product and campaign row for ' + date);
      }
      identities.add(identity);
      if (!days.has(date)) days.set(date, []);
      days.get(date).push(row);
    }
  }
  return {
    ...result,
    period,
    dimensions:['product', 'campaign', 'date'],
    data:{
      rowCount,
      days:[...days.keys()].sort().map(date => ({date, rows:days.get(date)})),
    },
    pagination:{pageSize, pageCount:Math.max(1, Math.ceil(rowCount / pageSize)), operationIds},
  };
}

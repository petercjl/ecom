import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';
import {discover, readMailbox, resolveContainer} from '../../browser/session.mjs';
import {dataRouteSchema, readDataRoute} from '../managed-routes.mjs';

const operation = 'data.alimama-item-report';
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value).toJSON()?.slice(0, 10) === value;

export function alimamaReportPeriod(options) {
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

export async function alimamaItemReport(options, deps = {}) {
  const period = alimamaReportPeriod(options);
  const connection = (deps.discover ?? discover)(options);
  const listed = await (deps.list ?? readMailbox)(connection);
  const container = resolveContainer(listed.containers, options.container);
  const pageSize = dataRouteSchema(operation).operation.body.pageSize;
  const read = deps.read ?? readDataRoute;
  const wait = deps.wait ?? pause;
  const days = new Map();
  const identities = new Set();
  const operationIds = [];
  let result, rowCount;
  const readPage = async offset => {
    const selected = await read({
      ...options,
      container:container.id,
      operation,
      'params-json':JSON.stringify({
        startTime:period.startDate, endTime:period.endDate, offset,
        byPageWithoutCount:offset > 0,
      }),
    }, {discover:() => connection});
    operationIds.push(selected.operationId);
    return selected;
  };
  for (let offset = 0; offset === 0 || offset < rowCount; offset += pageSize) {
    if (offset > 0) await wait(1000);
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
      await wait(2000);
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

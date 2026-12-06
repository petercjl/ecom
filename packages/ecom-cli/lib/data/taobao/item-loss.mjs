import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';
import {discover, instanceOf, readMailbox, resolveContainer} from '../../browser/session.mjs';
import {operationSchema, runRead} from './sycm.mjs';

const detailOp = 'item.detail-list';
const rankOp = 'item.loss-rank';
const timeZone = 'Asia/Shanghai';
const shanghaiDate = new Intl.DateTimeFormat('sv-SE', {timeZone});
const dateText = date => date.toISOString().slice(0, 10);
const pageSize = 20;
const rankFilters = {
  detailType: 'all', level2LossStatus: 'all', pageSize,
  orderBy: 'itemLossUvIndex', order: 'desc',
};
const destinationLabels = {'cate-pay': '跳失后购买', 'cate-not-pay': '跳失后未购买'};
const isId = value => typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value);
const asId = value => (Number.isSafeInteger(value) && value > 0) || isId(value) ? String(value) : null;
const metric = (row, key) => row?.[key]?.value ?? null;

export function validateItemLossOptions(options) {
  if (!options.container?.trim() || !isId(options['item-id']))
    throw fail('INVALID_ARGUMENT', 'Specify --container and --item-id with a numeric Taobao/Tmall product ID');
}

export function itemLossPeriod(now = new Date()) {
  const end = new Date(shanghaiDate.format(now));
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 6);
  return {dateType: 'recent7', startDate: dateText(start), endDate: dateText(end), timeZone, days: 7};
}

const sourceFor = operation => {
  const {origin, path, method} = operationSchema(operation);
  return {operation, method, endpoint: origin + path};
};
const receipt = result => ({
  fetchedAt: result.fetchedAt, traceId: result.data.traceId, httpStatus: result.httpStatus,
  code: result.data.code, message: result.data.message,
});
const invalid = (detail, result) =>
  fail('BUSINESS_RESPONSE_INVALID', detail, {executed: true, operationId: result.operationId});

function statDate(row, period, result) {
  const timestamp = metric(row, 'statDate');
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) ||
      !Number.isFinite(new Date(timestamp).getTime()) ||
      shanghaiDate.format(new Date(timestamp)) !== period.endDate) {
    throw invalid('The returned statistic date does not match the requested seven-day period', result);
  }
  return period.endDate;
}

function moduleRows(result, itemId, period) {
  const rows = result.data.data;
  if (!Array.isArray(rows)) throw invalid('Expected a list of product detail modules', result);
  const types = new Set();
  return rows.map(row => {
    const detailType = metric(row, 'detailType');
    if (asId(metric(row, 'itemId')) !== itemId || typeof detailType !== 'string' ||
        !detailType || types.has(detailType)) {
      throw invalid('Product detail modules contain a different product or an invalid module key', result);
    }
    types.add(detailType);
    return {
      detailType,
      detailLabel: detailType === 'sku' ? 'SKU' : metric(row, 'detailTypeCn'),
      exposureUv: metric(row, 'itemExposeUv'),
      interactionUv: metric(row, 'itemInteractUv'),
      lossUv: metric(row, 'itemLossUv'),
      lossRate: metric(row, 'itemLossRate'),
      cartUv: metric(row, 'itemCartUv'),
      orderUv: metric(row, 'itemOrderUv'),
      payUv: metric(row, 'itemPayUv'),
      collectUv: metric(row, 'itemCollectUv'),
      cartRate: metric(row, 'itemCartConvertRate'),
      payRate: metric(row, 'itemPayConvertRate'),
      statDate: statDate(row, period, result),
      platform: row,
    };
  });
}

async function readRankGroup(read, destinationType, period) {
  const destinationLabel = destinationLabels[destinationType];
  const rows = [], pages = [], seen = new Set();
  let reportedCount, status = 'complete';
  for (let page = 1; page === 1 || rows.length < reportedCount; page++) {
    const result = await read(rankOp, {
      ...rankFilters, level1LossStatus: destinationType, page, indexes: 'itemLossUvIndex',
    });
    const payload = result.data.data;
    pages.push({page, pageSize, marketVersion: payload?.mktVersion, ...receipt(result)});
    if (payload?.isBlocked === true) {
      status = 'blocked';
      break;
    }
    if (page === 1 && Array.isArray(payload) && payload.length === 0) {
      status = 'empty';
      reportedCount = 0;
      break;
    }
    const {data, recordCount} = payload?.data ?? {};
    if (!Number.isSafeInteger(recordCount) || recordCount < 0 ||
        (reportedCount !== undefined && reportedCount !== recordCount) ||
        !Array.isArray(data) || data.length !== Math.min(pageSize, recordCount - rows.length)) {
      throw invalid('Destination ranking page count or coverage is inconsistent', result);
    }
    reportedCount = recordCount;
    for (const row of data) {
      const itemId = asId(metric(row, 'itemId') ?? row?.item?.itemId);
      if (!itemId || seen.has(itemId) || metric(row, 'level1LossStatus') !== destinationType) {
        throw invalid('Destination ranking has a duplicate product or an unexpected destination group', result);
      }
      seen.add(itemId);
      rows.push({
        destinationType, destinationLabel, rank: rows.length + 1, itemId,
        itemTitle: row.item?.title ?? null,
        shopId: asId(metric(row, 'sellerId') ?? row.item?.userId),
        shopName: row.shop?.title ?? null,
        lossPopularity: metric(row, 'itemLossUvIndex'),
        isOwnShopItem: metric(row, 'isSelfItem'),
        itemUrl: row.item?.detailUrl ?? null,
        itemImageUrl: row.item?.pictUrl ?? null,
        shopUrl: row.shop?.shopUrl ?? null,
        statDate: statDate(row, period, result),
        platform: row,
      });
    }
    if (reportedCount === 0) status = 'empty';
  }
  return {destinationType, destinationLabel, reportedCount: reportedCount ?? null, returnedCount: rows.length,
    status, pages, rows};
}

export async function readItemLoss(options, deps = {}) {
  validateItemLossOptions(options);
  const connection = (deps.discover ?? discover)(options);
  const {containers} = await (deps.list ?? readMailbox)(connection);
  const container = resolveContainer(containers, options.container);
  const itemId = options['item-id'];
  const period = itemLossPeriod(deps.now?.());
  const params = {itemId, dateType: period.dateType, dateRange: period.startDate + '|' + period.endDate, byrType: 'all'};
  let firstRead = true;
  const read = async (operation, filters) => {
    if (!firstRead) await (deps.pause ?? pause)(4000);
    const recoverLogin = firstRead && options['recover-login'];
    firstRead = false;
    return (deps.read ?? runRead)({...options, container: container.id, operation,
      'recover-login': recoverLogin,
      'params-json': JSON.stringify({...params, ...filters})}, {discover: () => connection});
  };
  const detail = await read(detailOp);
  const modules = moduleRows(detail, itemId, period);
  const groups = [], destinations = [];
  for (const type of Object.keys(destinationLabels)) {
    const {rows, ...group} = await readRankGroup(read, type, period);
    groups.push(group);
    destinations.push(...rows);
  }
  return {
    ok: true, schemaVersion: 1, report: 'item-loss',
    status: groups.some(group => group.status === 'blocked') ? 'partial' : 'complete',
    instance: instanceOf(connection), container, itemId, period,
    tables: {
      destinations: {
        title: '流失去向商品',
        source: {...sourceFor(rankOp), filters: {...rankFilters}, overallRankReturned: false},
        returnedCount: destinations.length,
        distinctItemCount: new Set(destinations.map(row => row.itemId)).size,
        groups, rows: destinations,
      },
      modules: {
        title: '各详情模块流失情况',
        source: {...sourceFor(detailOp), ...receipt(detail)},
        returnedCount: modules.length, rows: modules,
      },
    },
  };
}

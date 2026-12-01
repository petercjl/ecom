import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {exists, fail, writeNew} from '../../common.mjs';
import {callMailbox, discover, readMailbox, requestInConnection, resolveContainer} from '../../browser/session.mjs';
import {businessResponse} from './sycm.mjs';

const origin = 'https://sycm.taobao.com';
const form = {channelName:'天猫淘宝', dataPlatform:'生意参谋', dataType:'商品', dataDimension:'经营投产比'};
const page = '生意参谋-自助分析-取数报表-商品-经营投产比';
const idPattern = /^[1-9]\d{0,19}$/;
const tempPrefix = 'ecom-roi-temp-';
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const allStatuses = ['Y','N'];
const signedHost = 'one-fetch-report.oss-cn-zhangjiakou.aliyuncs.com';
const timeout = 120000;
const maxWorkbookBytes = 64 * 1024 * 1024;

function validDate(date) {
  return typeof date === 'string' && datePattern.test(date) &&
    new Date(date).toJSON()?.slice(0, 10) === date;
}

export function validateItemRoiOptions(action, options) {
  if (action === 'create') {
    const {['start-date']:startDate, ['end-date']:endDate} = options;
    if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) {
      throw fail('INVALID_ARGUMENT', 'Specify a valid inclusive --start-date and --end-date in YYYY-MM-DD');
    }
    if (Date.parse(endDate) - Date.parse(startDate) >= 90 * 86400000) {
      throw fail('INVALID_ARGUMENT', 'Select at most 90 calendar days per report');
    }
    if (options['item-ids'] !== undefined) productIds(options['item-ids']);
  } else if (['read','cleanup'].includes(action) && !idPattern.test(options['report-id'] ?? '')) {
    throw fail('INVALID_ARGUMENT', 'Specify --report-id from the ROI report create result');
  }
}

function productIds(input) {
  if (input === undefined) return [];
  const ids = [...new Set(input.split(',').map(part => part.trim()))];
  if (ids.length > 100 || ids.some(id => !idPattern.test(id))) {
    throw fail('INVALID_ARGUMENT', 'Specify at most 100 comma-separated numeric product IDs, or omit --item-ids for all products');
  }
  return ids;
}

async function target(options, deps) {
  const connection = (deps.discover ?? discover)(options);
  const listed = await (deps.list ?? readMailbox)(connection);
  const container = resolveContainer(listed.containers, options.container);
  const publicTarget = {instance:listed.instance,container};
  async function read(route, params) {
    const url = new URL('/lyone/fetchData/' + route + '.json', origin);
    url.search = new URLSearchParams(params).toString();
    const result = await (deps.request ?? requestInConnection)(connection, {container:container.id, url:url.href});
    return businessResponse(result.data).data;
  }
  function requireProtocol() {
    if (connection.endpoint.sycmRoiReportProtocol !== 1) {
      throw fail('BROWSER_UPGRADE_REQUIRED', 'This Ecom build does not support native ROI report creation and cleanup');
    }
  }
  async function post(action, params) {
    requireProtocol();
    const result = await (deps.mailbox ?? callMailbox)(connection, {method:'sycm.roi.report',containerId:container.id,action,params}, 60000);
    if (result.containerId !== container.id || result.businessOperation !== 'sycm.report.roi-' + action ||
        result.httpStatus !== 200 || !Object.hasOwn(result, 'data')) {
      throw fail('PROTOCOL_MISMATCH', 'ROI report response does not match the selected container or operation', {executed:'unknown'});
    }
    return businessResponse(result.data).data;
  }
  return {publicTarget, read, post, requireProtocol};
}

export async function itemRoiCatalog(options, deps = {}) {
  return (await catalog(await target(options, deps))).summary;
}

async function listSources(read) {
  const shops = await read('getAllShopListWithNoAuth');
  if (!Array.isArray(shops)) throw fail('BUSINESS_RESPONSE_INVALID', 'Missing report source shops');
  const sourceShops = shops.filter(shop => shop?.haveAuth === true && typeof shop.shopName === 'string');
  if (!sourceShops.length) throw fail('PERMISSION_REQUIRED', 'No authorized report source shops in the selected container');
  return sourceShops;
}

async function catalog({publicTarget,read}) {
  const sourceShops = await listSources(read);
  const dateTypes = await read('getDateTypeList', form);
  if (!Array.isArray(dateTypes) || !dateTypes.includes('day')) {
    throw fail('BUSINESS_RESPONSE_INVALID', 'The platform did not return the daily report grain');
  }
  const dates = await read('getValidDate', {...form, dateType:'day'});
  const filters = await read('getDimFilterList', form);
  const startDate = dates?.dateStart?.slice?.(0, 10);
  const endDate = dates?.dateEnd?.slice?.(0, 10);
  const status = Array.isArray(filters) && filters.find(filter => filter?.columnName === 'is_online');
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate ||
      typeof status?.columnEnums?.Y !== 'string' || typeof status?.columnEnums?.N !== 'string') {
    throw fail('BUSINESS_RESPONSE_INVALID', 'Missing valid report dates or product status options');
  }
  const productStatuses = allStatuses.map(value => ({value,label:status.columnEnums[value]}));
  return {
    sourceShops,
    summary:{
      ok:true, schemaVersion:1, ...publicTarget, page,
      sourceShops:sourceShops.map(shop => shop.shopName),
      dateType:'day', supportedDateRange:{startDate,endDate}, productStatuses,
    },
  };
}

function singleSource(shops) {
  if (shops.length !== 1) throw fail('REPORT_SHOP_AMBIGUOUS', 'The selected container has more than one authorized report shop');
  const shop = shops[0];
  const id = String(shop.id ?? '');
  if (!idPattern.test(id)) throw fail('BUSINESS_RESPONSE_INVALID', 'Missing authorized report shop ID');
  return {id,name:shop.shopName};
}

export async function createItemRoiReport(options, deps = {}) {
  validateItemRoiOptions('create', options);
  const current = await target(options, deps);
  current.requireProtocol();
  const {sourceShops, summary:{supportedDateRange}} = await catalog(current);
  const shop = singleSource(sourceShops);
  const {['start-date']:startDate, ['end-date']:endDate} = options;
  if (startDate < supportedDateRange.startDate || endDate > supportedDateRange.endDate) {
    throw fail('DATE_OUT_OF_RANGE', 'The requested dates are outside the current platform range');
  }
  const dims = {is_online:allStatuses};
  const fieldData = await current.post('fields', {dims});
  const definitions = fieldData?.indicators;
  if (!definitions || typeof definitions !== 'object' || Array.isArray(definitions) ||
      fieldData.needFilterDeviceType === true || !Object.keys(definitions).length) {
    throw fail('BUSINESS_RESPONSE_INVALID', 'Missing all-device ROI field definitions in the live catalog');
  }
  const indicators = Object.entries(definitions)
    .sort(([,a],[,b]) => Number(a.columnIndex || 0) - Number(b.columnIndex || 0))
    .map(([key]) => key);
  const itemIds = productIds(options['item-ids']);
  const reportName = tempPrefix + randomUUID();
  let created;
  try {
    created = await current.post('create', {
      shopIds:[shop.id], dims, indicators, itemIds, startDate, endDate, reportName,
    });
  } catch (error) {
    error.recovery ??= {reportName,action:'Look up this exact generated name before retrying creation if the outcome is unknown.'};
    throw error;
  }
  const reportId = String(created?.id ?? '');
  if (!idPattern.test(reportId)) {
    throw fail('BUSINESS_RESPONSE_INVALID', 'The platform did not return the new report ID', {executed:'unknown',recovery:{reportName}});
  }
  return {
    ok:true, schemaVersion:1, ...current.publicTarget, page, reportId, reportName,
    shopName:shop.name, requestedPeriod:{startDate,endDate}, itemIds, productStatuses:allStatuses,
    indicatorCount:indicators.length,
  };
}

function arrayField(value) {
  if (Array.isArray(value)) return value.map(String);
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {}
  throw fail('BUSINESS_RESPONSE_INVALID', 'Unexpected ROI report definition');
}

async function reportDefinition(read, reportId) {
  const meta = await read('getReportById', {reportId});
  const startDate = meta?.startDate?.slice?.(0,10);
  const endDate = meta?.endDate?.slice?.(0,10);
  if (String(meta?.id) !== reportId || meta.dateType !== 'day' ||
      !['channelName','dataPlatform','dataType','dataDimension'].every(key => meta[key] === form[key]) ||
      !validDate(startDate) || !validDate(endDate) || startDate > endDate) {
    throw fail('REPORT_MISMATCH', 'The report is not a daily item ROI report');
  }
  return {reportName:meta.reportName,startDate,endDate,itemIds:arrayField(meta.itemIds),shopIds:arrayField(meta.shopIds)};
}

async function downloadReport({read}, reportId, deps) {
  await read('download', {reportId});
  const now = deps.now ?? Date.now;
  const deadline = now() + timeout;
  while (now() < deadline) {
    const status = await read('queryDownloadUrl', {reportId});
    const flag = String(status?.status ?? '');
    if (flag === '1' && typeof status.url === 'string') return fetchWorkbook(status.url, deps.fetch ?? fetch);
    if (flag && flag !== '2') throw fail('REPORT_GENERATION_FAILED', 'The platform did not generate the ROI report');
    await (deps.delay ?? delay)(1500);
  }
  throw fail('REPORT_GENERATION_TIMEOUT', 'The platform has not finished generating the ROI report');
}

async function fetchWorkbook(value, fetchImpl) {
  let url;
  try { url = new URL(value); } catch {}
  if (!url || url.origin !== 'https://' + signedHost || url.username || url.password ||
      url.hash || !url.pathname.startsWith('/reports/')) {
    throw fail('UNTRUSTED_REPORT_URL', 'The report file URL is outside the approved platform location');
  }
  let response;
  try {
    response = await fetchImpl(url, {redirect:'error',credentials:'omit',signal:AbortSignal.timeout(timeout)});
    if (!response.ok || !response.body) throw Error('download response rejected');
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxWorkbookBytes) throw fail('REPORT_FILE_TOO_LARGE', 'Split the requested period or product scope and try again');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, size);
  } catch (error) {
    if (error.code === 'REPORT_FILE_TOO_LARGE') throw error;
    throw fail('REPORT_DOWNLOAD_FAILED', 'The platform report file could not be retrieved');
  }
}

export async function parseItemRoiWorkbook(buffer, expected) {
  let sheet;
  try {
    const {default:ExcelJS} = await import('@excel.js/exceljs');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    [sheet] = workbook.worksheets;
  } catch {
    throw fail('REPORT_WORKBOOK_INVALID', 'Could not parse the platform workbook');
  }
  if (!sheet) throw fail('REPORT_WORKBOOK_INVALID', 'No worksheet in the platform workbook');
  if (sheet.rowCount - 1 >= 100000) {
    throw fail('REPORT_MAY_BE_TRUNCATED', 'The report reached the known 100,000-row threshold; split the date range or product scope');
  }
  const columns = Array.from({length:sheet.columnCount}, (_,i) => sheet.getCell(1,i+1).text.trim());
  const [dateColumn,shopColumn,itemColumn] = ['统计日期','店铺名称','商品ID'].map(header => columns.indexOf(header));
  if ([dateColumn,shopColumn,itemColumn].includes(-1) || columns.some(column => !column) ||
      new Set(columns).size !== columns.length) {
    throw fail('REPORT_WORKBOOK_INVALID', 'The ROI workbook is missing expected unique columns');
  }
  const rows = [];
  let placeholderRows = 0;
  const allowedIds = new Set(expected.itemIds);
  for (let index=2;index<=sheet.rowCount;index++) {
    const cells = columns.map((_,offset) => sheet.getCell(index,offset+1));
    const texts = cells.map(cell => cell.text.trim());
    if (texts.every(value => !value || value.toUpperCase() === 'NULL')) {
      if (texts.some(Boolean)) placeholderRows++;
      continue;
    }
    const date = texts[dateColumn].slice(0,10);
    const item = texts[itemColumn];
    if (!validDate(date) || date < expected.startDate || date > expected.endDate ||
        texts[shopColumn] !== expected.shopName || !idPattern.test(item) ||
        (allowedIds.size && !allowedIds.has(item))) {
      throw fail('REPORT_ROW_SCOPE_MISMATCH', 'The workbook contains a row outside the expected shop, dates or product scope');
    }
    const row = cells.map((cell,idx) => {
      if (typeof cell.value === 'number' && Number.isFinite(cell.value)) return cell.value;
      return !texts[idx] || texts[idx].toUpperCase() === 'NULL' ? null : texts[idx];
    });
    row[dateColumn] = date;
    row[itemColumn] = item;
    rows.push(row);
  }
  return {
    columns, rows, rowCount:rows.length, placeholderRows,
    dataStatus:rows.length ? 'data' : placeholderRows ? 'all-null-placeholder' : 'empty',
    returnedItemIds:[...new Set(rows.map(row => row[itemColumn]))],
  };
}

export async function readItemRoiReport(options, deps = {}) {
  validateItemRoiOptions('read', options);
  if (options.out && exists(options.out)) throw fail('OUTPUT_EXISTS', 'Choose a new output path for the JSON result');
  const current = await target(options, deps);
  const reportId = options['report-id'];
  const definition = await reportDefinition(current.read, reportId);
  const shop = singleSource(await listSources(current.read));
  if (definition.shopIds.length !== 1 || definition.shopIds[0] !== shop.id) {
    throw fail('REPORT_SHOP_MISMATCH', 'The report does not belong to the selected shop');
  }
  const {startDate,endDate,itemIds} = definition;
  const data = await (deps.parseWorkbook ?? parseItemRoiWorkbook)(await downloadReport(current, reportId, deps), {
    startDate,endDate,itemIds,shopName:shop.name,
  });
  const {rows, ...summary} = data;
  const result = {
    ok:true, schemaVersion:1, ...current.publicTarget, page, reportId, shopName:shop.name,
    requestedPeriod:{startDate,endDate}, requestedItemIds:itemIds, ...summary,
  };
  if (options.out) {
    writeNew(options.out,{...result,rows});
    return {...result,output:options.out};
  }
  return {...result,rows};
}

export async function cleanupItemRoiReport(options, deps = {}) {
  validateItemRoiOptions('cleanup', options);
  const current = await target(options, deps);
  current.requireProtocol();
  const reportId = options['report-id'];
  const definition = await reportDefinition(current.read, reportId);
  const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  if (!definition.reportName?.startsWith(tempPrefix) ||
      !uuidPattern.test(definition.reportName.slice(tempPrefix.length))) {
    throw fail('REPORT_NOT_OWNED', 'Only a temporary ROI report created by this Ecom instance can be cleaned up');
  }
  await current.post('delete',{reportId});
  return {ok:true,schemaVersion:1,...current.publicTarget,reportId,temporaryReportDeleted:true};
}

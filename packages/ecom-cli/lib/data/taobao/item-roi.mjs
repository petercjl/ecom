import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fail} from '../../common.mjs';
import {callMailbox, discover, readMailbox, requestInConnection, resolveContainer} from '../../browser/session.mjs';
import {businessResponse} from './sycm.mjs';
import {createReportWork,indexWorkbook,loadReportReceipt,openReportRows,outputPaths,publishReportJson,publishWorkbook,
  saveReportReceipt,saveWorkbook} from './item-report-files.mjs';

const origin = 'https://sycm.taobao.com';
const form = {channelName:'天猫淘宝', dataPlatform:'生意参谋', dataType:'商品', dataDimension:'经营投产比'};
const page = '生意参谋-自助分析-取数报表-商品-经营投产比';
const overallForm = {...form,dataDimension:'整体'};
const overallPage = '生意参谋-自助分析-取数报表-商品-整体';
const itemTables = Object.freeze({
  "sku": "SKU",
  "bundle": "连带",
  "traffic-source-new": "流量来源(新版)",
  "traffic-detail-new": "流量来源详情(新版)",
  "traffic-audience-new": "流量来源分人群(新版)",
  "traffic-source": "流量来源",
  "traffic-detail": "流量来源详情",
  "traffic-audience": "流量来源分人群",
  "refund-overall": "整体退款分布",
  "refund-completed": "已完结退款",
  "refund-time": "退款时间分布",
  "refund-status": "退款后状态分布",
  "refund-reason": "退款原因分布",
  "lost-competing-shops": "流失竞店分布",
  "refund-sku": "退款SKU分布"
});

export function listItemTables() {
  return {ok:true, datasets:Object.entries(itemTables).map(([dataset,name])=>({dataset,name,page:tablePage(name)}))};
}

function tablePage(name) {
  return '生意参谋-自助分析-取数报表-商品-' + name;
}

const overallTypes = ['day','week','month','customDaySum'];
const devices = {overall:'0',pc:'1',wireless:'2'};
const idPattern = /^[1-9]\d{0,19}$/;
const tempPrefix = 'ecom-roi-temp-';
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const allStatuses = ['Y','N'];
const signedHost = 'one-fetch-report.oss-cn-zhangjiakou.aliyuncs.com';
const timeout = 120000;
const possibleTruncationRows = 100_000;

function validDate(date) {
  return typeof date === 'string' && datePattern.test(date) &&
    new Date(date).toJSON()?.slice(0, 10) === date;
}

function dateTypeFor(options, overall) {
  return overall ? options['date-type'] ?? (options.dataset === 'bundle' ? 'week' : 'day') : 'day';
}

function fullPeriods(dateType, startDate, endDate) {
  if (dateType === 'week') {
    return new Date(startDate).getUTCDay() === 1 && new Date(endDate).getUTCDay() === 0;
  }
  if (dateType === 'month') {
    const end = new Date(endDate);
    end.setUTCDate(end.getUTCDate() + 1);
    return startDate.endsWith('-01') && end.getUTCDate() === 1;
  }
  return true;
}

export function validateItemRoiOptions(action, options, overall = false) {
  if (options.dataset !== undefined && !Object.hasOwn(itemTables,options.dataset)) {
    throw fail('INVALID_ARGUMENT','Choose a dataset from sycm item-report list');
  }
  if (action==='read' && options['from-receipt']) {
    if (!(options.out||options['xlsx-out']) || ['report-id','container','profile','instance','dataset'].some(key=>options[key]!==undefined)) {
      throw fail('INVALID_ARGUMENT','Use --from-receipt with --out or --xlsx-out, without live report selectors');
    }
    return;
  }
  if (options['filters-json'] !== undefined) filterInput(options);
  const dateType = dateTypeFor(options,overall);
  const device = options.device ?? 'overall';
  if (overall && (!overallTypes.includes(dateType) || !Object.hasOwn(devices,device) ||
      (!options.dataset && dateType === 'customDaySum' && device !== 'overall'))) {
    throw fail('INVALID_ARGUMENT', 'Specify a supported date type and terminal from the report catalog');
  }
  if (action === 'create') {
    const {['start-date']:startDate, ['end-date']:endDate} = options;
    if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) {
      throw fail('INVALID_ARGUMENT', 'Specify a valid inclusive --start-date and --end-date in YYYY-MM-DD');
    }
    if (!overall && Date.parse(endDate) - Date.parse(startDate) >= 90 * 86400000) {
      throw fail('INVALID_ARGUMENT', 'Select at most 90 calendar days per report');
    }
    if (!fullPeriods(dateType,startDate,endDate)) {
      throw fail('INVALID_ARGUMENT', 'A weekly or monthly report requires complete Monday–Sunday weeks or calendar months');
    }
    if (options['item-ids'] !== undefined) productIds(options['item-ids']);
  } else if (['read','cleanup'].includes(action) && !idPattern.test(options['report-id'] ?? '')) {
    throw fail('INVALID_ARGUMENT', 'Specify --report-id from the item report create result');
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

function filterInput(options) {
  try {
    const input = JSON.parse(options['filters-json'] ?? '{}');
    if (input && typeof input === 'object' && !Array.isArray(input) &&
        Object.values(input).every(values=>Array.isArray(values) && values.length &&
          values.every(value=>typeof value === 'string'))) return input;
  } catch {}
  throw fail('INVALID_ARGUMENT','Use --filters-json with catalog keys and nonempty arrays of value codes');
}

function tableFilters(filters, options) {
  if (!Array.isArray(filters)) throw fail('BUSINESS_RESPONSE_INVALID','Missing item report filter catalog');
  const defaultValues = {own_principle:['nearest'],rfd_interval_level:['全部']};
  const requested = filterInput(options);
  const available = filters.filter(filter=>filter?.filterType === 'enum').map(filter=>{
    const {columnName:key,columnNameZh:label,columnEnums} = filter;
    if (!columnEnums || typeof columnEnums !== 'object') {
      throw fail('BUSINESS_RESPONSE_INVALID','Invalid item report filter catalog');
    }
    const values = Object.entries(columnEnums).map(([value,label])=>({value,label}));
    const codes = values.map(({value})=>value);
    const defaults = key === 'case_scene' ? codes.filter(value=>value!=='ALL') :
      defaultValues[key]?.filter(value=>codes.includes(value));
    const selected = [...new Set(requested[key] ?? (defaults?.length ? defaults : codes))];
    if (!selected.length || selected.some(value=>!codes.includes(value))) {
      throw fail('FILTER_VALUE_UNAVAILABLE','Invalid value for filter '+key);
    }
    return {key,label,values,selected};
  });
  if (Object.keys(requested).some(key=>!available.some(filter=>filter.key===key))) {
    throw fail('FILTER_UNAVAILABLE','A requested filter is unavailable for this table');
  }
  return {filters:available,dims:Object.fromEntries(available.map(({key,selected})=>[key,selected]))};
}

async function target(options, deps, overall) {
  const dataset = options.dataset;
  const kind = dataset ? 'item-tables' : overall ? 'item-overall' : 'roi';
  const connection = (deps.discover ?? discover)(options);
  const listed = await (deps.list ?? readMailbox)(connection);
  const container = resolveContainer(listed.containers, options.container);
  const publicTarget = {instance:listed.instance,container};
  async function read(route, params) {
    const url = new URL('/lyone/fetchData/' + route + '.json', origin);
    url.search = new URLSearchParams(params).toString();
    const result = await (deps.request ?? requestInConnection)(connection, {container:container.id, url:url.href});
    if (dataset && route === 'getReportById' && String(result.data?.code) === '404') {
      throw fail('REPORT_NOT_FOUND','The platform cannot find the report');
    }
    const response = businessResponse(result.data);
    if (route === 'preview' && ![0,200,'0','200','SUCCESS'].includes(response.code)) return null;
    return response.data;
  }
  function requireProtocol() {
    if (connection.endpoint[dataset ? 'sycmItemTableReportProtocol' : overall ? 'sycmItemOverallReportProtocol' : 'sycmRoiReportProtocol'] !== 1) {
      throw fail('BROWSER_UPGRADE_REQUIRED', 'This Ecom build does not support native operations for the requested item report');
    }
  }
  async function post(action, params) {
    requireProtocol();
    const result = await (deps.mailbox ?? callMailbox)(connection, {method:'sycm.'+kind+'.report',containerId:container.id,action,params,...(dataset ? {dataset} : {})}, 60000);
    if (result.containerId !== container.id || result.businessOperation !== 'sycm.report.'+kind+'-' + action ||
        result.httpStatus !== 200 || !Object.hasOwn(result, 'data')) {
      throw fail('PROTOCOL_MISMATCH', 'Item report response does not match the selected container or operation', {executed:'unknown'});
    }
    return businessResponse(result.data).data;
  }
  return {publicTarget, read, post, requireProtocol, dataset,
    page:dataset ? tablePage(itemTables[dataset]) : overall ? overallPage : page};
}

export async function itemRoiCatalog(options, deps = {}, overall = false) {
  validateItemRoiOptions('catalog',options,overall);
  const current = await target(options,deps,overall);
  const dateType = dateTypeFor(options,overall);
  const {summary,dims} = await catalog(current,overall,dateType,options);
  if (!overall) return summary;
  const fields = await current.post('fields', {dims,dateType});
  const availableDevices = fields?.needFilterDeviceType === true ? Object.keys(devices) : ['overall'];
  return {...summary,availableDevices,fields:selectIndicators(fields,overall,options.device ?? 'overall').map(({code,name})=>({code,name}))};
}

async function listSources(read) {
  const shops = await read('getAllShopListWithNoAuth');
  if (!Array.isArray(shops)) throw fail('BUSINESS_RESPONSE_INVALID', 'Missing report source shops');
  const sourceShops = shops
    .filter(shop => shop?.haveAuth === true && typeof shop.shopName === 'string')
    .map(shop => ({shopName:shop.shopName, sourceShopId:normalizeSourceShopId(shop.id)}));
  if (!sourceShops.length) throw fail('PERMISSION_REQUIRED', 'No authorized report source shops in the selected container');
  return sourceShops;
}

async function catalog(current, overall, dateType, options) {
  const {publicTarget,read,dataset,page:reportPage} = current;
  const sourceShops = await listSources(read);
  const selectedForm = reportForm(overall,dataset);
  const dateTypes = await read('getDateTypeList', selectedForm);
  if (!Array.isArray(dateTypes) || !dateTypes.includes(dateType)) {
    throw fail('DATE_TYPE_UNAVAILABLE', 'The requested grain is not in the current report catalog');
  }
  const dates = await read('getValidDate', {...selectedForm,dateType});
  const filters = await read('getDimFilterList', selectedForm);
  const startDate = dates?.dateStart?.slice?.(0, 10);
  const endDate = dates?.dateEnd?.slice?.(0, 10);
  const status = Array.isArray(filters) && filters.find(filter => filter?.columnName === 'is_online');
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate ||
      (!dataset && (typeof status?.columnEnums?.Y !== 'string' || typeof status?.columnEnums?.N !== 'string'))) {
    throw fail('BUSINESS_RESPONSE_INVALID', 'Missing valid report dates or product status options');
  }
  const selected = dataset ? tableFilters(filters,options) : {
    dims:{is_online:allStatuses},
    productStatuses:allStatuses.map(value => ({value,label:status.columnEnums[value]})),
  };
  const {dims,...filterSummary} = selected;
  return {
    sourceShops,dims,
    summary:{
      ok:true, schemaVersion:1, ...publicTarget, page:reportPage, ...(dataset ? {dataset} : {}),
      sourceShops:sourceShops.map(shop => shop.shopName),
      sourceShopIdentities:sourceShops,
      dateType, supportedDateRange:{startDate,endDate}, ...filterSummary,
      ...(overall ? {dateTypes:overallTypes.filter(type=>dateTypes.includes(type))} : {}),
    },
  };
}

function normalizeSourceShopId(value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return null;
  const id = String(value);
  return idPattern.test(id) ? id : null;
}

function singleSource(shops) {
  if (shops.length !== 1) throw fail('REPORT_SHOP_AMBIGUOUS', 'The selected container has more than one authorized report shop');
  const shop = shops[0];
  if (shop.sourceShopId === null) throw fail('BUSINESS_RESPONSE_INVALID', 'Missing or invalid authorized report shop ID');
  return shop;
}

function selectIndicators(fieldData, overall, device) {
  const definitions = fieldData?.indicators;
  if (!definitions || typeof definitions !== 'object' || Array.isArray(definitions) ||
      (!overall && fieldData.needFilterDeviceType === true)) {
    throw fail('BUSINESS_RESPONSE_INVALID', 'Unexpected item report field catalog');
  }
  if (overall && device !== 'overall' && fieldData.needFilterDeviceType !== true) {
    throw fail('DEVICE_UNAVAILABLE', 'The selected report grain does not offer this terminal');
  }
  const selected = Object.entries(definitions)
    .filter(([,field]) => !overall || fieldData.needFilterDeviceType !== true ||
      [undefined,null,'none',devices[device]].includes(field.deviceType == null ? field.deviceType : String(field.deviceType)))
    .sort(([,a],[,b]) => Number(a.columnIndex || 0) - Number(b.columnIndex || 0))
    .map(([code,field]) => ({code,name:field.columnNameZh || code}));
  if (!selected.length) throw fail('BUSINESS_RESPONSE_INVALID', 'The item report has no fields for the selected terminal');
  return selected;
}

export async function createItemRoiReport(options, deps = {}, overall = false) {
  validateItemRoiOptions('create', options, overall);
  const current = await target(options, deps, overall);
  current.requireProtocol();
  const dateType = dateTypeFor(options,overall);
  const device = overall ? options.device ?? 'overall' : undefined;
  const {sourceShops,dims,summary:{supportedDateRange}} = await catalog(current,overall,dateType,options);
  const shop = singleSource(sourceShops);
  const {['start-date']:startDate, ['end-date']:endDate} = options;
  if (startDate < supportedDateRange.startDate || endDate > supportedDateRange.endDate) {
    throw fail('DATE_OUT_OF_RANGE', 'The requested dates are outside the current platform range');
  }
  const grain = overall ? {dateType} : {};
  const fieldData = await current.post('fields', {dims,...grain});
  const indicators = selectIndicators(fieldData,overall,device).map(({code})=>code);
  const itemIds = productIds(options['item-ids']);
  const reportName = reportPrefix(overall,current.dataset) + randomUUID();
  let created;
  try {
    created = await current.post('create', {
      shopIds:[shop.sourceShopId], dims, indicators, itemIds, startDate, endDate, reportName,...grain,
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
    ok:true, schemaVersion:1, ...current.publicTarget, page:current.page, reportId, reportName,
    ...shop, requestedPeriod:{startDate,endDate}, itemIds, ...(current.dataset ? {dataset:current.dataset,filters:dims} : {productStatuses:allStatuses}),
    indicatorCount:indicators.length, ...(overall ? {dateType,device} : {}),
  };
}

function arrayField(value, transform = String) {
  if (Array.isArray(value)) return value.map(transform);
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(transform);
  } catch {}
  throw fail('BUSINESS_RESPONSE_INVALID', 'Unexpected item report definition');
}

function reportForm(overall, dataset) {
  return dataset ? {...form,dataDimension:itemTables[dataset]} : overall ? overallForm : form;
}

function reportPrefix(overall, dataset) {
  return dataset ? 'ecom-item-table-temp-' : overall ? 'ecom-overall-temp-' : tempPrefix;
}

async function reportDefinition(current, reportId, overall, ownershipOnly = false) {
  const {read,dataset} = current;
  const meta = await read('getReportById', {reportId});
  if (ownershipOnly) {
    if (String(meta?.id) !== reportId || meta.dataDimension !== itemTables[dataset]) {
      throw fail('REPORT_MISMATCH', 'The saved report does not match the requested item report dimension');
    }
    return {reportName:meta.reportName};
  }
  const startDate = meta?.startDate?.slice?.(0,10);
  const endDate = meta?.endDate?.slice?.(0,10);
  if (String(meta?.id) !== reportId || !(overall ? overallTypes : ['day']).includes(meta.dateType) ||
      !['channelName','dataPlatform','dataType','dataDimension'].every(key => meta[key] === reportForm(overall,dataset)[key]) ||
      !validDate(startDate) || !validDate(endDate) || startDate > endDate) {
    throw fail('REPORT_MISMATCH', 'The saved report does not match the requested item report dimension');
  }
  return {reportName:meta.reportName,startDate,endDate,itemIds:arrayField(meta.itemIds),shopIds:arrayField(meta.shopIds,normalizeSourceShopId),
    ...(overall ? {dateType:meta.dateType,indicators:arrayField(meta.indicators)} : {}),
    ...(dataset ? {dims:definitionFilters(meta.dims,meta)} : {})};
}

function definitionFilters(value, meta) {
  if (value == null && meta.dimFilters != null) value = meta.dimFilters;
  try {
    const dims = typeof value === 'string' ? JSON.parse(value) : value;
    if (dims && typeof dims === 'object' && !Array.isArray(dims)) return dims;
  } catch {}
  throw fail('BUSINESS_RESPONSE_INVALID','Missing saved report filters');
}

async function downloadReport({read}, reportId, workbook, deps) {
  await read('download', {reportId});
  const now = deps.now ?? Date.now;
  const deadline = now() + timeout;
  while (now() < deadline) {
    const status = await read('queryDownloadUrl', {reportId});
    const flag = String(status?.status ?? '');
    if (flag === '1' && typeof status.url === 'string') return fetchWorkbook(status.url, workbook, deps.fetch ?? fetch);
    if (flag && flag !== '2') throw fail('REPORT_GENERATION_FAILED', 'The platform did not generate the item report');
    await (deps.delay ?? delay)(1500);
  }
  throw fail('REPORT_GENERATION_TIMEOUT', 'The platform has not finished generating the item report');
}

async function fetchWorkbook(value, workbook, fetchImpl) {
  let url;
  try { url = new URL(value); } catch {}
  if (!url || url.origin !== 'https://' + signedHost || url.username || url.password ||
      url.hash || !url.pathname.startsWith('/reports/')) {
    throw fail('UNTRUSTED_REPORT_URL', 'The report file URL is outside the approved platform location');
  }
  try {
    const response = await fetchImpl(url, {redirect:'error',credentials:'omit',signal:AbortSignal.timeout(timeout)});
    if (!response.ok || !response.body) throw Error('download response rejected');
    return await saveWorkbook(response.body,workbook);
  } catch (error) {
    if (error.code==='ENOSPC' || error.code==='EDQUOT') {
      throw fail('REPORT_STORAGE_FULL','Free local disk space before downloading the workbook');
    }
    throw fail('REPORT_DOWNLOAD_FAILED', 'The platform report file could not be retrieved');
  }
}

function cellPeriod(text, dateType) {
  if (dateType === 'day') {
    const date = text.slice(0,10);
    return validDate(date) ? [date,date] : [];
  }
  const match = /^(\d{4}-?\d{2}-?\d{2})\s*[~～至]\s*(\d{4}-?\d{2}-?\d{2})$/.exec(text);
  if (!match) return [];
  const dates = match.slice(1).map(date=>date.length===8 ?
    date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6) : date);
  return dates.every(validDate) ? dates : [];
}

export async function parseItemRoiWorkbook(source, expected, onRow) {
  const {default:ExcelJS} = await import('@excel.js/exceljs');
  let worksheet;
  const archive = await indexWorkbook(source);
  try {
    const {entries,part} = archive;
    // Read metadata by name before rows. A ZIP archive can place worksheet XML
    // before its shared strings, styles or workbook manifest.
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(undefined,{styles:'cache'});
    await reader._parseRels(await part('xl/_rels/workbook.xml.rels'));
    await reader._parseWorkbook(await part('xl/workbook.xml'));
    if (entries.has('xl/sharedStrings.xml')) {
      for await (const _ of reader._parseSharedStrings(await part('xl/sharedStrings.xml'))) { /* cached by ExcelJS */ }
    }
    if (entries.has('xl/styles.xml')) await reader._parseStyles(await part('xl/styles.xml'));
    const id = reader.model?.sheets?.[0]?.rId;
    const target = reader.workbookRels?.find(rel=>rel.Id===id)?.Target;
    const name = typeof target==='string'
      ?target.startsWith('/')?target.slice(1):path.posix.join('xl',target):'';
    const sheetNumber = /^xl\/worksheets\/sheet([0-9]+)\.xml$/.exec(name)?.[1];
    if (!sheetNumber || !entries.has(name)) throw fail('REPORT_WORKBOOK_INVALID','No worksheet in the platform workbook');
    worksheet = await part(name);
    const [{value:sheet}] = reader._parseWorksheet(worksheet,sheetNumber);
    return await parseReportRows(sheet,expected,onRow);
  } catch (error) {
    if (error.code?.startsWith('REPORT_')) throw error;
    throw fail('REPORT_WORKBOOK_INVALID','Could not parse the platform workbook');
  } finally {
    worksheet?.destroy();
    archive.close();
  }
}

async function parseReportRows(sheet, expected, onRow) {
  let columns, dateColumn, shopColumn, itemColumn;
  const rows = [];
  const returnedItemIds = new Set();
  let rowCount = 0;
  let placeholderRows = 0;
  let lastRow = 0;
  const allowedIds = new Set(expected.itemIds);
  const dateType = expected.dateType ?? 'day';
  for await (const source of sheet) {
    lastRow = source.number;
    if (!columns) {
      columns = Array.from({length:source.cellCount},(_,i)=>source.getCell(i+1).text.trim());
      [dateColumn,shopColumn,itemColumn] = ['统计日期','店铺名称','商品ID'].map(header=>columns.indexOf(header));
      const missingFields = (expected.fieldNames??[]).filter(name=>!columns.includes(name));
      if (source.number!==1 || [dateColumn,shopColumn,itemColumn].includes(-1) ||
          columns.some(column=>!column) || new Set(columns).size!==columns.length || missingFields.length) {
        throw fail('REPORT_WORKBOOK_INVALID','The item report workbook is missing expected unique columns',
          {diagnostics:{columns,missingFields}});
      }
      continue;
    }
    if (source.cellCount>columns.length) {
      throw fail('REPORT_WORKBOOK_INVALID','A report row has data outside the declared columns');
    }
    const cells = columns.map((_,offset)=>source.getCell(offset+1));
    const texts = cells.map(cell=>cell.text.trim());
    if (texts.every(value=>!value || value.toUpperCase()==='NULL')) {
      if (texts.some(Boolean)) placeholderRows++;
      continue;
    }
    const [start,end] = cellPeriod(texts[dateColumn],dateType);
    const item = texts[itemColumn];
    if (!start || start < expected.startDate || end > expected.endDate || start > end ||
        !fullPeriods(dateType,start,end) ||
        (dateType === 'week' && Date.parse(end)-Date.parse(start)!==6*86400000) ||
        (dateType === 'month' && start.slice(0,7)!==end.slice(0,7)) ||
        (dateType === 'customDaySum' && (start!==expected.startDate || end!==expected.endDate)) ||
        texts[shopColumn] !== expected.shopName || !idPattern.test(item) ||
        (allowedIds.size && !allowedIds.has(item))) {
      throw fail('REPORT_ROW_SCOPE_MISMATCH', 'The workbook contains a row outside the expected shop, dates or product scope');
    }
    const row = cells.map((cell,idx) => {
      if (typeof cell.value === 'number' && Number.isFinite(cell.value)) return cell.value;
      return !texts[idx] || texts[idx].toUpperCase() === 'NULL' ? null : texts[idx];
    });
    row[dateColumn] = dateType === 'day' ? start : texts[dateColumn];
    row[itemColumn] = item;
    if (onRow) await onRow(row);
    else rows.push(row);
    rowCount++;
    returnedItemIds.add(item);
  }
  if (!columns) throw fail('REPORT_WORKBOOK_INVALID','The report worksheet has no header');
  return {
    columns, rows, rowCount, placeholderRows,
    dataStatus:rowCount ? 'data' : placeholderRows ? 'all-null-placeholder' : 'empty',
    returnedItemIds:[...returnedItemIds],
    ...(lastRow-1>=possibleTruncationRows?{partial:true,completeness:'unverified'}:{}),
  };
}

function workbookFields(dataset, names) {
  if (dataset !== 'traffic-source' && dataset !== 'traffic-audience') return names;
  // Legacy workbooks expand the traffic-source dimension to its three levels.
  return [...new Set(names.flatMap(name=>name === '流量来源' || (dataset === 'traffic-source' && name === '来源类型') ?
    ['一级流量来源','二级流量来源','三级流量来源'] : [name]))];
}

async function overallReportFields(current, definition) {
  const fields = await current.post('fields',{dims:definition.dims ?? {is_online:allStatuses},dateType:definition.dateType});
  const definedCodes = new Set(definition.indicators);
  for (const device of fields?.needFilterDeviceType === true ? Object.keys(devices) : ['overall']) {
    const selected = selectIndicators(fields,true,device);
    if (selected.length === definedCodes.size && selected.every(({code})=>definedCodes.has(code))) {
      return {device,fieldNames:workbookFields(current.dataset,selected.map(({name})=>name))};
    }
  }
  throw fail('REPORT_FIELD_MISMATCH','The report does not match a complete terminal field set in the current catalog');
}

async function previewConfirmsEmpty(read, reportId, sourceShopId, columns) {
  let preview;
  try {
    // The saved report ID binds the preview to the already validated report definition.
    preview = await read('preview', {reportId});
  } catch (error) {
    if (['BUSINESS_REQUEST_FAILED','BUSINESS_RESPONSE_INVALID','OPERATION_TIMEOUT'].includes(error.code)) return false;
    throw error;
  }
  if (preview?.totalSize !== 0 || preview.pageNo !== 1 ||
      !Array.isArray(preview.rows) || preview.rows.length !== 0 ||
      !Array.isArray(preview.columns) || preview.columns.length !== columns.length ||
      !columns.every((column,index) => preview.columns[index] === column)) return false;
  // The platform can omit shop IDs in a zero-row preview. Validate them when supplied.
  return preview.shopIds == null ||
    (Array.isArray(preview.shopIds) && preview.shopIds.length === 1 &&
      normalizeSourceShopId(preview.shopIds[0]) === sourceShopId);
}

async function deliverItemReport({work,artifact,result,scope}, paths, deps, confirmEmpty) {
  const {xlsxPath,jsonPath} = paths;
  let xlsxOutput;
  try {
    if (xlsxPath) {
      (await indexWorkbook(work.workbook)).close();
      await publishWorkbook(work.workbook,xlsxPath);
      xlsxOutput = {path:xlsxPath,...artifact};
    }
    if (xlsxPath && !jsonPath) return {...result,xlsxOutput};
    const rowWork = jsonPath?createReportWork():null;
    try {
      const sink = rowWork?await openReportRows(rowWork.directory):null;
      let parsed;
      try {
        parsed = await (deps.parseWorkbook??parseItemRoiWorkbook)(work.workbook,scope,sink?.write);
      } finally {
        await sink?.close();
      }
      const {rows,...summary} = parsed;
      if (summary.dataStatus==='all-null-placeholder' && await confirmEmpty?.(summary.columns)) {
        summary.dataStatus = 'empty';
        summary.placeholderRows = 0;
      }
      const output = {...result,...summary};
      if (jsonPath) await publishReportJson(jsonPath,output,sink.file);
      return {...output,...(jsonPath?{output:paths.requestedJsonPath}:{rows}),...(xlsxOutput?{xlsxOutput}:{}),
        ...(summary.partial?{recovery:{receipt:work.receipt,workbook:work.workbook}}:{})};
    } finally {
      if (rowWork) await fs.promises.rm(rowWork.directory,{recursive:true,force:true});
    }
  } catch (error) {
    const failure = error.code && !error.syscall
      ?error:fail('REPORT_OUTPUT_FAILED','Could not save the report output');
    failure.recovery = {receipt:work.receipt,workbook:work.workbook,...(xlsxOutput?{xlsxOutput}:{})};
    throw failure;
  }
}

export async function readItemRoiReport(options, deps = {}, overall = false) {
  validateItemRoiOptions('read', options, overall);
  const paths = outputPaths(options);
  const kind = options.dataset?'table':overall?'overall':'roi';
  if (options['from-receipt']) {
    const saved = await loadReportReceipt(options['from-receipt']);
    const expectedKind = options.reportCommand==='item-report'?'table':kind;
    if (saved.kind!==expectedKind || (saved.rawOnly && paths.jsonPath)) {
      throw fail('REPORT_RECEIPT_INVALID','The report receipt is incompatible with this command or output format');
    }
    return deliverItemReport(saved,paths,deps);
  }
  const current = await target(options, deps, overall);
  const reportId = options['report-id'];
  const definition = await reportDefinition(current, reportId, overall);
  const shop = singleSource(await listSources(current.read));
  if (definition.shopIds.length !== 1 || definition.shopIds[0] !== shop.sourceShopId) {
    throw fail('REPORT_SHOP_MISMATCH', 'The report does not belong to the selected shop');
  }
  const {startDate,endDate,itemIds} = definition;
  const rawOnly = paths.xlsxPath && !paths.jsonPath;
  const fieldScope = overall && !rawOnly ? await overallReportFields(current,definition) : null;
  const scope = {startDate,endDate,itemIds,shopName:shop.shopName,
    ...(fieldScope?{fieldNames:fieldScope.fieldNames,dateType:definition.dateType}:{})};
  const result = {
    ok:true, schemaVersion:1, ...current.publicTarget, page:current.page, reportId,
    requestedPeriod:{startDate,endDate}, requestedItemIds:itemIds, ...shop,
    ...(current.dataset ? {dataset:current.dataset,filters:definition.dims} : {}),
    ...(overall?{dateType:definition.dateType}:{}),
    ...(fieldScope?{device:fieldScope.device}:{}),
  };
  const work = createReportWork();
  let keep = false;
  try {
    const artifact = await downloadReport(current,reportId,work.workbook,deps);
    keep = true;
    try {
      saveReportReceipt(work,{artifact,result,scope,kind,rawOnly:!!rawOnly});
    } catch {
      throw fail('REPORT_OUTPUT_FAILED','Could not save the report receipt; the original Excel was retained',
        {recovery:{workbook:work.workbook}});
    }
    const confirmEmpty = current.dataset
      ?columns=>previewConfirmsEmpty(current.read,reportId,shop.sourceShopId,columns):undefined;
    const output = await deliverItemReport({work,artifact,result,scope},paths,deps,confirmEmpty);
    keep = !!output.partial;
    return output;
  } finally {
    if (!keep) await fs.promises.rm(work.directory,{recursive:true,force:true});
  }
}

export async function cleanupItemRoiReport(options, deps = {}, overall = false) {
  validateItemRoiOptions('cleanup', options, overall);
  const current = await target(options, deps, overall);
  current.requireProtocol();
  const reportId = options['report-id'];
  const definition = await reportDefinition(current, reportId, overall, Boolean(current.dataset));
  const prefix = reportPrefix(overall,current.dataset);
  const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  if (!definition.reportName?.startsWith(prefix) ||
      !uuidPattern.test(definition.reportName.slice(prefix.length))) {
    throw fail('REPORT_NOT_OWNED', 'Only a temporary item report created by this Ecom instance can be cleaned up');
  }
  await current.post('delete',{reportId});
  if (current.dataset) {
    try {
      await current.read('getReportById',{reportId});
    } catch (error) {
      if (error.code === 'REPORT_NOT_FOUND') {
        return {ok:true,schemaVersion:1,...current.publicTarget,reportId,temporaryReportDeleted:true};
      }
      throw error;
    }
    throw fail('REPORT_CLEANUP_UNVERIFIED','Platform still returns the temporary report after deletion');
  }
  return {ok:true,schemaVersion:1,...current.publicTarget,reportId,temporaryReportDeleted:true};
}

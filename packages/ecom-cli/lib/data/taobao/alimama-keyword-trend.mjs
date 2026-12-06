import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';
import {discover, instanceOf, readMailbox, resolveContainer} from '../../browser/session.mjs';
import {assertPublicParams, runRead} from './sycm.mjs';

const timeZone = 'Asia/Shanghai';
const localDate = new Intl.DateTimeFormat('sv-SE', {timeZone});
const day = 86400000;
const dateText = date => new Date(date).toISOString().slice(0, 10);
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && dateText(Date.parse(value)) === value;
const shortPeriods = {yesterday:1,'7d':7,'14d':14,'30d':30};
const longPeriods = {'1y':12,'13m':13};
const metricLabels = {
  impressionIndex:'展现指数', clickIndex:'点击指数', ctr:'点击率',
  cvr:'点击转化率', competitionIndex:'竞争指数', avgPrice:'市场均价',
};

function priorMonth(today, months) {
  const date = new Date(today);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() - months;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return dateText(Date.UTC(year, month, Math.min(date.getUTCDate(), daysInMonth)));
}

export function alimamaKeywordTrendOptions(options, now = new Date()) {
  const keyword = options.keyword?.trim();
  const {'start-date': start, 'end-date': end, period} = options;
  if (!options.container?.trim() || !keyword || Buffer.byteLength(keyword) > 180 || /[\u0000-\u001f]/.test(keyword)) {
    throw fail('INVALID_ARGUMENT', 'Specify --container and one --keyword up to 180 UTF-8 bytes');
  }
  assertPublicParams({keyword});
  const custom = start !== undefined || end !== undefined;
  if (custom && (period !== undefined || !isDate(start) || !isDate(end) || start > end)) {
    throw fail('INVALID_ARGUMENT', 'Use --period or both --start-date and --end-date in ascending YYYY-MM-DD order');
  }
  const today = Date.parse(localDate.format(now));
  const earliest = priorMonth(today, 13);
  const latest = dateText(today - day);
  const selected = period ?? '30d';
  if (!custom && !Object.hasOwn(shortPeriods, selected) && !Object.hasOwn(longPeriods, selected)) {
    throw fail('INVALID_ARGUMENT', '--period must be yesterday, 7d, 14d, 30d, 1y or 13m');
  }
  if (custom && (start < earliest || end > latest)) {
    throw fail('INVALID_ARGUMENT', `Choose dates from ${earliest} through ${latest} in Asia/Shanghai`);
  }
  const startDate = custom ? start : shortPeriods[selected] ? dateText(today - shortPeriods[selected] * day) : priorMonth(today, longPeriods[selected]);
  return {keyword, period:{kind:custom ? 'custom' : selected,startDate,endDate:custom ? end : latest,timeZone}};
}

function viewComponents(result) {
  const response = result.resolvedResponse ?? result.data;
  if (response?.info?.ok !== true || !response.data?.data?.compList ||
      typeof response.data.data.compList !== 'object' || Array.isArray(response.data.data.compList)) {
    throw fail('BUSINESS_RESPONSE_INVALID', 'Alimama did not return a successful keyword module',{executed:true,operationId:result.operationId});
  }
  return Object.values(response.data.data.compList);
}

function categoriesFor(result, keyword) {
  const matches = viewComponents(result).flatMap(component => Array.isArray(component?.compExt?.list) ? component.compExt.list : [])
    .filter(row => row?.word === keyword && Array.isArray(row.cateList));
  if (matches.length !== 1) {
    throw fail('BUSINESS_RESPONSE_INVALID', 'Alimama did not return a category list for the exact keyword',{executed:true,operationId:result.operationId});
  }
  const categories = matches[0].cateList;
  if (categories.some(category => !/^(?:[1-9]\d*|-999)$/.test(String(category?.cateId)) ||
      !Number.isSafeInteger(Number(category.cateId)) || !category?.cateName ||
      typeof category.cateName !== 'string') ||
      new Set(categories.map(category => String(category.cateId))).size !== categories.length) {
    throw fail('BUSINESS_RESPONSE_INVALID', 'Alimama returned invalid or duplicate industry categories',{executed:true,operationId:result.operationId});
  }
  return categories;
}

function extractTrend(result, keyword, period) {
  const series = viewComponents(result).flatMap(component => Array.isArray(component?.compExt?.chartGroup) ? component.compExt.chartGroup : []);
  const selected = series.filter(group => group && Object.hasOwn(metricLabels, group.key));
  const labels = new Set(selected.map(group => group.key));
  const expectedDates = [];
  for (let date = Date.parse(period.startDate); date <= Date.parse(period.endDate); date += day) {
    expectedDates.push(dateText(date));
  }
  if (!selected.length || selected.every(group => Array.isArray(group.data) && group.data.length === 0)) {
    if (selected.length === Object.keys(metricLabels).length && labels.size === selected.length) {
      return {status:'empty',rows:[]};
    }
    return {status:'partial',rows:[],reason:'Expected chart group is missing'};
  }
  const byDate = new Map();
  let valid = selected.length === Object.keys(metricLabels).length && labels.size === selected.length;
  for (const group of selected) {
    const field = keyword + group.key;
    const present = new Set();
    if (!Array.isArray(group.data)) { valid = false; continue; }
    for (const point of group.data) {
      if (!isDate(point?.theDate) || point.theDate < period.startDate || point.theDate > period.endDate ||
          present.has(point.theDate) || !Object.hasOwn(point, field)) {
        valid = false;
        continue;
      }
      present.add(point.theDate);
      if (!byDate.has(point.theDate)) byDate.set(point.theDate,{theDate:point.theDate});
      byDate.get(point.theDate)[field] = point[field];
    }
    if (present.size !== expectedDates.length) valid = false;
  }
  const rows = expectedDates.filter(date => byDate.has(date)).map(date => byDate.get(date));
  return {status:valid ? 'complete' : 'partial',rows,...(!valid ? {reason:'One or more expected metric/date values were absent or invalid'} : {})};
}

export async function readAlimamaKeywordTrend(options, deps = {}) {
  const {keyword,period} = alimamaKeywordTrendOptions(options, deps.now?.());
  const connection = (deps.discover ?? discover)(options);
  const listed = await (deps.list ?? readMailbox)(connection);
  const container = resolveContainer(listed.containers,options.container);
  const read = (operation, params) => (deps.runRead ?? runRead)({container:container.id,operation,
    'params-json':JSON.stringify(params)}, {...deps,discover:() => connection});
  const categoryLookup = await read('alimama.keyword-categories',{originalWordList:[keyword]});
  const categories = categoriesFor(categoryLookup,keyword);
  const results = [];
  let stopped;
  for (const category of categories) {
    if (stopped) {
      results.push({category,status:'skipped',reason:stopped});
      continue;
    }
    await (deps.pause ?? pause)(1200);
    try {
      const receipt = await read('alimama.keyword-market-trend',{
        wordCategoryList:[{word:keyword,cateId:Number(category.cateId) === -999 ? '-999' : category.cateId}],
        startTime:period.startDate,endTime:period.endDate,wordList:keyword,strategyBidwordNameEqual:keyword,
      });
      results.push({category,...extractTrend(receipt,keyword,period),receipt});
    } catch (error) {
      if (!error.code) throw error;
      stopped = error.code;
      results.push({category,status:'unavailable',error:{code:error.code,message:error.message,
        operationId:error.operationId,httpStatus:error.httpStatus,executed:error.executed,diagnostics:error.diagnostics}});
    }
  }
  return {ok:true,status:results.some(result => !['complete','empty'].includes(result.status)) ? 'partial' : results.length ? 'complete' : 'empty',
    schemaVersion:1,page:'万相台AI无界 → 洞察 → 流量解析 → 市场数据趋势',
    instance:instanceOf(connection),container,keyword,period,metrics:metricLabels,categoryLookup,results};
}

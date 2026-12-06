import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';
import {discover, instanceOf, readMailbox, resolveContainer} from '../../browser/session.mjs';
import {runRead} from './sycm.mjs';
import {audienceOptions, dmpFailure, dmpPage, dmpTerminalError, isDmpItemId} from './dmp-reads.mjs';

const timeZone = 'Asia/Shanghai';
const calendarDay = new Intl.DateTimeFormat('sv-SE', {timeZone});
const maxDays = 90;
const dayMs = 86400000;
const dateText = value => new Date(value).toISOString().slice(0, 10);
const anchorsOp = 'dmp.growth-owned-items';
const marketplaceChecks = [
  ['indicators', 'dmp.growth-indicators'],
  ['promotion', 'dmp.growth-scenes'],
  ['keywords', 'dmp.growth-keywords'],
  ['customerComparison', 'dmp.growth-crowd'],
  ['successItem', 'dmp.growth-success-items'],
  ['growthPath', 'dmp.growth-trend'],
];

function dateRange(startDate, endDate, latest, label) {
  const dates = [startDate, endDate];
  if (!dates.every(date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date)) && dateText(Date.parse(date)) === date)) {
    throw fail('INVALID_ARGUMENT', 'Provide both ' + label + ' dates as valid YYYY-MM-DD values');
  }
  const days = (Date.parse(endDate) - Date.parse(startDate)) / dayMs + 1;
  if (days < 1 || days > maxDays || endDate > latest)
    throw fail('INVALID_ARGUMENT', label + ' dates must be ascending, within 90 calendar days of each other, and end on or before yesterday in Asia/Shanghai');
  return {startDate, endDate, days, timeZone};
}

export function dmpCompetitorOptions(options, now = new Date()) {
  const itemId = options['item-id'];
  const anchorId = options['anchor-id'];
  if (!options.container?.trim() || !isDmpItemId(itemId))
    throw fail('INVALID_ARGUMENT', 'Specify --container and --item-id with a numeric competitor product ID');
  if (anchorId !== undefined && (!isDmpItemId(anchorId) || anchorId === itemId))
    throw fail('INVALID_ARGUMENT', 'Specify a different, numeric owned product ID for --anchor-id');
  const end = Date.parse(calendarDay.format(now)) - dayMs;
  const latest = dateText(end);
  const hasRange = options['start-date'] !== undefined || options['end-date'] !== undefined;
  const days = options.days === undefined ? 30 : Number(options.days);
  if ((hasRange && options.days !== undefined) ||
      (options.days !== undefined && !/^[1-9]\d*$/.test(options.days)) ||
      !Number.isInteger(days) || days < 1 || days > maxDays)
    throw fail('INVALID_ARGUMENT', 'Specify either --days from 1 to 90 or an explicit --start-date and --end-date');
  const growth = hasRange
    ? dateRange(options['start-date'], options['end-date'], latest, 'Growth')
    : dateRange(dateText(end - (days - 1) * dayMs), latest, latest, 'Growth');
  const comparison = options['comparison-start-date'] !== undefined || options['comparison-end-date'] !== undefined
    ? dateRange(options['comparison-start-date'], options['comparison-end-date'], latest, 'Comparison')
    : {...growth};
  const audience = audienceOptions({
    itemId, days: options['audience-days'] === undefined ? undefined : Number(options['audience-days']),
    audienceType: options['audience-type'],
  });
  if (options['audience-days'] !== undefined && !/^[1-9]\d*$/.test(options['audience-days']))
    throw fail('INVALID_ARGUMENT', 'Specify --audience-days as 7, 15, 30 or 90');
  return {itemId, anchorId, growth, comparison, audience, latest};
}

const rangeParams = ({startDate,endDate}) => ({startDate,endDate});
const rowItemId = row => String(row?.itemId ?? row?.id ?? row?.auctionId ?? '');
const idsFrom = (result, itemId) => {
  const list = result?.response?.data?.list;
  if (!Array.isArray(list)) return [];
  return list.map(rowItemId).filter(id => isDmpItemId(id) && id !== itemId &&
    Number.isSafeInteger(Number(id)));
};

export async function readDmpCompetitor(options, deps = {}) {
  const {itemId, anchorId, growth, comparison, audience, latest} = dmpCompetitorOptions(options, deps.now?.());
  const connection = (deps.discover ?? discover)(options);
  const {containers} = await (deps.list ?? readMailbox)(connection);
  const container = resolveContainer(containers, options.container);
  const modules = {};
  let started = false, stopped;
  const read = async (name, operation, params) => {
    if (stopped) return {status:'skipped', operation, reason:stopped};
    if (started) await (deps.pause ?? pause)(4000);
    started = true;
    try {
      const result = await (deps.read ?? runRead)({
        operation, container:container.id, 'params-json':JSON.stringify(params),
      }, {discover:()=>connection, pause:deps.pause});
      if (result.stopped) stopped=result.stopped;
      if (operation==='dmp.competitor-audience') {
        const {businessStatus,window,dimensions,fetchedAt}=result;
        const hasResults=Object.values(dimensions).some(value=>['returned','empty'].includes(value.status));
        const status=businessStatus==='success'?'returned':hasResults?'partial':'unavailable';
        return {status,operation,params,window,dimensions,fetchedAt};
      }
      const {data,httpStatus,operationId,fetchedAt}=result;
      const body=data?.data;
      const empty=body==null || (Array.isArray(body)&&!body.length) ||
        (name==='keywords'&&Array.isArray(body?.item)&&!body.item.length&&Array.isArray(body?.succItem)&&!body.succItem.length);
      return {status:empty?'empty':'returned',operation,params,httpStatus,operationId,fetchedAt,response:data};
    }catch(error) {
      if (dmpTerminalError(error)) stopped=error.code;
      return {status:'unavailable',operation,params,error:dmpFailure(error)};
    }
  };
  modules.audience=await read('audience','dmp.competitor-audience',{
    itemId,days:audience.days,audienceType:audience.audienceType,
  });

  let ownedItemId=anchorId;
  if (!ownedItemId) {
    modules.ownedItems=await read('ownedItems',anchorsOp,{page:'1',pageSize:'20'});
    [ownedItemId]=idsFrom(modules.ownedItems,itemId);
  }
  const ownedItemNumber=Number(ownedItemId);
  const validAnchor=Boolean(ownedItemId)&&Number.isSafeInteger(ownedItemNumber);
  const compare=rangeParams(comparison);
  for (const [name,operation] of marketplaceChecks) {
    if (!validAnchor) {
      modules[name]={status:'skipped',operation,reason:stopped??'DMP_OWNED_CONTEXT_UNAVAILABLE'};
      continue;
    }
    const common={itemId:ownedItemId,succItemIds:itemId,...compare};
    const body={itemId:ownedItemNumber,succItemIds:[itemId],...compare,
      succStartDate:comparison.startDate,succEndDate:comparison.endDate};
    const params=name==='growthPath' ? {itemId:ownedItemId,successItemId:itemId,...rangeParams(growth)}
      : name==='successItem' ? {itemId:ownedItemId,keyword:itemId,page:'1',pageSize:'10',thedate:latest.replaceAll('-','')}
      : ['indicators','customerComparison'].includes(name) ? body : common;
    modules[name]=await read(name,operation,params);
  }
  const values=Object.values(modules);
  const resultCount=values.filter(module=>['returned','empty','partial'].includes(module.status)).length;
  const complete=values.every(module=>['returned','empty'].includes(module.status));
  return {
    ok:resultCount>0,schemaVersion:1,report:'dmp-competitor',status:complete?'complete':resultCount?'partial':'unavailable',
    instance:instanceOf(connection),container,page:dmpPage,competitorItemId:itemId,
    ownedItemContext:{itemId:ownedItemId??null,selection:anchorId?'explicit':'first-owned-result'},
    periods:{growth,comparison,audience:{kind:'rolling',days:audience.days,audienceType:audience.audienceType,dateCoverage:'not-echoed'}},
    modules,...(stopped?{stopped}:{}),fetchedAt:new Date().toISOString(),
  };
}

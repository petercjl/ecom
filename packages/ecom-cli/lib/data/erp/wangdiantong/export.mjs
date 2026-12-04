import {setTimeout as pause} from 'node:timers/promises';
import {discover, inspectInConnection} from '../../../browser/session.mjs';
import {fail} from '../../../common.mjs';
import {readDataRoute} from '../../managed-routes.mjs';
import {validateOrderPeriod, wangdiantongOrders} from './orders.mjs';

const dayMs = 86_400_000;
const pageSizes = [75, 50, 25];
const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
const trim = value => typeof value === 'string' ? value.trim() : '';

export function wangdiantongExportOptions(options) {
  const startDate = options['start-date'];
  const endDate = options['end-date'];
  const shopName = trim(options['shop-name']).replace(/\s+/g, ' ');
  const shopId = trim(options['shop-id']);
  if (!trim(options.container) || (!shopName && !shopId) ||
      (Object.hasOwn(options, 'shop-name') && !shopName) ||
      (Object.hasOwn(options, 'shop-id') && !/^\d+$/.test(shopId)) ||
      !dateOnly.test(startDate ?? '') || !dateOnly.test(endDate ?? '')) {
    throw fail('INVALID_ARGUMENT',
      'Specify --container, --shop-name or --shop-id, and --start-date and --end-date as YYYY-MM-DD');
  }
  validateOrderPeriod({
    payTimeBegin:startDate+' 00:00:00',
    payTimeEnd:endDate+' 23:59:59',
  });
  return {startDate,endDate,shopName,shopId};
}

function matchesShop(order, {shopName,shopId}) {
  if (shopId && String(order.shopId ?? '') !== shopId) return false;
  if (!shopName) return true;
  const label = trim(order.shopName).replace(/\s+/g, ' ');
  const platform = trim(order.platformName);
  return label === shopName || Boolean(platform && label === platform+' '+shopName);
}

function tables(matched) {
  const orders = [];
  const orderItems = [];
  for (const {items,...order} of matched) {
    orders.push(order);
    for (const [index,item] of items.entries()) {
      orderItems.push({
        orderTradeId:order.tradeId,
        orderTradeNo:order.tradeNo,
        itemIndex:index+1,
        ...item,
      });
    }
  }
  return {orders,orderItems};
}

export async function exportWangdiantongOrders(options, deps = {}) {
  const query = wangdiantongExportOptions(options);
  const connection = (deps.discover ?? discover)(options);
  const {instance,container} = await (deps.inspect ?? inspectInConnection)(connection, options.container);
  if (container.platform !== 'wangdiantong') {
    throw fail('CONTAINER_PLATFORM_MISMATCH', 'Select a Wangdiantong ERP container');
  }
  const read = deps.read ?? readDataRoute;
  const wait = deps.wait ?? pause;
  const seen = new Set(), matched = [], shops = new Map();
  let requested = false;
  let scannedOrderCount = 0;
  const days = [];
  async function readDay(day, sizeIndex = 0) {
    const pageSize = pageSizes[sizeIndex];
    const orders = [];
    let totalCount, totalPage;
    for (let currentPage=1; totalPage===undefined || currentPage<=totalPage; currentPage++) {
      if (requested) await wait(1500);
      requested = true;
      let response;
      try {
        response = await read({
          operation:wangdiantongOrders, container:container.id,
          'params-json':JSON.stringify({
            payTimeBegin:day+' 00:00:00',payTimeEnd:day+' 23:59:59',currentPage,pageSize,
          }),
        }, {discover:()=>connection});
      } catch (error) {
        if (error.code==='REQUEST_FAILED' && error.diagnostics?.netError===-12 &&
            sizeIndex+1<pageSizes.length) return readDay(day,sizeIndex+1);
        throw error;
      }
      const page = response.data.pagination;
      if (totalPage===undefined) {
        ({totalCount,totalPage}=page);
        if (totalPage!==Math.ceil(totalCount/pageSize)) {
          throw fail('INCOMPLETE_ORDER_EXPORT', 'Wangdiantong returned inconsistent totals for '+day);
        }
      }
      if (page.totalCount!==totalCount || page.totalPage!==totalPage) {
        throw fail('INCOMPLETE_ORDER_EXPORT', 'Wangdiantong totals changed during pagination for '+day);
      }
      orders.push(...response.data.orders);
    }
    if (orders.length!==totalCount) {
      throw fail('INCOMPLETE_ORDER_EXPORT', 'Wangdiantong returned an incomplete order set for '+day);
    }
    return {orders,pages:Math.max(1,totalPage)};
  }
  for(let ts=Date.parse(query.startDate);ts<=Date.parse(query.endDate);ts+=dayMs) {
    const day = new Date(ts).toISOString().slice(0,10);
    const {orders,pages} = await readDay(day);
    let matchedCount = 0;
    for (const order of orders) {
      if (!order.tradeId || seen.has(order.tradeId) || order.payTime?.slice(0,10)!==day) {
        throw fail('INCOMPLETE_ORDER_EXPORT', 'Missing or repeated order identity or payment date outside '+day);
      }
      seen.add(order.tradeId);
      if (!matchesShop(order,query)) continue;
      if (!order.shopId || !order.items.length) {
        throw fail('INCOMPLETE_ORDER_EXPORT', 'An order matched the shop but lacks its shop ID or item data');
      }
      const id = String(order.shopId);
      shops.set(id,{id,name:order.shopName,platform:order.platformName});
      if (shops.size>1) {
        throw fail('SHOP_AMBIGUOUS', 'Shop name matched more than one ERP shop. Retry with --shop-id.',
          {diagnostics:{candidates:[...shops.values()]}});
      }
      matched.push(order);
      matchedCount++;
    }
    scannedOrderCount+=orders.length;
    days.push({date:day,pages,scannedOrderCount:orders.length,orderCount:matchedCount});
  }
  const data = tables(matched);
  return {
    ok:true,schemaVersion:1,operation:wangdiantongOrders,transport:'native-business-read',
    format:'tables',instance,container:{id:container.id,name:container.name},
    shop:[...shops.values()][0]??null,
    query:{...query,timeField:'payTime',timezone:'Asia/Shanghai'},
    coverage:{complete:true,scannedOrderCount,orderCount:data.orders.length,
      itemCount:data.orderItems.length,days},
    data,
  };
}

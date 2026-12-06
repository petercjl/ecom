// Copyright 2026 The Ecom Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. https://mozilla.org/MPL/2.0/
#ifndef BRAVE_BROWSER_ECOM_QIANNIU_PRODUCTS_PAGE_H_
#define BRAVE_BROWSER_ECOM_QIANNIU_PRODUCTS_PAGE_H_

namespace ecom {

inline constexpr char kQianniuProductsUrl[] =
    "https://myseller.taobao.com/home.htm/SellManage/on_sale";

// The isolated-world reader uses the merchant page's search and pagination
// controls. The caller supplies only values for the three search fields.
inline constexpr char16_t kReadQianniuProducts[] = uR"JS((settings => {
  const pending = () => JSON.stringify({state: 'pending'});
  const error = code => JSON.stringify({state: 'error', code});
  if (location.origin !== 'https://myseller.taobao.com' ||
      location.pathname !== '/home.htm/SellManage/on_sale') return pending();
  const body = document.body?.innerText ?? '';
  if (/请完成验证|安全验证|访问过于频繁|请求过于频繁|aegis验证/.test(body))
    return error('QIANNIU_VERIFICATION_REQUIRED');
  const tables = [...document.querySelectorAll('table')].filter(table =>
    table.tHead?.innerText.includes('创建时间') &&
    table.tHead?.innerText.includes('库存'));
  if (tables.length > 1) return error('QIANNIU_PAGE_LAYOUT_CHANGED');
  const table = tables[0];
  const empty = /暂无数据|暂无商品|没有符合条件的商品|无符合条件的商品/.test(body);
  if (!table && !empty) return pending();
  const visible = el => el.getClientRects().length > 0;
  const normalize = value => value.trim().replace(/\s+/g, ' ');
  const timestamps = /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?/;
  const state = globalThis.ecomQianniuProducts ??= {
    phase: 'initial', pages: [], ids: new Set(), earliest: performance.now() + 800
  };
  if (performance.now() < state.earliest) return pending();
  const nextSelector = 'button[aria-label^="下一页，当前第"]';
  let scope = table ?? document.body;
  while (scope?.parentElement && !scope.querySelector(nextSelector))
    scope = scope.parentElement;
  const nextButtons = [...(scope?.querySelectorAll(nextSelector) ?? [])].filter(visible);
  const currentPages = new Set(nextButtons.map(button =>
    Number(button.getAttribute('aria-label').match(/第(\d+)页/)?.[1])));
  if (currentPages.size > 1) return pending();
  const current = [...currentPages][0] ?? 1;
  const pageText = scope?.innerText ?? body;
  const totalMatches = [...pageText.matchAll(/共\s*([\d,]+)\s*件商品/g)]
    .map(match => Number(match[1].replaceAll(',', '')));
  const totals = new Set(totalMatches);
  if (totals.size > 1 || (!totals.size && !empty)) return pending();
  const total = [...totals][0] ?? 0;
  if (!Number.isSafeInteger(total) || total < 0) return error('QIANNIU_PAGE_LAYOUT_CHANGED');

  const input = [
    ['queryTitle', settings.title],
    ['queryItemId', settings.itemIds],
    ['queryOuterId', settings.sellerCode],
  ].filter(([,value]) => value);
  if (state.phase === 'initial' && input.length) {
    const search = [...document.querySelectorAll('button')].filter(button =>
      button.innerText.trim() === '搜索' && visible(button) && !button.disabled);
    if (search.length !== 1) return pending();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [id,value] of input) {
      const field = document.getElementById(id);
      if (!(field instanceof HTMLInputElement) || !visible(field)) return pending();
      setter.call(field, value);
      field.dispatchEvent(new Event('input', {bubbles: true}));
    }
    state.phase = 'filtered';
    state.earliest = performance.now() + 2500;
    search[0].click();
    return pending();
  }

  const headers = [...(table?.tHead?.rows[0]?.cells ?? [])].map(cell => normalize(cell.innerText));
  const column = (...labels) => headers.findIndex(header => labels.includes(header));
  const indexes = {
    product: column('商品标题','商品名称'), price: column('价格'), stock: column('库存'),
    salesTotal: column('累计销量'), sales30d: column('30日销量'),
    quality: column('质量分'), createdAt: column('创建时间'), publishedAt: column('发布时间')
  };
  if (total && Object.entries(indexes).some(([key,index]) => key !== 'publishedAt' && index < 0))
    return error('QIANNIU_PAGE_LAYOUT_CHANGED');
  if (settings.all && total > 800) return error('QIANNIU_PAGE_LIMIT');
  if (current !== state.pages.length + 1) return pending();
  if (state.total !== undefined && total !== state.total)
    return error('QIANNIU_PAGINATION_CHANGED');

  const cellText = cell => cell?.innerText.split('\n').map(normalize).filter(Boolean) ?? [];
  const count = value => /^\d[\d,]*$/.test(value ?? '') ? Number(value.replaceAll(',', '')) : null;
  const safeUrl = (value,kind,id) => {
    try {
      const url = new URL(value, location.href);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
      if (kind === 'image' && /(?:^|\.)alicdn\.com$/.test(url.hostname)) return url.origin + url.pathname;
      if (kind === 'item' && ['item.taobao.com','detail.tmall.com','detail.tmall.hk'].includes(url.hostname) &&
          url.pathname === '/item.htm' && url.searchParams.get('id') === id)
        return url.origin + '/item.htm?id=' + id;
    } catch {}
    return null;
  };
  const rows = table ? [...table.tBodies].flatMap(group => [...group.rows]) : [];
  const items = [];
  for (const row of rows) {
    const product = row.cells[indexes.product];
    if (!product) continue;
    const identity = cellText(product).find(value => /^ID\s*[:：]\s*\d+$/.test(value));
    if (!identity) continue;
    const itemId = identity.match(/\d+$/)[0];
    const titleLink = [...product.querySelectorAll('a')].find(link =>
      normalize(link.innerText).length > 5 && normalize(link.innerText) !== identity);
    const title = normalize(titleLink?.innerText ?? cellText(product)[0] ?? '').slice(0, 512);
    if (!title) return error('QIANNIU_PAGE_LAYOUT_CHANGED');
    const cell = key => cellText(row.cells[indexes[key]]);
    const quality = cell('quality');
    const getScore = label => {
      const match = quality.join(' ').match(new RegExp(label + '\\s*(\\d+)\\s*分'));
      return match ? Number(match[1]) : null;
    };
    const created = cell('createdAt');
    const published = cell('publishedAt');
    items.push({
      itemId, title, itemUrl: safeUrl(titleLink?.href, 'item', itemId),
      imageUrl: safeUrl(product.querySelector('img')?.src, 'image', itemId),
      price: cell('price')[0] ?? null, stock: count(cell('stock')[0]),
      salesTotal: count(cell('salesTotal')[0]), sales30d: count(cell('sales30d')[0]),
      quality: {basicScore: getScore('基础分'), supportScore: getScore('扶优分'), display: quality},
      createdAt: created.join(' ').match(timestamps)?.[0] ?? null,
      publishedAt: published.join(' ').match(timestamps)?.[0] ?? null,
      status: created.find(value => !timestamps.test(value) && !/^[-—–]+$/.test(value)) ?? null,
    });
  }
  if (items.length !== Math.min(20, Math.max(0, total - (current - 1) * 20))) return pending();
  if (settings.itemIds) {
    const asked = settings.itemIds.split(',');
    if (items.some(item => !asked.includes(item.itemId))) return pending();
  }
  if (settings.title && items.some(item => !item.title.toLowerCase().includes(settings.title.toLowerCase())))
    return pending();
  const signature = items.map(item => item.itemId).join(',');
  if (current > 1 && signature === state.signature) return pending();
  if (items.some(item => state.ids.has(item.itemId))) return error('QIANNIU_PAGINATION_CHANGED');
  for (const item of items) state.ids.add(item.itemId);
  state.signature = signature;
  state.total = total;
  state.pages.push({page:current, items, hasPublishedAt:indexes.publishedAt >= 0});
  if (state.ids.size === total || (!settings.all && current >= settings.maxPages)) {
    return JSON.stringify({state:'done', pages:state.pages,
      pagination:{total, pageSize:20, pages:state.pages.length, complete:state.ids.size === total}});
  }
  const next = nextButtons.find(button => !button.disabled);
  if (!next) return error('QIANNIU_CONTROL_UNAVAILABLE');
  state.phase = 'paging';
  state.earliest = performance.now() + 2500;
  next.click();
  return pending();
}))JS";

}  // namespace ecom

#endif  // BRAVE_BROWSER_ECOM_QIANNIU_PRODUCTS_PAGE_H_

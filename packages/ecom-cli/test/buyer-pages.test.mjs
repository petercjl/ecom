import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {parse} from '../lib/cli.mjs';
import {buyerPageOptions, exactShopMatches, exactStoreEntries} from '../lib/data/taobao/buyer-pages.mjs';

test('buyer page commands require an explicit container and reject mismatched product URLs', () => {
  assert.equal(parse(['item','open','--container','account','--item-id','12']).command,'item open');
  assert.throws(() => buyerPageOptions('item open', {container:'account','item-id':'12',
    url:'https://detail.tmall.com/item.htm?id=13'}), {code:'INVALID_ARGUMENT'});
  assert.throws(() => parse(['shop','search','--keyword','店铺']), {code:'INVALID_ARGUMENT'});
  assert.deepEqual(buyerPageOptions('shop open', {container:'account',target:'12'}), {shopId:'12'});
  assert.throws(() => buyerPageOptions('shop open', {container:'account',target:'https://tmall.com.example.org/'}),
    {code:'INVALID_ARGUMENT'});
});

test('shop matches require exact normalized names and verified shop link IDs', () => {
  const url = 'https://shop123.taobao.com/category.htm';
  const rows = [
    {name:' 目标旗舰店 ',shopId:'123',url},
    {name:'目标旗舰店',shopId:'123',url},
    {name:'目标旗舰店旗舰店',shopId:'123',url},
    {name:'目标旗舰店',shopId:'125',url},
    {name:'目标旗舰店',shopId:'123',url:'https://detail.tmall.com/item.htm?id=123'},
  ];
  assert.deepEqual(exactShopMatches(rows,'目标旗舰店'), [{name:'目标旗舰店',shopId:'123',url}]);
  assert.deepEqual(exactShopMatches(rows,'目标'), []);
});

test('native buyer probe recognizes genuine shop links and distinguishes shelf and login states', () => {
  const header = fs.readFileSync(new URL('../../../browser/ecom/taobao_task_page.h', import.meta.url), 'utf8');
  const source = header.match(/R"JS\(([\s\S]+)\)JS"/)[1];
  const probe = (url, document, href = '') => vm.runInNewContext(source + '(args)', {
    URL, location:new URL(url), document, args:{href}, setTimeout:callback=>callback(),
  });
  let followed = false;
  const shop = {href:'https://shop123.taobao.com/category.htm', isConnected:true,
    querySelector:()=>({textContent:'目标旗舰店'}), click:()=>{ followed = true; }};
  const page = {readyState:'complete', title:'目标旗舰店', body:{innerText:'目标旗舰店'},
    querySelector:()=>null, querySelectorAll:()=>[shop]};
  assert.equal(probe('https://s.taobao.com/search?tab=shop&q=目标旗舰店', page).shops[0].shopId,'123');
  assert.equal(probe('https://s.taobao.com/search?tab=shop&q=目标旗舰店', page,
    'https://shop124.taobao.com/category.htm').error, 'TAOBAO_SHOP_LINK_CHANGED');
  assert.equal(probe('https://s.taobao.com/search?tab=shop&q=目标旗舰店', page, shop.href).status,'started');
  assert.equal(followed,true);
  assert.equal(probe('https://example.tmall.com/category.htm', page).shelf,false);
  assert.equal(probe('https://login.taobao.com/member/login.jhtml', page).status,'login');
});

test('shop open selects the original exact store link and deduplicates repeated merchant cards', () => {
  const url = 'https://store.taobao.com/category.htm?appUid=platform-id&topIds=123';
  assert.deepEqual(exactStoreEntries([
    {name:'目标旗舰店',url},
    {name:'目标旗舰店',url:url.replace('123','456')},
    {name:'其他旗舰店',url:url.replace('platform-id','other')},
    {name:'目标旗舰店',url:'https://store.taobao.com.example.org/category.htm?appUid=123'},
  ], '目标旗舰店'), [url]);

  const source = fs.readFileSync(new URL('../../../browser/ecom/taobao_task_page.h', import.meta.url), 'utf8')
    .match(/R"JS\(([\s\S]+)\)JS"/)[1];
  const item = {href:'https://detail.tmall.com/item.htm?id=12'};
  const shelf = {querySelectorAll:()=>[item, item]};
  const result = vm.runInNewContext(source+'({})', {
    URL, location:new URL('https://example.tmall.com/category.htm'),
    document:{querySelector:selector=>selector==='#ice-container' ? shelf : null,
      querySelectorAll:()=>[item], title:'目标旗舰店', readyState:'complete'},
  });
  assert.equal(result.shelf,true);
  assert.equal(result.itemCount,1);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {parse} from '../lib/cli.mjs';
import {buyerPageOptions, exactShopMatches} from '../lib/data/taobao/buyer-pages.mjs';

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

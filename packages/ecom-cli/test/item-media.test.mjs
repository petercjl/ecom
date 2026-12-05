import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {parse} from '../lib/cli.mjs';
import {firstSearchProductLink, improvesCoverage, isProductUrl, normalizeItemMedia, pageState, productUrlFromSearchLanding, readDescription, shouldSearch, titleSearchUrl, waitForStoreTransition} from '../lib/data/taobao/item-media.mjs';

const itemId = '100000000001';
const image = n => 'https://img.alicdn.com/' + n + '.jpg';

test('search fallback takes the first product card without matching the item ID', () => {
  const direct = 'https://item.taobao.com/item.htm?id=' + itemId;
  const tmall = 'https://detail.tmall.com/item.htm?id=2&mi_id=3';
  const redirect = 'https://mclick.simba.taobao.com/cc_im?id=3&spm=sample';
  assert.equal(firstSearchProductLink(['https://s.taobao.com/search?q=x', direct, tmall]), direct);
  assert.equal(firstSearchProductLink([redirect, direct]), redirect);
  assert.equal(firstSearchProductLink(['https://s.taobao.com/search?q=x']), undefined);
  assert.equal(firstSearchProductLink([{}, 'not a url', 'https://other.example/item.htm?id=1']), undefined);
  assert.equal(isProductUrl(redirect, itemId), false);
});

test('search landing contributes mi_id while the requested product keeps its ID and host', () => {
  const target = 'https://item.taobao.com/item.htm?id=' + itemId;
  const landing = 'https://detail.tmall.com/item.htm?spm=sample&id=2&mi_id=a%2Bb%26c&ns=1';
  assert.equal(productUrlFromSearchLanding(landing, target), target + '&mi_id=a%2Bb%26c');
  assert.equal(productUrlFromSearchLanding(landing, target + '&spm=old#details'), target + '&mi_id=a%2Bb%26c');
  assert.equal(productUrlFromSearchLanding('https://detail.tmall.com/item.htm?mi_id=abc', target),
    target + '&mi_id=abc');
  for (const invalid of [
    'https://item.taobao.com/item.htm?id=2',
    'https://detail.tmall.com/item.htm?id=2&mi_id=',
    'https://detail.tmall.com/item.htm?id=2&mi_id=abc&mi_id=def',
    'https://mclick.simba.taobao.com/cc_im?id=2&mi_id=abc',
    'https://other.example/item.htm?id=2&mi_id=abc',
  ]) {
    assert.equal(productUrlFromSearchLanding(invalid, target), null);
  }
  assert.equal(productUrlFromSearchLanding(landing, target + '&id=2'), null);
});

test('title search encodes spaces, literal plus and ampersand separately', () => {
  const url = titleSearchUrl('  Jacket & vest + hood  ');
  assert.match(url, /[?&]q=Jacket%20%26%20vest%20%2B%20hood$/);
  assert.equal(new URL(url).searchParams.get('q'), 'Jacket & vest + hood');
});

test('store transition waits and stops when the current page asks for verification', async () => {
  const methods = [];
  const transition = waitForStoreTransition(async method => {
    methods.push(method);
    return {result:{value:{blocked:true}}};
  });
  assert.deepEqual(methods, []);
  await assert.rejects(transition, {code:'TAOBAO_ACCESS_RESTRICTED'});
  assert.deepEqual(methods, ['Runtime.evaluate']);
});

test('item media searches incomplete short-link results and only accepts exact product URLs', () => {
  const first = {detail:{title:'Sample product', shop:{shopName:'Sample store'}}, coverage:{mainImages:{status:'captured', count:3}}};
  const full = {...first, coverage:{mainImages:{status:'captured', count:5}}};
  assert.equal(shouldSearch(first), true);
  assert.equal(shouldSearch(full), false);
  assert.equal(shouldSearch(first, 'explicit'), false);
  assert.equal(shouldSearch({...first, detail:{title:'Sample product'}}), true);
  assert.equal(shouldSearch({...first, detail:{shop:{shopName:'Sample store'}}}), false);
  assert.equal(shouldSearch({...first, error:{code:'TAOBAO_ACCESS_RESTRICTED'}}), false);
  assert.equal(improvesCoverage(first, full), true);
  assert.equal(improvesCoverage(full, first), false);
  const url = 'https://detail.tmall.com/item.htm?id=' + itemId;
  assert.equal(isProductUrl(url + '&spm=sample', itemId), true);
  assert.equal(isProductUrl(url + '&id=other', itemId), false);
  assert.equal(isProductUrl(url, '2'), false);
  assert.equal(isProductUrl(url.replace('detail.tmall.com', 'other.example'), itemId), false);
});

test('item media keeps image and video order and maps SKU images to their options', () => {
  const state = {
    item:{itemId, images:[image(3), image(1), image(2)]},
    props:[{pid:1, values:[{vid:4, image:image(4)}, {vid:5, image:image(5)}]}],
    skus:[{skuId:10, propPath:'1:5'}],
    videos:[{url:'http://cloud.video.taobao.com/play/a.mp4?quality=hd', videoThumbnailURL:image(6)},
      {coverUrl:image(7)}, {videoUrl:'https://video.alicdn.com/b.mp4'}],
  };
  const report = normalizeItemMedia(state, itemId);
  assert.deepEqual(report.detail.mainImages, [image(3), image(1), image(2)]);
  assert.deepEqual(report.detail.properties[0].values.map(x=>x.imageUrl), [image(4), image(5)]);
  assert.deepEqual(report.detail.skus[0].imageUrls, [image(5)]);
  assert.equal(report.mainVideos.status, 'partial');
  assert.deepEqual(report.mainVideos.records.map(x=>x.sourceIndex), [0,2]);
  assert.equal(report.mainVideos.records[0].url, 'https://cloud.video.taobao.com/play/a.mp4?quality=hd');
  assert.equal(report.mainVideos.records[0].posterUrl, image(6));
  assert.equal(normalizeItemMedia({...state, videos:[]}, itemId).mainVideos.status, 'absent');
  assert.equal(normalizeItemMedia({...state, videos:null}, itemId).mainVideos.status, 'unavailable');
  assert.throws(() => normalizeItemMedia(state, '2'), {code:'ITEM_ID_MISMATCH'});
});

test('item media reads observed prices from serialized page state by SKU ID', () => {
  const sku = skuId => ({skuId, propPath:'1:5'});
  const quoted = {priceText:'9.89', priceTitle:'店铺优惠后'};
  const paid = {priceText:'8.80', priceTitle:'到手价'};
  const res = {
    item:{itemId},
    skuBase:{props:[{pid:1, name:'颜色', values:[{vid:5, name:'白色', image:image(5)}]}],
      skus:[sku(12), sku('11'), sku(13), sku(14), sku(15), sku(16), sku(17), sku(18)]},
    skuCore:{sku2info:{
      0:{price:quoted, subPrice:paid},
      11:{price:quoted, subPrice:paid},
      12:{price:paid, subPrice:quoted},
      13:{price:quoted},
      14:{price:paid, subPrice:{...paid, priceText:''}},
      15:{price:{priceText:'12.00'}},
      16:{price:{...quoted, priceText:'0.00'}, subPrice:{...paid, priceText:' '}},
      17:null,
    }},
  };
  const evaluate = () => JSON.parse(JSON.stringify(runInNewContext(
    '(' + pageState.toString() + ')(' + JSON.stringify(itemId) + ')', {
      document:{body:{innerText:''}},
      location:new URL('https://item.taobao.com/item.htm?id=' + itemId), URL,
      window:{__ICE_APP_CONTEXT__:{loaderData:{home:{data:{res}}}}},
    },
  )));
  const mediaFields = {
    propPath:'1:5', options:[{pid:'1', vid:'5', property:'颜色', name:'白色', imageUrl:image(5)}],
    imageUrls:[image(5)],
  };
  const displayed = {price:'9.89', priceLabel:'店铺优惠后'};
  assert.deepEqual(normalizeItemMedia(evaluate(), itemId).detail.skus, [
    {skuId:'12', ...mediaFields, ...displayed, paidPrice:'8.80'},
    {skuId:'11', ...mediaFields, ...displayed, paidPrice:'8.80'},
    {skuId:'13', ...mediaFields, ...displayed},
    {skuId:'14', ...mediaFields, paidPrice:'8.80'},
    {skuId:'15', ...mediaFields, price:'12.00', priceLabel:null},
    {skuId:'16', ...mediaFields},
    {skuId:'17', ...mediaFields},
    {skuId:'18', ...mediaFields},
  ]);
  delete res.skuCore;
  assert.deepEqual(normalizeItemMedia(evaluate(), itemId).detail.skus,
    res.skuBase.skus.map(({skuId}) => ({skuId:String(skuId), ...mediaFields})));
});

test('description collection follows layout and stops on platform restrictions', () => {
  const payload = {ret:['SUCCESS::OK'], data:{components:{
    layout:[{ID:'second',key:'desc_single_image'}, {ID:'first',key:'desc_richtext'}, {ID:'detail_pic_tmallPriceDesc_1',key:'desc_single_image'}],
    componentData:{
      first:{model:{itemId,text:'<img src="' + image(1) + '"><img data-src="' + image(3) + '">'}},
      second:{model:{itemId,picUrl:image(2)}},
    },
  }}};
  assert.deepEqual(readDescription('callback(' + JSON.stringify(payload) + ')', itemId).images,
    [image(2),image(1),image(3)]);
  assert.throws(() => readDescription(JSON.stringify(payload), '2'), {code:'ITEM_ID_MISMATCH'});
  assert.throws(() => readDescription('{"ret":["FAIL_SYS_USER_VALIDATE"]}', itemId), {code:'TAOBAO_ACCESS_RESTRICTED'});
});

test('item media requires an exact container selector, digits and a JSON output path', () => {
  const argv = ['item','media','--container','Buyer','--item-id',itemId,'--out','media.json'];
  assert.equal(parse(argv).command,'item media');
  assert.throws(() => parse(argv.slice(0,-2)), {code:'INVALID_ARGUMENT'});
});

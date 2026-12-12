import assert from 'node:assert/strict';
import test from 'node:test';
import {parse} from '../lib/cli.mjs';
import {
  matchesCertificateRequest, normalizeOfferMedia, offerMediaOptions, parseCertificateResponse,
} from '../lib/data/alibaba/offer-media.mjs';

const itemId = '123456789012';
const detailUrl = 'https://detail.1688.com/offer/' + itemId + '.html';
const cdn = 'https://cbu01.alicdn.com/img/ibank/';
const photo = cdn + 'image.jpg';
const video = 'https://cloud.video.taobao.com/play/test.mp4?signature=sample';

test('1688 accepts one exact offer identity and a new JSON path', () => {
  assert.equal(offerMediaOptions(parse(['1688','media',itemId]).options).url.href, detailUrl);
  assert.equal(offerMediaOptions(parse(['1688','media',detailUrl + '?hotSaleSkuId=7#details']).options).url.href,
    detailUrl + '?hotSaleSkuId=7');
  assert.throws(() => parse(['1688','media',itemId,'--url',detailUrl]), {code:'INVALID_ARGUMENT'});
  assert.throws(() => parse(['1688','media','https://detail.1688.com.example.com/offer/123.html']), {code:'INVALID_ARGUMENT'});
  assert.throws(() => parse(['1688','media',itemId,'--output','assets']), {code:'INVALID_ARGUMENT'});
});

test('1688 preserves ordered links, maps exact SKU options and keeps display price separate', () => {
  const attributes = [{name:'材质',value:'PP',values:['PP']}];
  const packaging = {pieceWeightScale:{pieceWeightScaleInfo:[{skuId:7,length:30,weight:760}]}};
  const report = normalizeOfferMedia({
    mainImages:[photo], galleryImages:[photo,cdn + 'other.jpg'],
    galleryVideos:[{videoId:4},{videoId:4,videoUrl:video,coverUrl:photo}],
    skuOptions:[{propertyId:'1',property:'规格',values:[{name:'中号',imageUrl:photo},{name:'小号'}]},
      {propertyId:'2',property:'形状',values:[{name:'方形'}]}],
    skuInfo:[{skuId:7,optionNames:['中号','方形'],price:'13.00'},{skuId:8,optionNames:['小号','方形'],price:'10.60'}],
    prices:{priceModel:{specificSkuPriceModel:{price:'13.00',specificSkuId:'7'}}},
    attributes, packaging, officialDocuments:[{name:'许可证',value:'样例编号'}],
    description:[{kind:'image',url:cdn + 'first.jpg'},{kind:'image',url:cdn + 'second.jpg'}],
  }, {data:{certificates:[],simpleCertificateInfo:{productLicenseIcons:[]}}});
  assert.deepEqual(report.mainVideos,[{url:video,videoId:'4',posterUrl:photo}]);
  assert.equal(report.price.displayPrice,'13.00');
  assert.deepEqual(report.skus.map(({skuId,name,price,imageUrls}) => ({skuId,name,price,imageUrls})), [
    {skuId:'7',name:'中号 / 方形',price:'13.00',imageUrls:[photo]},
    {skuId:'8',name:'小号 / 方形',price:'10.60',imageUrls:[]},
  ]);
  assert.deepEqual(report.attributes,attributes);
  assert.deepEqual(report.packaging,packaging);
  assert.deepEqual(report.coverage.certificates,{status:'captured',count:1});
  assert.deepEqual(report.descriptionImages,[cdn + 'first.jpg',cdn + 'second.jpg']);
});

test('1688 distinguishes absent modules from rejected or unavailable sources', () => {
  const report = normalizeOfferMedia({
    mainImages:[photo], galleryImages:[photo], galleryVideos:[{videoId:9}],
    skuAbsent:true, description:[{kind:'image',url:'https://not-a-platform.test/offer.jpg'}],
    officialDocuments:[{name:'许可证',value:'样例编号'}],
  }, {error:'1688_CERTIFICATES_REQUEST_FAILED'});
  assert.equal(report.coverage.mainVideos.status,'unavailable');
  assert.equal(report.mainVideos[0].videoId,'9');
  assert.equal(report.coverage.skus.status,'absent');
  assert.equal(report.coverage.packaging.status,'absent');
  assert.equal(report.coverage.certificates.status,'partial');
  assert.equal(report.coverage.description.status,'unavailable');
});

test('1688 certificate capture matches service plus offer identity and parses pure JSONP', () => {
  const url = new URL('https://h5api.m.1688.com/h5/mtop.1688.mmga.offerdetail.service/1.0/');
  url.searchParams.set('data',JSON.stringify({mmgaRequest:{serviceName:'pcOfferCertificateService',offerId:itemId}}));
  const request = {url:url.href,method:'GET'};
  assert.ok(matchesCertificateRequest(request,itemId));
  assert.ok(!matchesCertificateRequest(request,'789'));
  assert.ok(!matchesCertificateRequest({...request,method:'POST'},itemId));
  const data = {offerId:itemId,certificates:[{name:'example'}]};
  const body = 'mtopjsonp1(' + JSON.stringify({ret:['SUCCESS::调用成功'],data}) + ');';
  assert.deepEqual(parseCertificateResponse(body,itemId),data);
  assert.throws(() => parseCertificateResponse(body,'789'),{code:'1688_OFFER_ID_MISMATCH'});
  assert.throws(() => parseCertificateResponse('{"ret":["FAIL"]}',itemId),{code:'1688_CERTIFICATES_UNAVAILABLE'});
});

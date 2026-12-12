import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {withCdpTarget} from '../../browser/cdp.mjs';
import {exists, fail, writeNew} from '../../common.mjs';

const chrome = 'http://127.0.0.1:9223';
const offerOrigin = 'https://detail.1688.com';
const offerPath = /^\/offer\/(\d{1,30})\.html$/;
const offerIdPattern = /^\d{1,30}$/;
const certificatePath = '/h5/mtop.1688.mmga.offerdetail.service/1.0/';

function offerUrl(value) {
  try {
    const url = new URL(value);
    const itemId = url.pathname.match(offerPath)?.[1];
    if (url.origin === offerOrigin && !url.username && !url.password && itemId) return {url, itemId};
  } catch {}
  return null;
}

export function offerMediaOptions(options) {
  const target = [options.target, options['item-id'], options.url].filter(value => value !== undefined);
  if (target.length !== 1 || !target[0]?.trim() || target[0].length > 8192)
    throw fail('INVALID_ARGUMENT', 'Specify one 1688 offer ID or detail.1688.com offer URL');
  const value = target[0].trim();
  const offer = options.url === undefined && offerIdPattern.test(value)
    ? offerUrl(offerOrigin + '/offer/' + value + '.html')
    : options['item-id'] === undefined && offerUrl(value);
  if (!offer) throw fail('INVALID_ARGUMENT', 'Use a numeric 1688 offer ID or https://detail.1688.com/offer/ID.html');
  if (options.out && path.extname(options.out).toLowerCase() !== '.json')
    throw fail('INVALID_ARGUMENT', '--out must name a new .json file');
  offer.url.hash = '';
  return offer;
}

export function offerAssetUrl(value) {
  if (typeof value !== 'string' || !/^(?:https?:)?\/\//i.test(value.trim()) || value.length > 8192) return null;
  try {
    const url = new URL(value, offerOrigin);
    const trusted = ['alicdn.com', '1688.com', 'taobao.com', 'tmall.com', 'aliyuncs.com', 'alibaba.com']
      .some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain));
    if (!trusted || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    url.protocol = 'https:';
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

// Runs in the bound offer document and extracts the requested product modules.
export function readOfferMediaPage(itemId) {
  const isOffer = location.origin === 'https://detail.1688.com' && location.pathname === '/offer/' + itemId + '.html';
  if (/^(login|passport)([.-]|$)/i.test(location.hostname)) return {issue:'login'};
  if (document.querySelector('#baxia-punish, #nc_1_n1z') ||
      /访问过于频繁|访问异常|请进行安全验证|拖动滑块|验证后继续/.test(document.body?.innerText?.slice(0, 1600) ?? ''))
    return {issue:'restricted'};
  if (!isOffer) return /^https?:/.test(location.protocol) ? {issue:'redirected'} : null;
  const data = window.context?.result?.data;
  const gallery = data?.gallery?.fields;
  if (!gallery) {
    if (/商品已下架|该商品不存在|该商品已删除/.test(document.body?.innerText?.slice(0, 1600) ?? ''))
      return {issue:'unavailable'};
    return null;
  }
  const root = data.Root?.fields?.dataJson;
  if (String(gallery.offerId ?? root?.offerBaseInfo?.offerId) !== itemId ||
      (root?.offerBaseInfo?.offerId != null && String(root.offerBaseInfo.offerId) !== itemId))
    return {issue:'mismatch'};
  const fields = data.description?.fields;
  const descriptionUrl = fields?.detailUrl;
  const content = window.offer_details?.content;
  let description;
  if (descriptionUrl && typeof content === 'string' && content.length <= 4 * 1024 * 1024) {
    const template = document.createElement('template');
    template.innerHTML = content;
    const url = (node, names) => names.map(name => node.getAttribute(name)).find(value => value?.trim() && !value.startsWith('data:'));
    const image = (node, names) => url(node, names) ?? node.getAttribute('srcset')?.trim().split(/\s+/)[0];
    description = [];
    for (const node of template.content.querySelectorAll('img, picture > source, video, iframe, embed, object, [style]')) {
      const tag = node.localName;
      if (tag === 'img' || tag === 'source') {
        const source = image(node, ['data-original','data-lazy-src','data-ks-lazyload','data-src','src']);
        if (source) description.push({kind:'image', url:source});
      } else if (tag === 'video') {
        const poster = url(node, ['poster','data-poster']);
        if (poster) description.push({kind:'image', role:'video-poster', url:poster});
        const sources = [node, ...node.querySelectorAll('source')].map(source => url(source, ['data-src','src'])).filter(Boolean);
        for (const source of sources) description.push({kind:'video', url:source});
        if (!sources.length) description.push({kind:'video', url:null});
      } else if (['iframe','embed','object'].includes(tag)) {
        const source = url(node, ['data-src','src','data']);
        if (source) description.push({kind:'embed', url:source});
      }
      for (const match of (node.getAttribute('style') ?? '').matchAll(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi)) {
        description.push({kind:'image', role:'background', url:match[2].trim()});
      }
    }
  } else if (fields && descriptionUrl === '') {
    description = [];
  }
  const skuModel = root?.skuModel;
  const props = skuModel?.skuProps;
  const skuOptions = Array.isArray(props) ? props.map(property => ({
    propertyId: property.fid == null ? null : String(property.fid),
    property: property.prop,
    values: Array.isArray(property.value) ? property.value.map(value => ({name:value.name, imageUrl:value.imageUrl})) : null,
  })) : null;
  const decode = document.createElement('textarea');
  const decodeText = value => {
    decode.innerHTML = value;
    return decode.value;
  };
  const skuMap = skuModel?.skuInfoMap;
  const skuInfo = skuMap && typeof skuMap === 'object' ? Object.entries(skuMap).map(([key, sku]) => {
    const specAttrs = typeof sku.specAttrs === 'string' ? sku.specAttrs : key;
    return {...sku, specAttrs, optionNames:specAttrs.split(/&gt;|>/).map(decodeText)};
  }) : null;
  const price = data.mainPrice?.fields;
  const warning = data.productWarning?.fields;
  const packaging = data.productPackInfo?.fields;
  const packTable = document.querySelector('#productPackInfo .collapse-body table');
  const videoFields = ['url','videoUrl','playUrl','videoPlayUrl','mp4Url','videoSrc','sourceUrl','src','definitionUrl',
    'videoId','state','poster','posterUrl','cover','coverUrl','videoCover','videoCoverUrl','videoThumbnailURL','thumbnailUrl','picUrl'];
  const pickVideo = video => typeof video === 'string' ? {url:video} : video && typeof video === 'object'
    ? Object.fromEntries(videoFields.filter(key => ['string','number'].includes(typeof video[key])).map(key => [key,video[key]]))
    : null;
  const galleryVideos = [gallery.video, ...(Array.isArray(gallery.videos) ? gallery.videos : [])]
    .flat().map(pickVideo).filter(Boolean);
  for (const video of document.querySelectorAll('[data-module="od_picture_gallery"] video')) {
    for (const source of [video.currentSrc || video.getAttribute('src'), ...[...video.querySelectorAll('source[src]')].map(node => node.src)]) {
      if (source && !source.startsWith('blob:')) galleryVideos.push({url:source, poster:video.poster});
    }
  }
  return {
    title: gallery.subject ?? data.productTitle?.fields?.title,
    mainImages: gallery.mainImage,
    galleryImages: gallery.offerImgList ?? root?.images?.map(image => image.fullPathImageURI),
    galleryVideos,
    videoAbsent: gallery.video === null || (String(gallery.video?.videoId) === '0' && Number(gallery.video?.state) === 0),
    skuOptions, skuInfo,
    skuAbsent: root?.isSkuOffer === false || root?.offerSign?.isSkuOffer === false,
    prices:price ? {
      priceModel:price.priceModel,
      finalPriceModel:price.finalPriceModel,
      skuPriceScale:skuModel?.skuPriceScale,
    } : null,
    attributes:data.productAttributes?.fields?.data,
    officialDocuments:warning?.officialDocInfos,
    packaging:packTable || packaging?.pieceWeightScale || packaging?.unitWeight > 0 ? packaging : null,
    descriptionUrl,
    description,
  };
}

function coverage(records, sourceCount, absent = false) {
  const count = records.length;
  return {count, status: sourceCount == null ? absent ? 'absent' : 'unavailable' :
    count < sourceCount ? count ? 'partial' : 'unavailable' : count ? 'captured' : 'absent'};
}

export function normalizeOfferMedia(state, certificate) {
  const image = value => offerAssetUrl(typeof value === 'string' ? value : value?.url ?? value?.imageUrl);
  const mainImages = (state.mainImages ?? []).map(image).filter(Boolean);
  const galleryImages = (state.galleryImages ?? []).map(image).filter(Boolean);
  const skuOptions = (state.skuOptions ?? []).flatMap(property => (property.values ?? []).map(value => ({
    propertyId:property.propertyId, property:property.property, name:value.name, imageUrl:image(value.imageUrl),
  })));
  const skuImages = skuOptions.filter(value => value.imageUrl);
  const skuSourceCount = (state.skuOptions ?? []).flatMap(property => property.values ?? []).filter(value => value.imageUrl).length;
  const skus = (state.skuInfo ?? []).map(({optionNames, ...sku}) => {
    const options = optionNames.map((name, index) => {
      const property = state.skuOptions?.[index];
      const match = property?.values?.find(value => value.name === name);
      return {propertyId:match ? property.propertyId : null, property:match ? property.property : null,
        name, imageUrl:image(match?.imageUrl)};
    });
    return {...sku, skuId:sku.skuId == null ? null : String(sku.skuId), name:optionNames.join(' / '),
      options, imageUrls:options.map(option => option.imageUrl).filter(Boolean)};
  });
  const mainVideos = [];
  for (const entry of state.galleryVideos ?? []) {
    const urls = new Set(['url','videoUrl','playUrl','videoPlayUrl','mp4Url','videoSrc','sourceUrl','src','definitionUrl']
      .map(key => offerAssetUrl(entry[key])).filter(Boolean));
    const posterUrl = ['poster','posterUrl','cover','coverUrl','videoCover','videoCoverUrl','videoThumbnailURL','thumbnailUrl','picUrl']
      .map(key => image(entry[key])).find(Boolean) ?? null;
    const videoId = entry.videoId && String(entry.videoId) !== '0' ? String(entry.videoId) : null;
    for (const url of urls) {
      const existing = mainVideos.find(record => record.url === url);
      if (existing) {
        existing.videoId ??= videoId;
        existing.posterUrl ??= posterUrl;
      } else {
        mainVideos.push({url, videoId, posterUrl});
      }
    }
    if (!urls.size && (videoId || posterUrl || entry.state > 0 || entry.url || entry.videoUrl || entry.playUrl))
      mainVideos.push({url:null, videoId, posterUrl});
  }
  const videos = mainVideos.filter(video => video.url || !video.videoId ||
    !mainVideos.some(other => other.url && other.videoId === video.videoId));
  const descriptionMedia = (state.description ?? []).flatMap(({url:source, ...entry}) => {
    const url = offerAssetUrl(source);
    return url ? [{...entry,url}] : [];
  });
  const playable = videos.filter(video => video.url);
  const descriptionDirect = descriptionMedia.filter(entry => entry.kind !== 'embed');
  const officialDocuments = Array.isArray(state.officialDocuments) ? state.officialDocuments : [];
  const certificatePayload = certificate?.data ?? null;
  const countEntries = value => Array.isArray(value) ? value.length :
    value && typeof value === 'object' ? Object.values(value).reduce((count, entry) => count + countEntries(entry), 0) :
    value ? 1 : 0;
  const certificateCount = officialDocuments.length + countEntries(certificatePayload?.certificates) +
    countEntries(certificatePayload?.crossBorderCertificates) + countEntries(certificatePayload?.simpleCertificateInfo);
  const certificatesStatus = certificate?.error ? certificateCount ? 'partial' : 'unavailable' :
    certificateCount ? 'captured' : 'absent';
  const packaging = state.packaging ?? null;
  const attributes = Array.isArray(state.attributes) ? state.attributes : [];
  const specificPrice = state.prices?.priceModel?.specificSkuPriceModel;
  const currentPrices = state.prices?.priceModel?.currentPrices;
  const displayPrice = specificPrice?.price ?? (currentPrices?.length === 1 ? currentPrices[0].price : null);
  return {
    title:state.title ?? null, mainImages, galleryImages, mainVideos:videos,
    price:state.prices ? {currency:'CNY', displayPrice,
      displaySkuId:specificPrice?.specificSkuId ?? state.prices.priceModel?.specificSkuId ?? null, ...state.prices} : null,
    skuOptions, skuImages, skus,
    attributes,
    certificates:{officialDocuments, response:certificatePayload, ...(certificate?.error ? {error:certificate.error} : {})},
    packaging,
    descriptionImages:descriptionMedia.filter(entry => entry.kind === 'image').map(entry => entry.url),
    descriptionMedia,
    descriptionUrl:offerAssetUrl(state.descriptionUrl),
    coverage:{
      mainImages:coverage(mainImages, state.mainImages?.length),
      galleryImages:coverage(galleryImages, state.galleryImages?.length),
      mainVideos:coverage(playable, videos.length || null, state.videoAbsent),
      skus:coverage(skus, state.skuInfo?.length, state.skuAbsent),
      skuPrices:coverage(skus.filter(sku => [sku.price,sku.discountPrice].some(value =>
        (typeof value === 'string' && value.trim() !== '') || typeof value === 'number')), state.skuInfo?.length, state.skuAbsent),
      skuImages:coverage(skuImages, state.skuOptions?.every(property => property.values !== null) ? skuSourceCount : null, state.skuAbsent),
      attributes:coverage(attributes, state.attributes?.length),
      certificates:{count:certificateCount,status:certificatesStatus},
      packaging:{count:packaging?.pieceWeightScale?.pieceWeightScaleInfo?.length ?? (packaging ? 1 : 0),
        status:packaging ? 'captured' : 'absent'},
      description:coverage(descriptionDirect, state.description?.length),
    },
  };
}

const issues = {
  login:['1688_LOGIN_REQUIRED', 'Sign in to 1688 in the ecommerce Chrome and retry'],
  restricted:['1688_ACCESS_RESTRICTED', 'Handle the 1688 verification or rate limit in the ecommerce Chrome before retrying'],
  redirected:['1688_OFFER_REDIRECTED', 'The browser left the requested 1688 offer'],
  unavailable:['1688_OFFER_UNAVAILABLE', 'The requested 1688 offer is unavailable'],
  mismatch:['1688_OFFER_ID_MISMATCH', 'The page data belongs to a different 1688 offer'],
};

export function matchesCertificateRequest({url:href, method}, itemId) {
  try {
    const url = new URL(href);
    if (method !== 'GET' || url.origin !== 'https://h5api.m.1688.com' || url.pathname !== certificatePath) return false;
    let query = JSON.parse(url.searchParams.get('data')).mmgaRequest;
    if (typeof query === 'string') query = JSON.parse(query);
    return query.serviceName === 'pcOfferCertificateService' && String(query.offerId) === itemId;
  } catch {
    return false;
  }
}

export function parseCertificateResponse(body, itemId) {
  const text = body.trim();
  const payload = JSON.parse(text.match(/^[\w.$]+\s*\(([\s\S]*)\)\s*;?$/)?.[1] ?? text);
  if (!Array.isArray(payload.ret) || !payload.ret.some(value => String(value).startsWith('SUCCESS')) || !payload.data)
    throw fail('1688_CERTIFICATES_UNAVAILABLE', '1688 did not return a successful certificate response');
  if (payload.data.offerId != null && String(payload.data.offerId) !== itemId)
    throw fail('1688_OFFER_ID_MISMATCH', 'The certificate response belongs to a different offer');
  return payload.data;
}

async function capture(targetId, {itemId,url}) {
  const certificateRequests = new Set();
  let certificate;
  const onEvent = ({method, params}, request) => {
    if (method === 'Network.requestWillBeSent' && matchesCertificateRequest(params.request, itemId)) {
      certificateRequests.add(params.requestId);
      certificate ??= {error:'1688_CERTIFICATES_PENDING'};
    } else if (method === 'Network.loadingFailed' && certificateRequests.delete(params.requestId)) {
      if (!certificate?.data) certificate = {error:'1688_CERTIFICATES_REQUEST_FAILED'};
    } else if (method === 'Network.loadingFinished' && certificateRequests.delete(params.requestId)) {
      request('Network.getResponseBody', {requestId:params.requestId}).then(({body,base64Encoded}) => {
        if (body.length > 4 * 1024 * 1024) throw fail('1688_CERTIFICATES_TOO_LARGE','Certificate response exceeds the capture limit');
        const data = parseCertificateResponse(base64Encoded ? Buffer.from(body,'base64').toString('utf8') : body, itemId);
        certificate = {data};
      }).catch(error => {
        if (!certificate?.data) certificate = {error:error.code ?? '1688_CERTIFICATES_INVALID_RESPONSE'};
      });
    }
  };
  return withCdpTarget(chrome.replace('http:', 'ws:') + '/devtools/page/' + targetId, onEvent, async request => {
    await request('Network.enable', {maxTotalBufferSize:8 * 1024 * 1024,maxResourceBufferSize:4 * 1024 * 1024});
    const navigation = await request('Page.navigate', {url:url.href});
    if (navigation.errorText) throw fail('1688_NAVIGATION_FAILED', 'The ecommerce Chrome could not open the 1688 offer');
    const expression = '(' + readOfferMediaPage.toString() + ')(' + JSON.stringify(itemId) + ')';
    const deadline = Date.now() + 18000;
    let certificateDeadline;
    let latest;
    do {
      const response = await request('Runtime.evaluate', {expression,returnByValue:true});
      const state = response.result?.value;
      if (state?.issue) throw fail(...issues[state.issue]);
      if (state) {
        latest = state;
        certificateDeadline ??= Date.now() + 5000;
        if (state.description !== undefined) {
          const report = normalizeOfferMedia(state, certificate);
          if (['captured','absent'].includes(report.coverage.mainVideos.status) &&
              (certificate?.data || Date.now() >= certificateDeadline && !certificateRequests.size)) return report;
        }
      }
      await pause(400);
    } while (Date.now() < deadline);
    return latest ? normalizeOfferMedia(latest, certificate) : null;
  });
}

async function connectChrome() {
  try {
    const response = await fetch(chrome + '/json/version', {redirect:'error',signal:AbortSignal.timeout(3000)});
    if (!response.ok) throw new Error();
    const info = await response.json();
    if (!/^ws:\/\/127\.0\.0\.1:9223\/devtools\/browser\/[\da-f-]+$/i.test(info.webSocketDebuggerUrl) ||
        !/^Chrome\//.test(info.Browser)) throw new Error();
    return info.webSocketDebuggerUrl;
  } catch {
    throw fail('ECOMMERCE_CHROME_UNAVAILABLE', 'Start the ecommerce Chrome on loopback port 9223');
  }
}

async function readChromeOffer(offer) {
  const endpoint = await connectChrome();
  return withCdpTarget(endpoint, () => {}, async request => {
    const {targetId} = await request('Target.createTarget', {url:'about:blank',background:true});
    let media;
    try {
      media = await capture(targetId, offer);
    } finally {
      try {
        await request('Target.closeTarget', {targetId});
      } catch {
        // The browser or user may already have closed the target.
      }
      const deadline = Date.now() + 3000;
      let closed;
      do {
        const {targetInfos:remaining} = await request('Target.getTargets');
        closed = remaining.every(target => target.targetId !== targetId);
        if (!closed) await pause(100);
      } while (!closed && Date.now() < deadline);
      if (!closed) throw fail('1688_TAB_CLOSE_UNCONFIRMED', 'Check the temporary background offer tab before retrying', {executed:true});
    }
    if (!media) throw fail('1688_OFFER_STATE_UNAVAILABLE', 'The 1688 offer did not expose recognizable product media');
    return {media, source:'background-tab', cleanup:'closed'};
  });
}

export async function collectOfferMedia(options) {
  const offer = offerMediaOptions(options);
  const output = path.resolve(options.out ?? '1688-' + offer.itemId + '.json');
  if (exists(output)) throw fail('OUTPUT_EXISTS', 'Use a new JSON report path');
  const {media, source, cleanup} = await readChromeOffer(offer);
  const status = Object.values(media.coverage).every(entry => ['captured','absent'].includes(entry.status))
    && media.mainImages.length ? 'completed' : 'partial';
  const report = {
    ok:true, schemaVersion:1, operationId:randomUUID(), status, itemId:offer.itemId,
    url:offer.url.origin + offer.url.pathname, source, transport:'ecommerce-chrome-cdp', cleanup, ...media,
  };
  writeNew(output, report);
  return {ok:true, schemaVersion:report.schemaVersion, operationId:report.operationId, itemId:report.itemId,
    status:report.status, source, cleanup, coverage:report.coverage, output};
}

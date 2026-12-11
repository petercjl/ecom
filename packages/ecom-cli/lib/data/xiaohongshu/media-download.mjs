import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fail} from '../../common.mjs';

const cdn = /(^|\.)xhscdn\.com$/;
const limits = {image:20 * 1024 * 1024, video:128 * 1024 * 1024};

function assetType(bytes, kind) {
  const starts = hex => bytes.subarray(0, hex.length / 2).equals(Buffer.from(hex, 'hex'));
  const brand = bytes.toString('ascii', 8, 12);
  if (kind === 'video') return bytes.toString('ascii', 4, 8) === 'ftyp' ? 'mp4' : null;
  if (starts('ffd8ff')) return 'jpg';
  if (starts('89504e470d0a1a0a')) return 'png';
  if (/^GIF8[79]a/.test(bytes.toString('ascii', 0, 6))) return 'gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && brand === 'WEBP') return 'webp';
  if (bytes.toString('ascii', 4, 8) === 'ftyp' && /^avi[fs]$/.test(brand)) return 'avif';
  return null;
}

async function fetchAsset(asset, directory, fetchAssetUrl) {
  let url;
  try { url = new URL(asset.url); } catch {}
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password || !cdn.test(url.hostname)) {
    throw fail('XHS_MEDIA_URL_UNAVAILABLE','No direct Xiaohongshu CDN resource was observed for this asset');
  }
  const response = await fetchAssetUrl(url, {redirect:'error',signal:AbortSignal.timeout(45000)});
  const expected = Number(response.headers.get('content-length') ?? 0);
  const limit = limits[asset.kind];
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw fail('XHS_MEDIA_HTTP_ERROR','CDN did not return a complete resource');
  }
  if (expected > limit) {
    await response.body.cancel();
    throw fail('XHS_MEDIA_TOO_LARGE','Media exceeded the transfer size limit');
  }
  const temp = path.join(directory, asset.role + '-' + asset.index + '.download');
  const file = await fs.open(temp, 'wx', 0o600);
  try {
    const hash = createHash('sha256');
    let bytes = 0;
    let signature = Buffer.alloc(0);
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > limit) throw fail('XHS_MEDIA_TOO_LARGE','Media exceeded the transfer size limit');
      if (signature.length < 32) signature = Buffer.concat([signature,Buffer.from(chunk.subarray(0,32-signature.length))]);
      hash.update(chunk);
      await file.writeFile(chunk);
    }
    const extension = assetType(signature, asset.kind);
    if (!extension || (expected && bytes !== expected)) {
      throw fail('XHS_MEDIA_INVALID_CONTENT','CDN content was incomplete or did not match the requested media type');
    }
    const name = `${asset.role}-${String(asset.index).padStart(2, '0')}.${extension}`;
    await file.close();
    await fs.copyFile(temp, path.join(directory, name), fs.constants.COPYFILE_EXCL);
    return {status:'downloaded',path:path.basename(directory) + '/' + name,bytes,sha256:hash.digest('hex')};
  } finally {
    await file.close();
    await fs.unlink(temp);
  }
}

export async function downloadObservedMedia(note, directory, fetchAssetUrl = fetch) {
  await fs.mkdir(directory, {mode:0o700});
  const coverUrl = note.coverUrl ?? note.images[0]?.url ?? null;
  const assets = note.type === 'video' ? [
    {kind:'image',role:'cover',index:1,urls:note.images[0]?.urls ?? [coverUrl]},
    {kind:'video',role:'video',index:1,urls:note.video?.urls ?? [note.video?.url ?? null]},
  ] : note.images.flatMap(({index,url,urls,motionUrls}) => [
    {kind:'image',role:'image',index,urls:urls ?? [url]},
    ...(motionUrls ? [{kind:'video',role:'motion',index,urls:motionUrls}] : []),
  ]);
  const files = [];
  for (const {urls, ...asset} of assets) {
    let receipt;
    let code = 'XHS_MEDIA_URL_UNAVAILABLE';
    for (const url of urls.slice(0,8)) {
      try {
        receipt = await fetchAsset({...asset,url}, directory, fetchAssetUrl);
        break;
      } catch (error) {
        code = /^XHS_MEDIA_/.test(error.code ?? '') ? error.code : 'XHS_MEDIA_TRANSFER_FAILED';
      }
    }
    files.push({...asset,...(receipt ?? {status:'failed',code})});
  }
  return {scope:'observed',complete:files.length > 0 && files.every(file => file.status === 'downloaded'),
    directory:path.basename(directory),files};
}

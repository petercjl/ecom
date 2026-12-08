import fs from 'node:fs';
import path from 'node:path';
import {createHash, createPublicKey, verify} from 'node:crypto';
import {spawn} from 'node:child_process';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {fail} from '../common.mjs';

const registry = 'https://registry.npmjs.org';
const sha256 = /^[a-f0-9]{64}$/;
const sri = /^sha512-[A-Za-z0-9+/]{86}==$/;
const stableVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
export const macReleaseKey = 'ahd1tamE/aHprv7mYpYLjW2p/4AKHKqb3mwjD2GL4FI=';
const macSignedFields = [
  'schemaVersion', 'updateProtocol', 'packageName', 'version', 'channel',
  'platform', 'arch', 'bundleId', 'appName', 'signing', 'notarized',
  'updatePublicKey', 'sourceRevision', 'archive', 'archiveSha256', 'archiveBytes',
];

function valid(condition, message) {
  if (!condition) throw fail('BROWSER_PAYLOAD_INVALID', message);
}

export async function sha256File(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function registryResponse(url, fetchImpl, timeout) {
  try {
    const response = await fetchImpl(url, {
      redirect:'error', credentials:'omit', signal:AbortSignal.timeout(timeout),
    });
    if (response.ok && response.body) return response;
    await response.body?.cancel();
    throw fail('BROWSER_REGISTRY_UNAVAILABLE', 'The public npm browser artifact is unavailable',
      {httpStatus:response.status});
  } catch (error) {
    if (error.code === 'BROWSER_REGISTRY_UNAVAILABLE') throw error;
    throw fail('BROWSER_REGISTRY_UNAVAILABLE', 'Could not reach the public npm browser registry');
  }
}

async function npmMetadata(packageName, fetchImpl) {
  const response = await registryResponse(registry+'/'+encodeURIComponent(packageName)+'/latest',fetchImpl,30000);
  let info;
  try { info = await response.json(); }
  catch { throw fail('BROWSER_REGISTRY_UNAVAILABLE','Could not read the npm browser version'); }
  valid(info?.name === packageName && typeof info.version === 'string' &&
    stableVersion.test(info.version) && sri.test(info.dist?.integrity), 'Invalid npm stable browser metadata');
  return info;
}

async function downloadPackage(work, packageName, version, integrity, limit, fetchImpl, recorded = {}) {
  const unscoped = packageName.split('/')[1];
  const url = registry+'/'+packageName+'/-/'+unscoped+'-'+version+'.tgz';
  const response = await registryResponse(url,fetchImpl,240000);
  const archive = path.join(work,'payload.tgz');
  const sha512 = createHash('sha512');
  let bytes = 0;
  await pipeline(Readable.fromWeb(response.body), new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (bytes > limit) return callback(fail('BROWSER_PAYLOAD_INVALID','Browser package exceeds its allowed size'));
      sha512.update(chunk);
      callback(null,chunk);
    },
  }), fs.createWriteStream(archive,{flags:'wx',mode:0o600}));
  valid(bytes > 0 && 'sha512-'+sha512.digest('base64') === integrity,'Browser package integrity mismatch');
  if (recorded.tarballBytes !== undefined) {
    valid(bytes === recorded.tarballBytes && await sha256File(archive) === recorded.tarballSha256,
      'Windows part tarball checksum or length mismatch');
  }
  return archive;
}

function tarCommand(tar, args, destination, limit = 4_000_000) {
  return new Promise((resolve,reject) => {
    const child = spawn(tar,args,{stdio:['ignore','pipe','ignore'],windowsHide:true});
    const done = new Promise((finish,failed) => {
      child.once('error',failed);
      child.once('close',code=>code === 0 ? finish() : failed(new Error('tar failed')));
    });
    const chunks = [];
    let bytes = 0;
    const output = destination
      ? pipeline(child.stdout,new Transform({
        transform(chunk,encoding,callback) {
          bytes += chunk.length;
          if (bytes > limit) return callback(new Error('Archive member is too large'));
          callback(null,chunk);
        },
      }),fs.createWriteStream(destination,{flags:'wx',mode:0o600}))
      : (async () => {
        for await (const chunk of child.stdout) {
          bytes += chunk.length;
          if (bytes > limit) throw new Error('Unexpected archive output size');
          chunks.push(chunk);
        }
      })();
    Promise.all([done,output]).then(()=>resolve(Buffer.concat(chunks).toString('utf8')),()=>{
      child.kill();
      reject(fail('BROWSER_PAYLOAD_INVALID','Could not safely inspect or read the browser archive'));
    });
  });
}

async function npmArchive(tar, archive, names, packageName, version) {
  const command = args=>tarCommand(tar,[...args,archive]);
  const files = (await command(['-tzf'])).trim().split(/\r?\n/).sort();
  const expected = ['package.json','LICENSE',...names].map(name=>'package/'+name).sort();
  valid(JSON.stringify(files) === JSON.stringify(expected),'Unexpected browser package archive contents');
  const listing = (await command(['-tvzf'])).trim().split(/\r?\n/);
  valid(listing.length === files.length && listing.every(line=>line.startsWith('-')),
    'Browser package must contain only regular files');
  const read = (name, output, limit) => tarCommand(tar,['-xOzf',archive,'package/'+name],output,limit);
  const json = async name => {
    try { return JSON.parse(await read(name)); }
    catch { throw fail('BROWSER_PAYLOAD_INVALID','Invalid browser package JSON'); }
  };
  const npm = await json('package.json');
  valid(npm?.name === packageName && npm.version === version && !npm.scripts,
    'Unexpected browser package identity');
  return {read,json};
}

function validateManifest(manifest, target, version) {
  valid(manifest?.schemaVersion === 1 && manifest.updateProtocol === 1 &&
    manifest.packageName === target.packageName && manifest.version === version &&
    manifest.channel === 'latest' && manifest.platform === target.platform && manifest.arch === target.arch &&
    /^[a-f0-9]{40}$/.test(manifest.sourceRevision) && sha256.test(manifest.archiveSha256) &&
    Number.isSafeInteger(manifest.archiveBytes) && manifest.archiveBytes > 0 && manifest.archiveBytes <= 390_000_000,
  'Invalid native browser release identity');
}

export function verifyMacManifest(manifest, key = macReleaseKey) {
  valid(manifest.appName === 'Ecom.app' && manifest.bundleId === 'app.ecom.browser' &&
    manifest.archive === 'Ecom.tar.xz' &&
    (manifest.signing === 'ad-hoc' && manifest.notarized === false ||
     manifest.signing === 'developer-id' && manifest.notarized === true) &&
    manifest.updatePublicKey === key && /^[A-Za-z0-9+/]{86}==$/.test(manifest.releaseSignature),
  'Invalid signed Ecom application manifest');
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(key,'base64')]);
  const publicKey = createPublicKey({type:'spki',format:'der',key:der});
  const payload = Buffer.from(['Ecom macOS update v1',...macSignedFields.map(field=>String(manifest[field]))].join('\0'));
  valid(verify(null,payload,publicKey,Buffer.from(manifest.releaseSignature,'base64')),
    'macOS browser release signature verification failed');
}

export function validateWindowsManifest(manifest) {
  valid(manifest.appName === 'Ecom.exe' && manifest.archive === 'EcomSetup.exe' &&
    manifest.signing === 'unsigned' && manifest.payloadFormat === 'npm-parts-v1' &&
    [manifest.exeSha256,manifest.frameworkSha256,manifest.updaterSha256].every(value=>sha256.test(value)) &&
    Array.isArray(manifest.parts) && manifest.parts.length > 0 && manifest.parts.length <= 8,
  'Invalid Windows browser installer manifest');
  let size = 0;
  for (const [index, part] of manifest.parts.entries()) {
    valid(part?.index === index && part.version === manifest.version+'-payload.'+index &&
      Number.isSafeInteger(part.bytes) && part.bytes > 0 && part.bytes <= 50_000_000 &&
      Number.isSafeInteger(part.tarballBytes) && part.tarballBytes > 0 && part.tarballBytes <= 70_000_000 &&
      sha256.test(part.sha256) && sha256.test(part.tarballSha256) && sri.test(part.integrity),
    'Invalid immutable Windows browser part');
    size += part.bytes;
  }
  valid(size === manifest.archiveBytes,'Windows browser part lengths do not match its installer');
}

async function reassembleWindows(work, target, manifest, fetchImpl, destination) {
  validateWindowsManifest(manifest);
  const handle = await fs.promises.open(destination,'wx',0o600);
  try {
    for (const part of manifest.parts) {
      const partWork = await fs.promises.mkdtemp(path.join(work,'part-'));
      try {
        const archive = await downloadPackage(partWork,target.packageName,part.version,part.integrity,
          part.tarballBytes,fetchImpl,part);
        const files = await npmArchive(target.tar,archive,['part.json','EcomSetup.part'],target.packageName,part.version);
        const info = await files.json('part.json');
        valid(info?.schemaVersion === 1 && info.version === manifest.version && info.index === part.index &&
          info.bytes === part.bytes && info.sha256 === part.sha256,'Windows browser part descriptor mismatch');
        const file = path.join(partWork,'part');
        await files.read('EcomSetup.part',file,part.bytes);
        valid(fs.statSync(file).size === part.bytes && await sha256File(file) === part.sha256,
          'Windows browser part checksum or length mismatch');
        await handle.appendFile(await fs.promises.readFile(file));
      } finally {
        await fs.promises.rm(partWork,{recursive:true,force:true});
      }
    }
  } finally {
    await handle.close();
  }
}

export async function acquireBrowserPayload(work, target, fetchImpl = fetch) {
  const info = await npmMetadata(target.packageName,fetchImpl);
  const mac = target.platform === 'darwin';
  const archive = await downloadPackage(work,target.packageName,info.version,info.dist.integrity,
    mac ? 390_000_000 : 1_000_000,fetchImpl);
  const files = await npmArchive(target.tar,archive,mac ? ['artifact.json','Ecom.tar.xz'] : ['artifact.json'],
    target.packageName,info.version);
  const manifest = await files.json('artifact.json');
  validateManifest(manifest,target,info.version);
  const file = path.join(work,mac ? 'Ecom.tar.xz' : 'EcomSetup.exe');
  if (mac) {
    verifyMacManifest(manifest);
    await files.read('Ecom.tar.xz',file,manifest.archiveBytes);
  } else {
    await reassembleWindows(work,target,manifest,fetchImpl,file);
  }
  valid(fs.statSync(file).size === manifest.archiveBytes && await sha256File(file) === manifest.archiveSha256,
    'Native browser payload checksum or length mismatch');
  return {file,manifest};
}

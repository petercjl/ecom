import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {main,parse} from '../lib/cli.mjs';
import {browserTarget,installBrowser} from '../lib/browser/install.mjs';
import {acquireBrowserPayload,macReleaseKey,verifyMacManifest} from '../lib/browser/install-payload.mjs';

function temporaryDirectory(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(),'ecom-browser-install-test-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  return folder;
}

test('browser install is discoverable and requires explicit authorization', async () => {
  const help = await main(['browser','install','--help','--json']);
  assert.equal(help.options['--yes'].required,true);
  await assert.rejects(main(['browser','install','--json']),{code:'INVALID_ARGUMENT'});
  assert.throws(()=>parse(['browser','install','--yes','--version','1.2.3']),{code:'INVALID_ARGUMENT'});
  assert.throws(()=>browserTarget('linux','x64'),{code:'PLATFORM_UNSUPPORTED'});
  assert.throws(()=>browserTarget('darwin','x64'),{code:'PLATFORM_UNSUPPORTED'});
});

test('existing browser and occupied destinations are preserved', async t => {
  const folder = temporaryDirectory(t);
  const location = path.join(folder,'Ecom.app');
  const target = {platform:'darwin',arch:'arm64',packageName:'pkg',paths:[location]};
  const fixture = {browserTarget:()=>target,acquireBrowserPayload:()=>assert.fail('unexpected download')};
  fs.mkdirSync(location);
  await assert.rejects(installBrowser({yes:true},fixture),{code:'BROWSER_INSTALL_DESTINATION_OCCUPIED'});
  const executable = path.join(location,'Contents','MacOS','Ecom');
  fs.mkdirSync(path.dirname(executable),{recursive:true});
  fs.writeFileSync(executable,'existing',{flag:'wx'});
  const result = await installBrowser({yes:true},fixture);
  assert.equal(result.status,'already-installed');
  assert.equal(result.changed,false);
  assert.equal(fs.readFileSync(executable,'utf8'),'existing');
});

test('first install distinguishes successful activation from pending operating-system prompts', async t => {
  const folder = temporaryDirectory(t);
  const location = path.join(folder,'Ecom.app');
  const target = {platform:'darwin',arch:'arm64',packageName:'pkg',paths:[location]};
  const calls = [];
  const fixture = {
    temporary:folder,
    browserTarget:()=>target,
    acquireBrowserPayload:async ()=>{calls.push('download'); return {manifest:{version:'1.2.3'}};},
    installPayload:async (_target,_payload,destination)=>{assert.equal(destination,location);calls.push('install');},
    launchBrowser:async ()=>calls.push('launch'),
    verifyConnection:async ()=>{calls.push('connect');return {id:'native-instance'};},
  };
  const ready = await installBrowser({yes:true},fixture);
  assert.deepEqual(calls,['download','install','launch','connect']);
  assert.equal(ready.status,'installed-ready');
  assert.deepEqual(ready.instance,{id:'native-instance'});
  const pending = await installBrowser({yes:true},{...fixture,launchBrowser:async()=>{throw Error('prompt');}});
  assert.equal(pending.status,'installed-launch-pending');
  assert.equal(pending.version,'1.2.3');
  assert.equal(pending.connectionVerified,false);
  assert.ok(pending.recovery.action);
});

test('macOS installer accepts the native release signature and rejects changed signed fields', () => {
  const record = {
    schemaVersion:1,updateProtocol:1,packageName:'@lumyne/ecom-macos-arm64',version:'0.1.22',
    channel:'latest',platform:'darwin',arch:'arm64',bundleId:'app.ecom.browser',appName:'Ecom.app',
    signing:'ad-hoc',notarized:false,updatePublicKey:macReleaseKey,
    sourceRevision:'394e1035615e6d916053a9a90d2e9608f1bed838',archive:'Ecom.tar.xz',
    archiveSha256:'a5cbb6ba406e36eaf346754ffa2fa9fa4598b57c57508f028067a45d04846277',archiveBytes:132804620,
    releaseSignature:'qp8ur+vQoAOcHhr9sK3CwHhXofrxo7oJNAkRw39Nz+Qrn0wuul15fC6cAysrnwlk7xQnMxUElvf3OZFQmuUCAA==',
  };
  assert.doesNotThrow(()=>verifyMacManifest(record));
  const {privateKey,publicKey} = generateKeyPairSync('ed25519');
  const fixtureKey = publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64');
  const formal = {...record,signing:'developer-id',notarized:true,updatePublicKey:fixtureKey};
  const body = ['Ecom macOS update v1',formal.schemaVersion,formal.updateProtocol,formal.packageName,
    formal.version,formal.channel,formal.platform,formal.arch,formal.bundleId,formal.appName,formal.signing,
    formal.notarized,formal.updatePublicKey,formal.sourceRevision,formal.archive,formal.archiveSha256,formal.archiveBytes];
  formal.releaseSignature = sign(null,Buffer.from(body.join('\0')),privateKey).toString('base64');
  assert.doesNotThrow(()=>verifyMacManifest(formal,fixtureKey));
  assert.throws(()=>verifyMacManifest({...formal,notarized:false},fixtureKey),{code:'BROWSER_PAYLOAD_INVALID'});
  assert.throws(()=>verifyMacManifest({...formal,signing:'ad-hoc',notarized:false},fixtureKey),{code:'BROWSER_PAYLOAD_INVALID'});
  assert.throws(()=>verifyMacManifest({...record,archiveBytes:record.archiveBytes+1}),{code:'BROWSER_PAYLOAD_INVALID'});
});

function hashes(bytes) {
  return {
    sha256:createHash('sha256').update(bytes).digest('hex'),
    integrity:'sha512-'+createHash('sha512').update(bytes).digest('base64'),
  };
}

function npmFixture(work, version, files) {
  const directory = fs.mkdtempSync(path.join(work,'npm-'));
  const contents = path.join(directory,'package');
  fs.mkdirSync(contents);
  const packageName = '@lumyne/ecom-windows-x64';
  const entries = {'package.json':JSON.stringify({name:packageName,version}),LICENSE:'fixture',...files};
  for (const [name,value] of Object.entries(entries)) fs.writeFileSync(path.join(contents,name),value,{flag:'wx'});
  const archive = path.join(directory,'fixture.tgz');
  execFileSync('tar',['-czf',archive,'-C',directory,...Object.keys(entries).map(name=>'package/'+name)]);
  return fs.readFileSync(archive);
}

test('Windows npm parts are checked and reassembled in the manifest order', async t => {
  const fixture = temporaryDirectory(t);
  const version = '1.2.3', packageName = '@lumyne/ecom-windows-x64';
  const target = {platform:'win32',arch:'x64',packageName,tar:'tar'};
  const chunks = [Buffer.from('MZ-first'),Buffer.from('second')];
  const installer = Buffer.concat(chunks);
  const archives = [];
  const parts = chunks.map((bytes,index)=>{
    const checksum = hashes(bytes).sha256;
    const info = {schemaVersion:1,version,index,bytes:bytes.length,sha256:checksum};
    const partVersion = version+'-payload.'+index;
    const data = npmFixture(fixture,partVersion,{'part.json':JSON.stringify(info),'EcomSetup.part':bytes});
    archives.push(data);
    const {sha256:tarballSha256,integrity} = hashes(data);
    return {...info,version:partVersion,tarballSha256,integrity,tarballBytes:data.length};
  });
  const archiveSha256 = hashes(installer).sha256;
  const manifest = {schemaVersion:1,updateProtocol:1,version,packageName,channel:'latest',
    platform:'win32',arch:'x64',sourceRevision:'1'.repeat(40),appName:'Ecom.exe',
    archive:'EcomSetup.exe',archiveSha256,archiveBytes:installer.length,signing:'unsigned',
    payloadFormat:'npm-parts-v1',parts,exeSha256:archiveSha256,frameworkSha256:archiveSha256,updaterSha256:archiveSha256};
  const mainArchive = npmFixture(fixture,version,{'artifact.json':JSON.stringify(manifest)});
  const requested = [];
  const fetch = async (url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    requested.push(url);
    const partIndex = url.match(/-payload\.(\d+)\.tgz$/);
    if (partIndex) return new Response(archives[Number(partIndex[1])]);
    return url.endsWith('/latest')
      ? Response.json({name:packageName,version,dist:{integrity:hashes(mainArchive).integrity}})
      : new Response(mainArchive);
  };
  const result = await acquireBrowserPayload(temporaryDirectory(t),target,fetch);
  assert.deepEqual(fs.readFileSync(result.file),installer);
  assert.deepEqual(requested.map(url=>new URL(url).hostname),Array(4).fill('registry.npmjs.org'));
  archives[0] = Buffer.from('corrupted');
  await assert.rejects(acquireBrowserPayload(temporaryDirectory(t),target,fetch),{code:'BROWSER_PAYLOAD_INVALID'});
});

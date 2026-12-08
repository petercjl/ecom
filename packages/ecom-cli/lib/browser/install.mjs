import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFile, spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as pause} from 'node:timers/promises';
import {exists,fail} from '../common.mjs';
import {discover,readMailbox} from './session.mjs';
import {acquireBrowserPayload,macReleaseKey,sha256File} from './install-payload.mjs';

const run = promisify(execFile);
const quiet = {windowsHide:true,timeout:60000,maxBuffer:4_000_000};
const macDeveloperID = 'anchor apple generic and certificate leaf[subject.OU] = "7HP2DK4V7U" and ' +
  'certificate leaf[field.1.2.840.113635.100.6.1.13] exists';
const nativeVersion = /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/;

function windowsPowerShell(script, environment, timeout) {
  const powerShell = path.join(process.env.SystemRoot ?? 'C:\\Windows',
    'System32','WindowsPowerShell','v1.0','powershell.exe');
  const command = '$ErrorActionPreference = "Stop"; '+script;
  return run(powerShell,['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(command,'utf16le').toString('base64')], {
    ...quiet,timeout,env:{...process.env,...environment},
  });
}

export function browserTarget(platform = process.platform, arch = process.arch) {
  if (platform === 'darwin' && arch === 'arm64') {
    const parents = ['/Applications',path.join(os.homedir(),'Applications')];
    return {platform,arch,packageName:'@lumyne/ecom-macos-arm64',tar:'/usr/bin/tar',
      paths:parents.map(parent=>path.join(parent,'Ecom.app'))};
  }
  if (platform === 'win32' && arch === 'x64' && path.isAbsolute(process.env.LOCALAPPDATA ?? '')) {
    const local = path.join(process.env.LOCALAPPDATA,'Ecom','Application');
    const system = [process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(value=>value && path.isAbsolute(value));
    return {platform,arch,packageName:'@lumyne/ecom-windows-x64',
      tar:path.join(process.env.SystemRoot ?? 'C:\\Windows','System32','tar.exe'),
      paths:[local,...system.map(parent=>path.join(parent,'Ecom','Application'))]};
  }
  throw fail('PLATFORM_UNSUPPORTED','First installation supports Apple Silicon macOS and Windows x64 with a local desktop user');
}

function applicationExecutable(target, location) {
  return path.join(location,...(target.platform === 'darwin' ? ['Contents','MacOS','Ecom'] : ['Ecom.exe']));
}

function existingInstallation(target) {
  return target.paths.find(exists);
}

function chooseMacDestination(target) {
  const primary = target.paths[0];
  const directory = path.dirname(primary);
  try { fs.accessSync(directory,fs.constants.W_OK); return primary; }
  catch { return target.paths[1]; }
}

async function validateMacBundle(bundle, manifest) {
  const root = fs.realpathSync(bundle);
  if (fs.lstatSync(bundle).isSymbolicLink()) throw new Error('Invalid application root');
  for (const entry of fs.readdirSync(root,{recursive:true})) {
    const item = path.join(root,entry);
    const stat = fs.lstatSync(item);
    if (stat.isSymbolicLink() && !fs.realpathSync(item).startsWith(root+path.sep)) {
      throw new Error('Application symlink leaves the verified bundle');
    }
    if (!stat.isSymbolicLink() && !stat.isDirectory() && !stat.isFile()) {
      throw new Error('Unsupported application bundle entry');
    }
  }
  const executable = path.join(root,'Contents','MacOS','Ecom');
  const binary = await fs.promises.open(executable,'r');
  const header = Buffer.alloc(8);
  try { await binary.read(header,0,header.length,0); }
  finally { await binary.close(); }
  const plistFile = path.join(root,'Contents','Info.plist');
  const {stdout} = await run('/usr/bin/plutil',['-convert','json','-o','-','--',plistFile],quiet);
  const info = JSON.parse(stdout);
  if (header.readUInt32LE(0) !== 0xfeedfacf || header.readUInt32LE(4) !== 0x100000c ||
      info.CFBundleIdentifier !== manifest.bundleId || info.EcomReleaseVersion !== manifest.version ||
      info.EcomSourceRevision !== manifest.sourceRevision || info.EcomUpdatePackage !== manifest.packageName ||
      info.EcomUpdateChannel !== 'latest' || info.EcomUpdateProtocol !== 1 ||
      info.EcomUpdatePublicKey !== macReleaseKey || info.EcomUpdateTestSeed === true) {
    throw new Error('Application identity differs from release manifest');
  }
  const formal = manifest.signing === 'developer-id';
  if (formal && (manifest.notarized !== true || info.EcomReleaseSigning !== manifest.signing)) {
    throw new Error('Application signing policy differs from release manifest');
  }
  await run('/usr/bin/codesign',['--verify','--deep','--strict',...(formal ? ['-R='+macDeveloperID] : []),root],quiet);
  if (formal) {
    const ticket = await fs.promises.lstat(path.join(root,'Contents','CodeResources'));
    if (!ticket.isFile() || ticket.size === 0) throw new Error('Missing stapled macOS notarization ticket');
    if (exists('/usr/bin/syspolicy_check')) {
      await run('/usr/bin/syspolicy_check',['distribution',root],quiet);
    }
    const assessment = await run('/usr/sbin/spctl',['--assess','--type','execute','--verbose=4',root],quiet);
    if (!/^source=Notarized Developer ID$/m.test(assessment.stderr)) throw new Error('Invalid Gatekeeper assessment');
  }
}

export async function installMacPayload(target, {file,manifest}, location) {
  const parent = path.dirname(location);
  await fs.promises.mkdir(parent,{recursive:true,mode:0o700});
  const parentStat = await fs.promises.lstat(parent);
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink())
    throw fail('BROWSER_INSTALL_DESTINATION_UNSAFE','The Applications directory is not an ordinary directory');
  const staging = await fs.promises.mkdtemp(path.join(parent,'.ecom-install-'));
  const candidate = path.join(staging,'Ecom.app');
  try {
    try {
      const {stdout} = await run(target.tar,['-tf',file],quiet);
      const entries = stdout.trim().split('\n');
      if (entries.some(entry=>!entry.startsWith('Ecom.app/') || entry.includes('\\') || entry.split('/').includes('..'))) {
        throw new Error('Invalid application archive path');
      }
      await run(target.tar,['-xf',file,'-C',staging,'--no-same-owner'],{...quiet,timeout:180000});
      await validateMacBundle(candidate,manifest);
    } catch {
      throw fail('BROWSER_PAYLOAD_INVALID','The macOS application failed release identity, signature or notarization validation');
    }
    const stamp = Math.floor(Date.now()/1000).toString(16);
    await run('/usr/bin/xattr',['-w','com.apple.quarantine','0081;'+stamp+';Ecom CLI;',candidate],quiet);
    if (existingInstallation(target)) throw fail('BROWSER_ALREADY_INSTALLED','An Ecom installation appeared during setup');
    await run('/bin/mv',['-n',candidate,parent],quiet);
    if (exists(candidate) || !exists(location)) {
      throw fail('BROWSER_ALREADY_INSTALLED','The existing Ecom installation was preserved');
    }
  } finally {
    await fs.promises.rm(staging,{recursive:true,force:true});
  }
}

async function installWindowsPayload(target,{file,manifest},location) {
  await fs.promises.writeFile(file+':Zone.Identifier','[ZoneTransfer]\r\nZoneId=3\r\n',
    {flag:'wx'});
  if (existingInstallation(target)) throw fail('BROWSER_ALREADY_INSTALLED','An Ecom installation appeared during setup');
  try {
    await windowsPowerShell(
      'try { $installer = Start-Process -FilePath $env:ECOM_CLI_INSTALLER -ArgumentList "--do-not-launch-chrome" -Wait -PassThru; exit $installer.ExitCode } catch { exit 125 }',
      {ECOM_CLI_INSTALLER:file},600000);
  } catch (error) {
    const interrupted = Boolean(error.killed);
    throw fail(interrupted?'BROWSER_INSTALL_OUTCOME_UNKNOWN':'BROWSER_INSTALLER_NOT_COMPLETED',
      interrupted?'Windows installer wait expired':'Windows did not complete the installation',
      {executed:interrupted?'unknown':exists(location), recovery:{
        ...(interrupted?{staging:path.dirname(file)}:{}),
        action:'Check the Windows security or installer dialog and whether Ecom is installed before retrying.',
      }});
  }
  try {
    const executable = applicationExecutable(target,location);
    const {stdout} = await windowsPowerShell(
      '(Get-Item -LiteralPath $env:ECOM_CLI_BROWSER).VersionInfo.FileVersion',
      {ECOM_CLI_BROWSER:executable},15000);
    const version = stdout.trim();
    if (!nativeVersion.test(version)) throw new Error('Missing installed file version');
    const versionDir = path.join(location,version);
    const identity = JSON.parse(fs.readFileSync(path.join(versionDir,'ecom-update.json'),'utf8'));
    if (identity.version !== manifest.version || identity.packageName !== manifest.packageName ||
        identity.sourceRevision !== manifest.sourceRevision ||
        await sha256File(executable) !== manifest.exeSha256 ||
        await sha256File(path.join(versionDir,'chrome.dll')) !== manifest.frameworkSha256 ||
        await sha256File(path.join(versionDir,'EcomUpdater.exe')) !== manifest.updaterSha256) {
      throw new Error('Installed browser does not match the verified release');
    }
  } catch {
    throw fail('BROWSER_INSTALLED_IDENTITY_MISMATCH','The Windows installer exited but its installed files could not be verified',
      {executed:true,recovery:{path:location,action:'Inspect the installed Ecom before attempting another installation.'}});
  }
}

async function launchBrowser(target,location) {
  if (target.platform === 'darwin') {
    await run('/usr/bin/open',[location],{...quiet,timeout:15000});
    return;
  }
  const executable = applicationExecutable(target,location);
  await new Promise((resolve,reject) => {
    const child = spawn(executable,[],{detached:true,stdio:'ignore'});
    child.once('error',reject);
    child.once('spawn',()=>{child.unref();resolve();});
  });
}

function isSameExecutable(target, first, second) {
  if (target.platform === 'win32') return first.toLowerCase() === second.toLowerCase();
  return fs.realpathSync(first) === fs.realpathSync(second);
}

async function verifyConnection(target,location) {
  const expected = applicationExecutable(target,location);
  const end = Date.now()+30000;
  do {
    try {
      const connection = discover();
      if (isSameExecutable(target,connection.endpoint.executable,expected)) {
        return (await readMailbox(connection,4000)).instance;
      }
    } catch {}
    await pause(750);
  } while (Date.now()<end);
  return null;
}

export async function installBrowser(options, dependencies = {}) {
  if (!options.yes) throw fail('INVALID_ARGUMENT','Use --yes to authorize first installation of the stable Ecom browser');
  const target = (dependencies.browserTarget ?? browserTarget)();
  const identity = {ok:true,schemaVersion:1,platform:target.platform,arch:target.arch,packageName:target.packageName};
  const previous = existingInstallation(target);
  if (previous) {
    if (!exists(applicationExecutable(target,previous))) {
      throw fail('BROWSER_INSTALL_DESTINATION_OCCUPIED','An existing path blocks first installation',
        {recovery:{path:previous,action:'Inspect the existing path before trying first installation again.'}});
    }
    return {...identity,status:'already-installed',path:previous,changed:false,connectionVerified:false};
  }
  const location = target.platform === 'darwin' ? chooseMacDestination(target) : target.paths[0];
  const temporary = dependencies.temporary ?? os.tmpdir();
  const work = await fs.promises.mkdtemp(path.join(temporary,'ecom-browser-install-'));
  const lock = path.join(temporary,'ecom-browser-install.lock');
  let locked = false;
  let keepForRecovery = false;
  let installed = false;
  try {
    try { await fs.promises.mkdir(lock,{mode:0o700}); locked = true; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      throw fail('BROWSER_INSTALL_IN_PROGRESS','Another first-install operation owns the installation lock',
        {recovery:{lock,action:'Check whether a previous installer is still running before clearing an abandoned lock.'}});
    }
    const payload = await (dependencies.acquireBrowserPayload ?? acquireBrowserPayload)(work,target);
    const install = dependencies.installPayload ?? (target.platform === 'darwin' ? installMacPayload : installWindowsPayload);
    await install(target,payload,location);
    installed = true;
    let instance = null;
    try {
      await (dependencies.launchBrowser ?? launchBrowser)(target,location);
      instance = await (dependencies.verifyConnection ?? verifyConnection)(target,location);
    } catch {}
    return {...identity,status:instance?'installed-ready':'installed-launch-pending',
      version:payload.manifest.version,path:location,changed:true,connectionVerified:Boolean(instance),
      ...(instance?{instance}:{recovery:{action:'Open the installed Ecom, follow any operating-system prompts, then run doctor --json.'}})};
  } catch (error) {
    keepForRecovery = error.code === 'BROWSER_INSTALL_OUTCOME_UNKNOWN';
    if (keepForRecovery) error.recovery.lock = lock;
    if (/^BROWSER_/.test(error.code ?? '')) throw error;
    throw fail('BROWSER_INSTALL_FAILED','Could not complete first installation',
      {executed:installed,recovery:{path:location,action:'Check the Applications directory, write permission, and available disk space.'}});
  } finally {
    if (!keepForRecovery) {
      await fs.promises.rm(work,{recursive:true,force:true}).catch(()=>{});
      if (locked) await fs.promises.rmdir(lock).catch(()=>{});
    }
  }
}

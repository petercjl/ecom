// Build a separate graphical migration DMG from an already verified Ecom app.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { git } from './workspace.mjs';
import { sha256 } from './release-contract.mjs';
import {
  macReleaseIdentity, notarize, runMac, verifyNotarizedApp, verifyNotarizedDmg,
} from './macos-release-signing.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inputs = ['ecom/build-macos-migration.mjs', 'ecom/macos-release-signing.mjs',
  'ecom/updater/EcomUpdater.swift', 'ecom/updater/EcomMigration.swift'];
const application = 'Ecom.app';
const helper = 'Ecom 升级助手.app';

function writeNew(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}

function sign(location, runtime = []) {
  runMac('/usr/bin/codesign', ['--sign', macReleaseIdentity(), '--timestamp', ...runtime, location]);
}

async function withDiskImage(dmg, mount, use) {
  runMac('/usr/bin/hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, dmg]);
  try {
    await use(mount);
  } finally {
    runMac('/usr/bin/hdiutil', ['detach', mount]);
  }
}

async function packageMigration(version, sourceDmg, output) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64' || !/^\d+\.\d+\.\d+$/.test(version ?? '') || !sourceDmg || !output) {
    throw new Error('Usage: node ecom/build-macos-migration.mjs <version> <verified source DMG> <output directory>');
  }
  if (git(root, ['diff', '--name-only', 'HEAD', '--', ...inputs])) throw new Error('Commit the migration build inputs first');
  const release = JSON.parse(git(root, ['show', `HEAD:ecom/releases/macos-arm64/${version}.json`]));
  if (release.signing !== 'developer-id' || release.notarized !== true || release.dmgInstallVerified !== true ||
      release.dmgSha256 !== await sha256(sourceDmg)) throw new Error('Source DMG does not match the verified Ecom release');
  verifyNotarizedDmg(sourceDmg);
  const revision = git(root, ['rev-parse', 'HEAD']);
  const stateFile = path.join(output, 'migration-build.json');
  if (!fs.existsSync(output)) {
    fs.mkdirSync(output, { mode: 0o700 });
    writeNew(stateFile, { version, sourceDmgSha256: release.dmgSha256, revision, jobName: randomUUID() });
  }
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  if (state.version !== version || state.sourceDmgSha256 !== release.dmgSha256 ||
      git(root, ['diff', '--name-only', state.revision, revision, '--', ...inputs])) {
    throw new Error('Resume with the original migration build inputs and source DMG');
  }
  const lock = path.join(output, 'build.lock');
  writeNew(lock, { pid: process.pid });
  try {
    const name = `Ecom-${version}-macos-arm64-migration.dmg`;
    const dmg = path.join(output, name);
    const receiptFile = path.join(output, 'migration-receipt.json');
    if (fs.existsSync(receiptFile)) {
      const receipt = JSON.parse(fs.readFileSync(receiptFile, 'utf8'));
      if (receipt.dmgSha256 !== await sha256(dmg)) throw new Error('Final migration DMG changed');
      verifyNotarizedDmg(dmg);
      return receipt;
    }

    const staging = path.join(output, 'image');
    const stagedApp = path.join(staging, application);
    const stagedHelper = path.join(staging, helper);
    fs.mkdirSync(staging, { recursive: true });
    const sourceMount = fs.mkdtempSync(path.join(output, 'source-mount-'));
    try {
      if (!fs.existsSync(stagedApp)) {
        await withDiskImage(sourceDmg, sourceMount, mount => {
          runMac('/usr/bin/ditto', [path.join(mount, application), stagedApp]);
        });
      }
    } finally {
      fs.rmdirSync(sourceMount);
    }
    verifyNotarizedApp(stagedApp);
    const sourcePlist = JSON.parse(runMac('/usr/bin/plutil', ['-convert', 'json', '-o', '-', path.join(stagedApp, 'Contents/Info.plist')]));
    if (sourcePlist.EcomReleaseVersion !== version || sourcePlist.EcomSourceRevision !== release.sourceRevision) {
      throw new Error('The source application does not match the release record');
    }
    if (!fs.existsSync(stagedHelper)) {
      const temporary = fs.mkdtempSync(path.join(output, 'helper-build-'));
      const temporaryApp = path.join(temporary, helper);
      const contents = path.join(temporaryApp, 'Contents');
      const bin = path.join(contents, 'MacOS');
      const resources = path.join(contents, 'Resources');
      fs.mkdirSync(bin, { recursive: true });
      fs.mkdirSync(resources);
      const plist = path.join(contents, 'Info.plist');
      writeNew(plist, { CFBundleIdentifier: 'app.ecom.browser.migration', CFBundleExecutable: 'EcomMigration',
        CFBundleName: 'Ecom 升级助手', CFBundlePackageType: 'APPL', CFBundleIconFile: 'app.icns',
        CFBundleShortVersionString: version, CFBundleVersion: version, LSMinimumSystemVersion: '13.0',
        EcomMigrationSourceRevision: release.sourceRevision, NSHighResolutionCapable: true });
      runMac('/usr/bin/plutil', ['-convert', 'xml1', plist]);
      fs.copyFileSync(path.join(stagedApp, 'Contents/Resources/app.icns'), path.join(resources, 'app.icns'), fs.constants.COPYFILE_EXCL);
      runMac('/usr/bin/xcrun', ['swiftc', '-swift-version', '5', '-O', '-warnings-as-errors',
        '-parse-as-library', '-D', 'ECOM_REPAIR', '-target', 'arm64-apple-macos13.0',
        ...inputs.slice(2).map(file => path.join(root, file)), '-o', path.join(bin, 'EcomMigration')]);
      sign(temporaryApp, ['--options', 'runtime']);
      fs.renameSync(temporaryApp, stagedHelper);
      fs.rmdirSync(temporary);
    }

    const helperJournal = path.join(output, 'helper-notary');
    const dmgJournal = path.join(output, 'dmg-notary');
    fs.mkdirSync(helperJournal, { recursive: true });
    fs.mkdirSync(dmgJournal, { recursive: true });
    const unique = state.jobName;
    const helperZip = path.join(helperJournal, `EcomMigration-${version}-${unique}.zip`);
    if (!fs.existsSync(helperZip)) {
      const tmp = fs.mkdtempSync(path.join(output, 'zip-'));
      runMac('/usr/bin/ditto', ['-c', '-k', '--keepParent', stagedHelper, path.join(tmp, 'upload.zip')]);
      fs.renameSync(path.join(tmp, 'upload.zip'), helperZip);
      fs.rmdirSync(tmp);
    }
    const helperNotary = await notarize(helperZip, helperJournal);
    runMac('/usr/bin/xcrun', ['stapler', 'staple', stagedHelper]);
    verifyNotarizedApp(stagedHelper);

    const applications = path.join(staging, 'Applications');
    if (!fs.existsSync(applications)) fs.symlinkSync('/Applications', applications);
    const upload = path.join(dmgJournal, `EcomMigration-${version}-${unique}.dmg`);
    if (!fs.existsSync(upload)) {
      const tmp = fs.mkdtempSync(path.join(output, 'dmg-'));
      const raw = path.join(tmp, 'upload.dmg');
      runMac('/usr/bin/hdiutil', ['create', '-volname', 'Ecom 升级', '-srcfolder', staging, '-format', 'UDZO', raw]);
      sign(raw);
      fs.renameSync(raw, upload);
      fs.rmdirSync(tmp);
    }
    const dmgNotary = await notarize(upload, dmgJournal);
    if (!fs.existsSync(dmg)) fs.copyFileSync(upload, dmg, fs.constants.COPYFILE_EXCL);
    runMac('/usr/bin/xcrun', ['stapler', 'staple', dmg]);
    verifyNotarizedDmg(dmg);
    const finalMount = fs.mkdtempSync(path.join(output, 'verify-mount-'));
    try {
      await withDiskImage(dmg, finalMount, mount => {
        verifyNotarizedApp(path.join(mount, application));
        verifyNotarizedApp(path.join(mount, helper));
      });
    } finally {
      fs.rmdirSync(finalMount);
    }
    const receipt = { ...state, browserSourceRevision: release.sourceRevision, dmg,
      dmgSha256: await sha256(dmg), helperNotary, dmgNotary, verified: true, published: false };
    writeNew(receiptFile, receipt);
    return receipt;
  } finally {
    fs.unlinkSync(lock);
  }
}

const [version, sourceDmg, output] = process.argv.slice(2);
packageMigration(version, sourceDmg, output && path.resolve(output)).then(result => console.log(JSON.stringify(result)))
  .catch(error => { console.error(error.message); process.exitCode = 1; });

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { validateRelease, payloadPackage, sha256, verifyReleaseSignature } from './release-contract.mjs';
import { git } from './workspace.mjs';
import { runMac, verifyNotarizedApp, verifyNotarizedDmg } from './macos-release-signing.mjs';
import { validateDevValidation, verifyDevValidation, publicationOnly } from './publication-evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function validatePublication(record, config, tag = 'latest') {
  validateRelease(config);
  validateDevValidation(record);
  if (record.version !== config.version || record.packageName !== config.packageName ||
      record.platform !== config.platform || record.arch !== config.arch ||
      !['latest', 'next'].includes(tag) || record.updaterSelfTest !== true || record.codesignVerified !== true ||
      !/^[a-f0-9]{40}$/.test(record.sourceRevision) || !/^[a-f0-9]{64}$/.test(record.tarballSha256) ||
      !/^docs\/ecom\/release-evidence\/[a-zA-Z0-9._-]+\.md$/.test(record.evidencePath)) throw new Error('Native release evidence is incomplete');
  if (config.signing === 'developer-id') {
    const accepted = proof => proof?.status === 'Accepted' &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(proof.id) &&
      /^[a-f0-9]{64}$/.test(proof.sha256);
    if (record.signing !== config.signing || record.notarized !== true || record.npmInstallVerified !== true ||
        (record.legacyMigrationVerified !== true && record.updateRoundTripVerified !== true) ||
        !accepted(record.appNotary) ||
        (record.dmg !== undefined && (!accepted(record.dmgNotary) || record.dmgInstallVerified !== true ||
                                     !/^[a-f0-9]{64}$/.test(record.dmgSha256)))) {
      throw new Error('Developer ID release is missing Apple notarization or final installation evidence');
    }
  }
  return record;
}
export async function verifyPayload(repositoryRoot, version, tgz, tag = 'latest', dmg) {
  const root = repositoryRoot;
  const config = validateRelease(JSON.parse(fs.readFileSync(path.join(root, 'ecom/release-config.json'), 'utf8')));
  if (version !== config.version) throw new Error('Release input must match the committed version');
  const descriptor = JSON.parse(fs.readFileSync(path.join(root, 'ecom/distribution/package.json'), 'utf8'));
  if (JSON.stringify(descriptor) !== JSON.stringify(payloadPackage(config))) throw new Error('Distribution descriptor differs from release config');
  const recordPath = path.join(root, 'ecom/releases/macos-arm64', version + '.json');
  if (!fs.existsSync(recordPath)) throw new Error('Native release record is missing; complete Dev validation and platform packaging before publishing');
  const record = validatePublication(JSON.parse(fs.readFileSync(recordPath, 'utf8')), config, tag);
  git(root, ['cat-file', '-e', record.sourceRevision + '^{commit}']);
  const evidence = git(root, ['show', 'HEAD:' + record.evidencePath]);
  if (!evidence.includes(record.sourceRevision)) throw new Error('Evidence does not identify the native build source');
  // Unknown application or recipe changes select a new build rather than reuse.
  const changes = git(root, ['diff', '--name-only', record.sourceRevision, 'HEAD']).split('\n').filter(Boolean);
  if (changes.some(file => !publicationOnly(file, config.platform))) throw new Error('Native inputs changed after the verified artifact; build again');
  verifyDevValidation(root, record);
  if (dmg) {
    if (config.signing !== 'developer-id' || record.dmg !== path.basename(dmg) ||
        record.dmgSha256 !== await sha256(dmg) || !tgz) throw new Error('DMG differs from the verified formal release');
    verifyNotarizedDmg(dmg);
  }
  if (!tgz) return { ok: true, version, record, artifactVerified: false };
  if (fs.statSync(tgz).size > 390_000_000) throw new Error('Payload exceeds npm CLI publication size budget');
  if (await sha256(tgz) !== record.tarballSha256) throw new Error('Payload differs from the committed artifact');
  const tar = args => {
    const r = spawnSync('/usr/bin/tar', args, { encoding: 'utf8', maxBuffer: 1_000_000 });
    if (r.error || r.status !== 0) throw new Error('Invalid payload archive'); return r.stdout;
  };
  const entries = tar(['-tzf', tgz]).trim().split('\n').sort();
  if (JSON.stringify(entries) !== JSON.stringify(['package/Ecom.tar.xz', 'package/LICENSE', 'package/artifact.json', 'package/package.json'].sort())) throw new Error('Unexpected package contents');
  const pkg = JSON.parse(tar(['-xOzf', tgz, 'package/package.json']));
  if (pkg.name !== config.packageName || pkg.version !== config.version || pkg.scripts || pkg.dependencies) throw new Error('Unexpected package identity or executable scripts');
  const manifest = JSON.parse(tar(['-xOzf', tgz, 'package/artifact.json']));
  for (const [key, value] of Object.entries(config)) if (manifest[key] !== value) throw new Error('Artifact contract differs: ' + key);
  if (manifest.sourceRevision !== record.sourceRevision || manifest.archive !== 'Ecom.tar.xz' || !/^[a-f0-9]{64}$/.test(manifest.archiveSha256) || !Number.isSafeInteger(manifest.archiveBytes) || manifest.archiveBytes <= 0) throw new Error('Invalid native artifact identity');
  if (config.updatePublicKey) verifyReleaseSignature(manifest, config.updatePublicKey);
  if (config.signing === 'developer-id') {
    if (record.archiveSha256 !== manifest.archiveSha256 || record.archiveBytes !== manifest.archiveBytes ||
        record.releaseSignature !== manifest.releaseSignature) throw new Error('Native artifact differs from the release evidence');
    if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Verify official Ecom payload on Apple Silicon');
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ecom-verify-release-'));
    try {
      runMac('/usr/bin/tar', ['-xf', tgz, '-C', work]);
      const archive = path.join(work, 'package/Ecom.tar.xz');
      if (await sha256(archive) !== manifest.archiveSha256 || fs.statSync(archive).size !== manifest.archiveBytes) {
        throw new Error('Application archive checksum mismatch');
      }
      runMac('/usr/bin/tar', ['-xf', archive, '-C', work, '--no-same-owner']);
      verifyNotarizedApp(path.join(work, config.appName));
      return { ok: true, version, record, artifactVerified: true };
    } finally {
      fs.rmSync(work, { recursive: true });
    }
  }
  const checksum = crypto.createHash('sha256'); let bytes = 0;
  await new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/tar', ['-xOzf', tgz, 'package/Ecom.tar.xz'], { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', chunk => { checksum.update(chunk); bytes += chunk.length; });
    child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error('Cannot read application archive')));
  });
  if (checksum.digest('hex') !== manifest.archiveSha256 || bytes !== manifest.archiveBytes) throw new Error('Application archive checksum mismatch');
  return { ok: true, version, record, artifactVerified: true };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({ options: { tag: { type: 'string', default: 'latest' }, dmg: { type: 'string' } }, allowPositionals: true });
  verifyPayload(root, positionals[0], positionals[1], values.tag, values.dmg).then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error.message); process.exitCode = 1; });
}

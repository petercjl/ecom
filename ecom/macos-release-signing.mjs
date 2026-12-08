import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { sha256 } from './release-contract.mjs';

const team = '7HP2DK4V7U';
export const developerIDRequirement = 'anchor apple generic and certificate leaf[subject.OU] = "' + team +
  '" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists';
const notaryProfile = 'lumyne-notary';
const submissionID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function runMac(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error || result.status !== 0) {
    throw new Error(command + ': ' + (result.stderr?.trim() || result.stdout?.trim() || result.error?.message || result.status));
  }
  return result.stdout.trim();
}

export function macReleaseIdentity() {
  const identities = runMac('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning']);
  const matches = [...identities.matchAll(/^\s*\d+\) ([0-9A-F]{40}) "Developer ID Application: [^"\n]+ \(7HP2DK4V7U\)"$/gm)];
  if (matches.length !== 1) throw new Error('Expected one valid Ecom Developer ID Application identity in the keychain');
  return matches[0][1];
}

export function verifyNotarizedApp(app) {
  runMac('/usr/bin/codesign', ['--verify', '--deep', '--strict', '-R=' + developerIDRequirement, app]);
  runMac('/usr/bin/xcrun', ['stapler', 'validate', app]);
  const policy = spawnSync('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=4', app], { encoding: 'utf8' });
  if (policy.status !== 0 || !/^source=Notarized Developer ID$/m.test(policy.stderr ?? '')) {
    throw new Error('Gatekeeper rejected the Ecom application: ' + (policy.stderr || policy.error?.message || app));
  }
}

export function verifyNotarizedDmg(dmg) {
  runMac('/usr/bin/codesign', ['--verify', '-R=' + developerIDRequirement, dmg]);
  runMac('/usr/bin/xcrun', ['stapler', 'validate', dmg]);
  const assessment = spawnSync('/usr/sbin/spctl',
    ['--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose=4', dmg],
    { encoding: 'utf8' });
  if (assessment.status !== 0 || !/^source=Notarized Developer ID$/m.test(assessment.stderr ?? '')) {
    throw new Error('Gatekeeper rejected the Ecom disk image: ' + (assessment.stderr || assessment.error?.message || dmg));
  }
}

function notary(command, args = []) {
  return JSON.parse(runMac('/usr/bin/xcrun',
    ['notarytool', command, ...args, '--keychain-profile', notaryProfile, '--output-format', 'json'],
    { timeout: 20 * 60_000 }));
}

function writeJSON(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}

export async function notarize(file, journal) {
  const name = path.basename(file);
  const hash = await sha256(file);
  const intentFile = path.join(journal, 'intent.json');
  const idFile = path.join(journal, 'submission.json');
  const logFile = path.join(journal, 'apple-log.json');
  const prior = fs.existsSync(intentFile);
  if (!prior) writeJSON(intentFile, { name, sha256: hash });
  const intent = JSON.parse(fs.readFileSync(intentFile, 'utf8'));
  if (intent.sha256 !== hash || intent.name !== name) throw new Error('Original notarization upload has changed');

  let id;
  if (fs.existsSync(idFile)) {
    ({ id } = JSON.parse(fs.readFileSync(idFile, 'utf8')));
  } else {
    try {
      if (prior) {
        const matches = notary('history').history.filter(item => item.name === name);
        if (matches.length !== 1) {
          throw new Error('Expected one Apple history match, found ' + matches.length + '. Inspect Apple history before any new submission.');
        }
        ({ id } = matches[0]);
      } else {
        ({ id } = notary('submit', [file, '--no-s3-acceleration']));
      }
      if (!submissionID.test(id)) throw new Error('Apple did not return a valid submission ID');
      writeJSON(idFile, { id });
    } catch (error) {
      throw new Error('Notarization submission unresolved for ' + name + '. Resume to inspect Apple history. ' + error.message);
    }
  }
  if (!submissionID.test(id)) throw new Error('Invalid saved notarization ID');
  console.log('Apple notarization ' + id + ' for ' + name + ' SHA-256 ' + hash);
  for (let attempt = 0; attempt < 60; attempt++) {
    const info = notary('info', [id]);
    if (info.id !== id) throw new Error('Apple returned a different notarization submission');
    if (info.status === 'In Progress') {
      await pause(30_000);
      continue;
    }
    const log = JSON.parse(runMac('/usr/bin/xcrun', ['notarytool', 'log', id, '--keychain-profile', notaryProfile]));
    if (!fs.existsSync(logFile)) writeJSON(logFile, log);
    if (log.jobId !== id || log.sha256 !== hash || log.archiveFilename !== name ||
        log.status !== 'Accepted' || info.status !== 'Accepted') {
      throw new Error('Apple did not accept the exact uploaded bytes. Inspect ' + logFile);
    }
    return { id, sha256: hash, status: 'Accepted' };
  }
  throw new Error('Apple is still processing ' + id + '. Resume the existing release directory.');
}

import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const bundleId = 'app.ecom.browser.dev';
const certificateName = 'Ecom Dev Local Code Signing';

function run(file, args, input) {
  const result = spawnSync(file, args, { input, encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    // security reads the private signing keychain password on stdin.
    const details = input === undefined ? result.stderr?.trim() : '';
    throw new Error(details || result.error?.message || path.basename(file) + ' failed');
  }
  return result.stdout;
}

function secureFile(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.uid !== process.getuid() || (stat.mode & 0o077) ||
      (directory ? !stat.isDirectory() : !stat.isFile())) {
    throw new Error('签名文件或目录必须由当前用户独占：' + file);
  }
}

function security(args) {
  const quote = value => {
    if (/[\r\n]/.test(value)) throw new Error('签名路径包含不支持的换行字符');
    return '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
  };
  return run('/usr/bin/security', ['-i'], args.map(quote).join(' ') + '\n');
}

export function devDesignatedRequirement(fingerprint) {
  if (!/^[a-f\d]{40}$/i.test(fingerprint)) throw new Error('Invalid Dev signing certificate identity');
  return 'identifier "' + bundleId + '" and certificate leaf = H"' + fingerprint.toLowerCase() + '"';
}

function bootstrap(directory, passwordFile, certificate, keychain) {
  // This directory is new. A failed provisioning never replaces an existing identity.
  fs.mkdirSync(directory, { mode: 0o700 });
  const temporary = fs.mkdtempSync(path.join(directory, 'provision-'));
  try {
    const password = randomBytes(32).toString('hex');
    fs.writeFileSync(passwordFile, password + '\n', { flag: 'wx', mode: 0o600 });
    const key = path.join(temporary, 'key.pem');
    const p12 = path.join(temporary, 'identity.p12');
    run('/usr/bin/openssl', [
      'req', '-new', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650',
      '-subj', '/CN=' + certificateName,
      '-addext', 'extendedKeyUsage=codeSigning',
      '-addext', 'keyUsage=critical,digitalSignature',
      '-addext', 'basicConstraints=critical,CA:FALSE',
      '-keyout', key, '-out', certificate,
    ]);
    fs.chmodSync(certificate, 0o600);
    run('/usr/bin/openssl', [
      'pkcs12', '-export', '-inkey', key, '-in', certificate, '-out', p12,
      '-passout', 'file:' + passwordFile,
    ]);
    security(['create-keychain', '-p', password, keychain]);
    fs.chmodSync(keychain, 0o600);
    security(['unlock-keychain', '-p', password, keychain]);
    security(['import', p12, '-f', 'pkcs12', '-k', keychain,
      '-P', password, '-T', '/usr/bin/codesign']);
  } finally {
    fs.rmSync(temporary, { recursive: true });
  }
}

export function macDevSigningIdentity(directory) {
  const passwordFile = path.join(directory, 'keychain-password');
  const certificate = path.join(directory, 'certificate.pem');
  const keychain = path.join(directory, 'signing.keychain');
  const created = !fs.existsSync(directory);
  if (created) bootstrap(directory, passwordFile, certificate, keychain);
  secureFile(directory, true);
  for (const file of [passwordFile, certificate, keychain]) secureFile(file);
  const password = fs.readFileSync(passwordFile, 'utf8').trim();
  if (!/^[a-f\d]{64}$/.test(password)) throw new Error('Dev 签名钥匙串配置无效，原签名身份已保留');
  run('/usr/bin/openssl', ['x509', '-in', certificate, '-checkend', '0', '-noout']);
  const der = spawnSync('/usr/bin/openssl', ['x509', '-in', certificate, '-outform', 'DER']);
  if (der.status !== 0 || !der.stdout.length) throw new Error('Dev 签名证书无效');
  const fingerprint = createHash('sha1').update(der.stdout).digest('hex');
  security(['unlock-keychain', '-p', password, keychain]);
  const identities = run('/usr/bin/security', ['find-identity', '-p', 'codesigning', keychain]);
  if (!identities.toLowerCase().includes(fingerprint)) throw new Error('找不到原 Dev 签名身份，签名配置已保留');
  return {
    created, fingerprint,
    signArgs: ['--sign', fingerprint, '--keychain', keychain, '--timestamp=none'],
    requirement: devDesignatedRequirement(fingerprint),
  };
}

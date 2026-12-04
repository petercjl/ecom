import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dataRoutePublicKey, validateDataDefinition} from '../lib/data/managed-routes.mjs';

const [definitionFile, outputFile] = process.argv.slice(2);
if (process.argv.length !== 4) throw Error('Usage: sign-data-route <definition.json> <new-envelope.json>');
const definition = validateDataDefinition(JSON.parse(fs.readFileSync(definitionFile, 'utf8')));
if (definition.expiresAt <= Date.now() / 1000) throw Error('Choose a future route expiry');
const payload = JSON.stringify(definition);
if (Buffer.byteLength(payload) > 8192) throw Error('Signed route exceeds the browser payload limit');
const keyFile = process.env.ECOM_DATA_ROUTE_SIGNING_KEY ||
  path.join(os.homedir(), '.local/state/ecom-release/data-route-ed25519.pem');
const info = fs.lstatSync(keyFile);
if (!info.isFile() || info.nlink !== 1 || info.uid !== process.getuid() || (info.mode & 0o777) !== 0o600) {
  throw Error('Expected a private signing key owned by the current user (mode 0600)');
}
const key = crypto.createPrivateKey(fs.readFileSync(keyFile));
if (!crypto.createPublicKey(key).equals(dataRoutePublicKey)) throw Error('Signing key is not trusted by Ecom');
const signature = crypto.sign(null, Buffer.from(payload), key).toString('base64');
fs.writeFileSync(outputFile, JSON.stringify({protocol:2, payload, signature}, null, 2) + '\n', {flag:'wx'});
console.log('Signed ' + definition.id);

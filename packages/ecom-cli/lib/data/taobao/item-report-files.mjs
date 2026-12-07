import fs from 'node:fs';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {exists, fail, writeNew} from '../../common.mjs';

export function outputPaths(options) {
  const paths = [options.out, options['xlsx-out']].map(file => {
    if (!file) return undefined;
    const absolute = path.resolve(file);
    let parent;
    try {
      parent = fs.realpathSync(path.dirname(absolute));
      if (!fs.statSync(parent).isDirectory()) throw new Error();
    } catch {
      throw fail('INVALID_ARGUMENT', 'Report output parent directory must exist');
    }
    if (exists(absolute)) throw fail('OUTPUT_EXISTS', 'Choose a new report output path');
    return path.join(parent, path.basename(absolute));
  });
  if (paths[0] && paths[1] && paths[0] === paths[1]) {
    throw fail('INVALID_ARGUMENT', 'JSON and Excel outputs must have different paths');
  }
  return {jsonPath:paths[0],xlsxPath:paths[1],requestedJsonPath:options.out};
}

export function createReportWork() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'ecom-item-report-'));
  return {directory, workbook:path.join(directory,'source.xlsx'), receipt:path.join(directory,'receipt.json')};
}

export async function saveWorkbook(body, destination) {
  const sha = createHash('sha256');
  let bytes = 0;
  await pipeline(Readable.fromWeb(body), new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      sha.update(chunk);
      callback(null,chunk);
    },
  }),fs.createWriteStream(destination,{flags:'wx',mode:0o600}));
  if (!bytes) throw fail('REPORT_DOWNLOAD_FAILED','The platform returned an empty download');
  return {bytes,sha256:sha.digest('hex')};
}

export function saveReportReceipt(work, contract) {
  writeNew(work.receipt,{schemaVersion:1,...contract});
}

export async function loadReportReceipt(file) {
  const absolute = path.resolve(file);
  const workbook = path.join(path.dirname(absolute),'source.xlsx');
  try {
    const stat = fs.lstatSync(absolute);
    if (!stat.isFile() || stat.size>1024*1024 || !fs.lstatSync(workbook).isFile()) throw new Error();
    const receipt = JSON.parse(fs.readFileSync(absolute,'utf8'));
    if (receipt.schemaVersion!==1 || typeof receipt.result?.reportId!=='string' ||
        !Array.isArray(receipt.scope?.itemIds) || fs.statSync(workbook).size!==receipt.artifact?.bytes) throw new Error();
    const sha = createHash('sha256');
    for await (const chunk of fs.createReadStream(workbook)) sha.update(chunk);
    if (sha.digest('hex')!==receipt.artifact.sha256) throw new Error();
    return {work:{workbook,receipt:absolute}, ...receipt};
  } catch {
    throw fail('REPORT_RECEIPT_INVALID','Cannot verify the saved report receipt and its Excel file');
  }
}

export async function indexWorkbook(source) {
  const {default:yauzl} = await import('yauzl');
  let zip;
  try {
    const options = {lazyEntries:true,autoClose:false};
    zip = typeof source==='string'?await yauzl.openPromise(source,options):await yauzl.fromBufferPromise(source,options);
    const entries = new Map();
    for await (const entry of zip.eachEntry()) {
      if (entries.has(entry.fileName)) throw new Error();
      entries.set(entry.fileName,entry);
    }
    if (!entries.has('xl/workbook.xml') || !entries.has('xl/_rels/workbook.xml.rels')) throw new Error();
    const part = async name => {
      const stream = await zip.openReadStreamPromise(entries.get(name));
      // The XML parser decodes each chunk independently when given Buffers.
      return stream.setEncoding('utf8');
    };
    return {entries,part,close:()=>zip.close()};
  } catch {
    zip?.close();
    throw fail('REPORT_WORKBOOK_INVALID','The platform download is not a readable Excel workbook');
  }
}

async function publishFile(destination, write) {
  const directory = await fs.promises.mkdtemp(path.join(path.dirname(destination),'.ecom-report-'));
  const staging = path.join(directory,'output');
  try {
    await write(staging);
    await fs.promises.link(staging,destination);
  } catch (error) {
    if (error.code==='EEXIST') throw fail('OUTPUT_EXISTS','Choose a new report output path');
    throw error;
  } finally {
    await fs.promises.rm(directory,{recursive:true,force:true});
  }
}

export function publishWorkbook(workbook, destination) {
  const flags = fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE;
  return publishFile(destination,staging=>fs.promises.copyFile(workbook,staging,flags));
}

export async function openReportRows(directory) {
  const file = path.join(directory,'rows.json');
  const handle = await fs.promises.open(file,'wx',0o600);
  let first = true;
  let pending = '';
  return {
    file,
    async write(row) {
      pending += (first?'':',\n') + JSON.stringify(row);
      first = false;
      if (pending.length >= 128*1024) {
        await handle.writeFile(pending);
        pending = '';
      }
    },
    async close() {
      try {
        if (pending) await handle.writeFile(pending);
      } finally {
        await handle.close();
      }
    },
  };
}

export async function publishReportJson(destination, result, rowFile) {
  async function* content() {
    yield JSON.stringify(result).slice(0,-1)+',"rows":[\n';
    yield* fs.createReadStream(rowFile);
    yield '\n]}\n';
  }
  await publishFile(destination, staging=>pipeline(Readable.from(content()),fs.createWriteStream(staging,{flags:'wx',mode:0o600})));
}

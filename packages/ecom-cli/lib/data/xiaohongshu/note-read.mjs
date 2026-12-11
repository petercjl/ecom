import fs from 'node:fs';
import path from 'node:path';
import {exists, fail, writeNew} from '../../common.mjs';
import {callMailbox, discover, inspectInConnection, instanceOf} from '../../browser/session.mjs';

const noteOrigin = 'https://www.xiaohongshu.com';
const noteId = /^[a-f0-9]{24}$/;
const notePath = /^\/(?:explore|discovery\/item|search_result)\/([a-f0-9]{24})$/;

export function parseNoteUrl(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  const id = notePath.exec(url.pathname)?.[1];
  if (url.origin !== noteOrigin || url.username || url.password || !id) return null;
  const target = new URL('/explore/' + id, noteOrigin);
  for (const key of ['xsec_token', 'xsec_source']) {
    const values = url.searchParams.getAll(key);
    if (!values.length) continue;
    if (values.length !== 1 || !/^[a-zA-Z0-9_+/=-]{1,1024}$/.test(values[0])) return null;
    target.searchParams.set(key, values[0]);
  }
  return {id, url:target.href};
}

export function noteReadOptions(options) {
  const hasId = options.id !== undefined;
  const hasUrl = options.url !== undefined;
  const target = hasId && noteId.test(options.id) ?
    parseNoteUrl(noteOrigin + '/explore/' + options.id) : parseNoteUrl(options.url);
  if (!options.container?.trim() || hasId === hasUrl || !target ||
      (hasId && target.id !== options.id)) {
    throw fail('INVALID_ARGUMENT', 'Specify --container and exactly one of --id or a www.xiaohongshu.com note --url');
  }
  if (options.output === undefined) return target;
  if (!options.output.trim() || path.extname(options.output).toLowerCase() !== '.json') {
    throw fail('INVALID_ARGUMENT', 'Specify a new .json file with --output');
  }
  return {...target, output:path.resolve(options.output)};
}

function mediaUrl(value) {
  if (value === null) return true;
  if (typeof value !== 'string' || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      /(^|\.)(xhscdn\.com|xiaohongshu\.com)$/.test(url.hostname);
  } catch { return false; }
}

export function projectNote(note, id) {
  const text = (value, limit) => typeof value === 'string' && value.length <= limit;
  const metric = value => value === null || (Number.isFinite(value) && value >= 0);
  const validImage = (image, index) => image?.index === index + 1 &&
    typeof image.url === 'string' && mediaUrl(image.url) && metric(image.width) && metric(image.height);
  const video = note?.video;
  if (note?.id !== id || !text(note.title, 512) || !text(note.description, 24000) ||
      !text(note.author, 160) || !['image', 'video', 'unknown'].includes(note.noteType) ||
      !Array.isArray(note.images) || note.images.length > 30 || !note.images.every(validImage) ||
      !mediaUrl(note.coverUrl) || (video !== null && !(video && metric(video.durationSeconds) &&
        metric(video.width) && metric(video.height) && mediaUrl(video.url) &&
        typeof video.protected === 'boolean' && (!video.protected || video.url === null)))) {
    throw fail('PROTOCOL_MISMATCH', 'Invalid Xiaohongshu note projection', {executed:true});
  }
  return {id, title:note.title, description:note.description, author:note.author, type:note.noteType,
    images:note.images.map(({index,url,width,height}) => ({index,url,width,height})),
    coverUrl:note.coverUrl, video:video === null ? null : {
      durationSeconds:video.durationSeconds,width:video.width,height:video.height,
      url:video.url,protected:video.protected,
    }};
}

export async function readXhsNote(options, deps = {}) {
  const {id,url,output} = noteReadOptions(options);
  if (output && exists(output)) throw fail('OUTPUT_EXISTS', 'Choose a new note output file');
  if (output && !fs.statSync(path.dirname(output), {throwIfNoEntry:false})?.isDirectory()) {
    throw fail('INVALID_ARGUMENT', 'Output parent directory must exist');
  }
  const connection = (deps.discover ?? discover)(options);
  const {container} = await (deps.inspect ?? inspectInConnection)(connection, options.container);
  if (container.platform !== 'xiaohongshu') {
    throw fail('XHS_CONTAINER_REQUIRED', 'Select a Xiaohongshu account container');
  }
  if (connection.endpoint.xhsNoteReadProtocol !== 1) {
    throw fail('BROWSER_UPGRADE_REQUIRED', 'Use Ecom with xhsNoteReadProtocol 1');
  }
  const reply = await (deps.call ?? callMailbox)(connection, {
    method:'xhs.note.get', containerId:container.id, url,
  }, 29000);
  if (reply.containerId !== container.id || reply.closeRequested !== true) {
    throw fail('PROTOCOL_MISMATCH', 'Note response does not match the selected container or page lifecycle',
      {operationId:reply.operationId,executed:'unknown'});
  }
  const note = projectNote(reply.note, id);
  const result = {ok:true,schemaVersion:1,operationId:reply.operationId,
    instance:instanceOf(connection),container:{id:container.id,name:container.name},
    transport:'hidden-page-dom',noteId:id,noteUrl:noteOrigin + '/explore/' + id,note,
    coverage:{media:'observed',comments:'not-requested'}};
  if (output) {
    try { writeNew(output, result); }
    catch (error) {
      if (error.code === 'EEXIST') throw fail('OUTPUT_EXISTS', 'Choose a new note output file', {executed:true});
      throw error;
    }
  }
  return {...result,...(output ? {output} : {})};
}

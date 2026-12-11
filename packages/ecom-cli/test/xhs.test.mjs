import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from '../lib/cli.mjs';
import {searchXhs,validateSearchResult} from '../lib/data/xiaohongshu/search.mjs';
import {parseNoteUrl, projectNote, readXhsNote} from '../lib/data/xiaohongshu/note-read.mjs';
const note={id:'0123456789abcdef01234567',title:'示例收纳',author:'示例作者',likes:'1.2万',url:'https://www.xiaohongshu.com/explore/0123456789abcdef01234567'};
const body=()=>({success:true,transport:'background-page-dom',keyword:'收纳',pageClosed:true,data:{state:'ready',keyword:'收纳',items:[{...note}]}});
test('search requires explicit page mode, target and bounded keyword',()=>{
 assert.equal(parse(['xhs','search','--container','Example','--keyword','收纳','--via','page']).command,'xhs search');
 for(const args of [[],['--container','a','--keyword','收纳'],['--container','a','--keyword','收纳','--via','cookie'],['--container','a','--keyword','a'.repeat(181),'--via','page']])assert.throws(()=>parse(['xhs','search',...args]),e=>e.code==='INVALID_ARGUMENT');
});
test('search validates requested keyword, unique notes, URL and response kind',()=>{
 assert.deepEqual(validateSearchResult(body(),'收纳').items,[note]);
 for(const alter of [b=>b.success=false,b=>b.keyword='other',b=>b.data.items=[],b=>b.data.items.push({...note}),b=>b.data.items[0].url+='?token=private',b=>b.transport='cookie-only',b=>b.data.items[0].likes=4]){
  const b=body();alter(b);assert.throws(()=>validateSearchResult(b,'收纳'));
 }
});
test('search pins one connection and container, projects data, and rejects unsupported runtime',async()=>{
 const c={endpoint:{instanceId:'instance-a',xhsPageSearchProtocol:1},channel:'dev'};
 const deps={discover:()=>c,inspect:async(connection,target)=>{assert.equal(connection,c);assert.equal(target,'Example');return {container:{id:'container-a',name:'Example',platform:'xiaohongshu'}};},call:async(connection,payload)=>{assert.equal(connection,c);assert.equal(payload.containerId,'container-a');assert.equal(payload.operation,'xhs.search-page');assert.match(payload.params.search_id,/^[A-Z0-9]{21}$/);return {operationId:'operation-a',containerId:'container-a',businessOperation:'xhs.search-page',data:body()};}};
 const result=await searchXhs({container:'Example',keyword:'收纳',via:'page'},deps);
 assert.equal(result.count,1);assert.equal(result.instance.id,'instance-a');assert.equal(result.pageClosed,true);
 await assert.rejects(searchXhs({container:'Example',keyword:'收纳',via:'page'},{...deps,discover:()=>({endpoint:{}})}),e=>e.code==='BROWSER_UPGRADE_REQUIRED');
 await assert.rejects(searchXhs({container:'Example',keyword:'收纳',via:'page'},{...deps,inspect:async()=>({container:{platform:'custom'}})}),e=>e.code==='XHS_CONTAINER_REQUIRED');
 await assert.rejects(searchXhs({container:'Example',keyword:'收纳',via:'page'},{...deps,call:async()=>({containerId:'other'})}),e=>e.code==='PROTOCOL_MISMATCH');
});

test('search returns a scoped follow-up link and explicit first-page coverage', () => {
  const response = body();
  response.data.items[0].accessUrl = note.url + '?xsec_token=example';
  const result = validateSearchResult(response, '收纳');
  assert.equal(result.items[0].accessUrl, note.url + '?xsec_token=example');
  assert.deepEqual(result.pagination, {mode:'first-page-dom',pages:[1],pageSize:20,hasMore:null});
  response.data.items[0].accessUrl += '&unrelated=example';
  assert.throws(() => validateSearchResult(response, '收纳'), {code:'PROTOCOL_MISMATCH'});
});

test('note commands distinguish read and publish and reject invalid target URLs', () => {
  assert.equal(parse(['xhs','note','get','--container','XHS','--id',note.id]).command, 'xhs note get');
  assert.throws(() => parse(['xhs','note','get','--container','XHS','--id',note.id,'--url',note.url]),
    {code:'INVALID_ARGUMENT'});
  assert.equal(parseNoteUrl(note.url.replace('/explore/', '/search_result/') + '?xsec_token=a&extra=x#test').url,
    note.url + '?xsec_token=a');
  for (const url of [note.url.replace('.com', '.com.invalid'), note.url + '/other',
    note.url + '?xsec_token=a&xsec_token=b', 'https://xhslink.com/a']) {
    assert.equal(parseNoteUrl(url), null);
  }
});

const projected = {id:note.id,title:'Example',description:'Caption',author:'Creator',noteType:'image',
  images:[{index:1,url:'https://img.xhscdn.com/one.jpg',width:1200,height:800},
    {index:2,url:'https://img.xhscdn.com/two.jpg',width:null,height:null}],coverUrl:null,video:null};

test('note projection validates ID, image order and protected video', () => {
  assert.deepEqual(projectNote(projected, note.id).images, projected.images);
  const video = {durationSeconds:10,width:1920,height:1080,url:null,protected:true};
  assert.deepEqual(projectNote({...projected,noteType:'video',images:[],video}, note.id).video, video);
  assert.throws(() => projectNote({...projected,noteType:'video',video:{...video,url:'https://img.xhscdn.com/one.mp4'}}, note.id),
    {code:'PROTOCOL_MISMATCH'});
  assert.throws(() => projectNote({...projected,images:projected.images.toReversed()}, note.id),
    {code:'PROTOCOL_MISMATCH'});
});

test('note read is bound to a single browser and native container and preserves blockers', async () => {
  const options = {container:'XHS',url:note.url+'?xsec_token=example'};
  const connection = {endpoint:{instanceId:'one',xhsNoteReadProtocol:1},channel:'dev'};
  const deps = {
    discover:() => connection,
    inspect:async (current, selected) => {
      assert.equal(current, connection);
      assert.equal(selected, 'XHS');
      return {container:{platform:'xiaohongshu',id:'target',name:'XHS'}};
    },
    call:async (current, request) => {
      assert.equal(current, connection);
      assert.deepEqual(request,{method:'xhs.note.get',containerId:'target',url:options.url});
      return {containerId:'target',operationId:'one',closeRequested:true,note:projected};
    },
  };
  const result = await readXhsNote(options, deps);
  assert.equal(result.noteUrl, note.url);
  assert.equal(result.noteId, note.id);
  assert.equal(result.coverage.media, 'observed');
  assert.equal(result.container.id, 'target');
  for (const code of ['XHS_LOGIN_REQUIRED','XHS_VERIFICATION_REQUIRED','XHS_ACCESS_RESTRICTED']) {
    await assert.rejects(readXhsNote(options, {...deps,call:async () => {
      throw Object.assign(new Error(code),{code});
    }}), {code});
  }
  await assert.rejects(readXhsNote(options, {...deps,call:async () => ({containerId:'other'})}),
    {code:'PROTOCOL_MISMATCH'});
});

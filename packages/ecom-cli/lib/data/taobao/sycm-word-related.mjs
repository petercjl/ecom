import {randomInt} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';

export const relatedWordsId='word.related';
const pageDelay=[1800,3000];
export const relatedWordsPagination={
  defaultMode:'all', explicitPageMode:'single', defaultPageSize:20, maximumPageSize:20,
  delayMs:pageDelay, totalPath:'data.data.recordCount', rowsPath:'data.data.data',
  pageResponsesPath:'pages[].response',
};

export function validateRelatedWordsPage(params) {
  for(const [key,max] of [['page',2147483647],['pageSize',relatedWordsPagination.maximumPageSize]]) {
    if(!Object.hasOwn(params,key))continue;
    const value=params[key];
    if(!['string','number'].includes(typeof value)||!/^\d+$/.test(String(value))||Number(value)<1||Number(value)>max)
      throw fail('INVALID_ARGUMENT',key+' must be an integer from 1 through '+max);
  }
}

export const waitForRelatedWordsPage=({pause:wait=pause,randomInt:jitter=randomInt})=>
  wait(jitter(pageDelay[0],pageDelay[1]+1));

function pageRows(result) {
  const payload=result.data?.data;
  return Array.isArray(payload?.data)?payload.data:null;
}

function pageTotal(result) {
  const value=result.data?.data?.recordCount;
  return /^\d+$/.test(String(value))&&Number.isSafeInteger(Number(value))?Number(value):null;
}

export async function readAllRelatedWords(first, readPage, deps) {
  const pages=[];
  const rows=[];
  const seen=new Map();
  const overlaps=new Set();
  const pageSize=Number(first.params.pageSize);
  const total=pageTotal(first.result);
  const pageCount=total===null?1:Math.max(1,Math.ceil(total/pageSize));
  let pagesRead=0;
  let recoveryPagesRead=0;
  let incomplete;
  const collect=async(page,recovery=false)=>{
    let result=first.result;
    if(page>1||recovery) {
      await waitForRelatedWordsPage(deps);
      try {
        result=await readPage({...first.params,page});
      } catch(error) {
        incomplete={code:error.code??'PAGE_REQUEST_FAILED',page,operationId:error.operationId};
        return;
      }
    }
    if(recovery)recoveryPagesRead++;
    else pagesRead++;
    pages.push({page,...(recovery?{recovery:true}:{}),operationId:result.operationId,response:result.data});
    const current=pageRows(result);
    const keys=current?.map(row=>row?.relatedSekeyword?.value);
    if(total===null||pageTotal(result)!==total||!keys||
       current.length!==Math.min(pageSize,total-(page-1)*pageSize)||
       keys.some(key=>typeof key!=='string'||!key.trim())||
       rows.length+new Set(keys.filter(key=>!seen.has(key))).size>total) {
      incomplete={code:total===null?'PAGE_TOTAL_UNAVAILABLE':'PAGE_INCONSISTENT',page};
      return;
    }
    for(const [index,key] of keys.entries()) {
      if(seen.has(key)) {
        if(!recovery) {
          overlaps.add(seen.get(key));
          overlaps.add(page);
        }
        continue;
      }
      seen.set(key,page);
      rows.push(current[index]);
    }
  };
  for(let page=1;page<=pageCount&&!incomplete;page++)await collect(page);
  for(const page of [...overlaps].sort((a,b)=>a-b)) {
    if(incomplete||rows.length===total)break;
    await collect(page,true);
  }
  if(!incomplete&&rows.length!==total)incomplete={code:'UNIQUE_TOTAL_MISMATCH'};
  const complete=!incomplete&&rows.length===total;
  const envelope=first.result.data;
  const data=pageRows(first.result)?{...envelope,data:{...envelope.data,data:rows}}:envelope;
  return {...first.result,data,businessStatus:complete?'success':'partial',pages,
    pagination:{mode:'all',pageSize,total,returned:rows.length,pagesRead,complete,
      ...(recoveryPagesRead?{recoveryPagesRead}:{}),
      ...(incomplete?{incomplete}:{})},
  };
}

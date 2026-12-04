import {spawnSync} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';
import {cdpCommand,withCdpTarget} from '../../browser/cdp.mjs';
import {readMemoryInConnection} from '../../browser/memory.mjs';
import {callMailbox,discover,inspectInConnection,instanceOf} from '../../browser/session.mjs';
import {openDesktopShop} from '../../login/open-shop.mjs';

const origin = 'https://mms.pinduoduo.com';
const page = origin + '/sycm/goods_effect';
const api = '/sydney/api/goodsDataShow/';
const chartRoutes = {
  realtime:'queryGoodsPageOverviewForMms',
  hourly:'queryGoodsDataDayTrendForMms',
  daily:'queryGoodsPagePlnOstListByDate',
};
const metricFields = [
  'guv','gpv','goodsFavCnt','vstGoodsCnt','payOrdrAmt','payOrdrCnt',
  'payOrdrUsrCnt','payUvRto','cfmOrdrUsrCnt','cfmOrdrCnt',
];
const metrics = {
  goods_visit_uv:'guv', goods_visit_pv:'gpv', goods_like_uv:'goodsFavCnt',
  goods_visit_num:'vstGoodsCnt', pay_money:'payOrdrAmt', pay_order_num:'payOrdrCnt',
  pay_uv:'payOrdrUsrCnt', pay_cvr:'payUvRto',
};
const isoDate = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  new Date(x).toJSON()?.slice(0,10) === x;
const onOrigin = url => {
  try { return new URL(url).origin === origin; } catch { return false; }
};
const dateAtShanghai = now => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(now);

export function productPeriod(options, now = new Date()) {
  const single = Object.hasOwn(options,'date');
  const hasRange = Object.hasOwn(options,'start-date') || Object.hasOwn(options,'end-date');
  const startDate = single ? options.date : options['start-date'];
  const endDate = single ? options.date : options['end-date'];
  const today = dateAtShanghai(now);
  if (!options.container?.trim() || (single && hasRange) || !isoDate(startDate) ||
      !isoDate(endDate) || startDate > endDate || endDate > today) {
    throw fail('INVALID_ARGUMENT','Specify --container and --date or an inclusive --start-date and --end-date (YYYY-MM-DD in Asia/Shanghai)');
  }
  const yesterday = new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
  const mode = startDate === endDate && startDate === today ? 'realtime'
    : startDate === endDate && startDate === yesterday ? 'hourly' : 'daily';
  return {startDate,endDate,mode,timezone:'Asia/Shanghai'};
}

async function until(probe, code, message, timeout = 12000) {
  const end = Date.now()+timeout;
  do {
    const result = await probe();
    if (result) return result;
    await pause(240);
  } while (Date.now()<end);
  throw fail(code,message);
}

async function bindPage(connection, container) {
  const args = {profile:connection.endpoint.userDataDir};
  const targets = async () => (await cdpCommand('tabs',args)).targets.filter(x => x.type==='page');
  const priorTargetIds = new Set((await targets()).map(x=>x.id));
  const priorTabIds = new Set((await readMemoryInConnection(connection)).tabs.map(x=>x.tabId));
  const opened = await callMailbox(connection,{method:'shops.open',service:'home',containerId:container.id});
  if (opened.containerId!==container.id || opened.navigation!=='started' || !onOrigin(opened.requestedUrl)) {
    throw fail('PROTOCOL_MISMATCH','The opened tab did not match the selected Pinduoduo container');
  }
  return until(async () => {
    const native = (await readMemoryInConnection(connection)).tabs.filter(x=>!priorTabIds.has(x.tabId));
    const debug = (await targets()).filter(x=>!priorTargetIds.has(x.id));
    if (native.length>1 || debug.length>1) throw fail('PAGE_TARGET_AMBIGUOUS','More than one new browser tab appeared');
    if (!native.length || !debug.length) return null;
    if (native[0].containerId!==container.id || !/^[a-f0-9]{32}$/i.test(debug[0].id)) {
      throw fail('PAGE_TARGET_MISMATCH','The new tab belongs to a different container');
    }
    if (onOrigin(native[0].origin) && onOrigin(debug[0].url) && native[0].selected) {
      return {targetId:debug[0].id,tabId:native[0].tabId,operationId:opened.operationId};
    }
    return null;
  },'PDD_PAGE_UNAVAILABLE','The Pinduoduo home did not open in the selected container');
}

function chartObserver(period) {
  const pending = new Map();
  let latest, summary, error;
  const onEvent = ({method,params},request) => {
    const id = params?.requestId;
    if (method==='Network.requestWillBeSent') {
      const req = params.request;
      const isChart=req.url===origin+api+chartRoutes[period.mode];
      const isSummary=period.mode==='realtime'?isChart:req.url===origin+api+'queryGoodsPageOverView';
      if (req.method!=='POST' || (!isChart&&!isSummary)) return;
      let input;
      try {input=JSON.parse(req.postData??'{}');} catch {return;}
      if (period.mode==='hourly' && (isChart?input.statDate!==period.startDate:
          input.queryType!==0||input.queryDate!==period.startDate)) return;
      if (period.mode==='daily' && (input.startDate!==period.startDate || input.endDate!==period.endDate)) return;
      pending.set(id,{isSummary,isChart});
    }
    if (method==='Network.loadingFailed') pending.delete(id);
    if (method!=='Network.loadingFinished' || !pending.has(id)) return;
    const {isSummary,isChart}=pending.get(id);
    pending.delete(id);
    request('Network.getResponseBody',{requestId:id}).then(reply=>{
      const text=reply.base64Encoded?Buffer.from(reply.body,'base64').toString('utf8'):reply.body;
      const body=JSON.parse(text);
      if (body.success!==true || body.errorCode!==1000000) {
        throw fail('PDD_OVERVIEW_REJECTED','Pinduoduo did not return the selected product overview');
      }
      if(isSummary)summary=period.mode==='realtime'?body.result?.todayData:body.result;
      if(!isChart)return;
      const result=period.mode==='realtime'?body.result?.todayList:body.result;
      if(!Array.isArray(result))throw fail('PDD_TREND_REJECTED','Pinduoduo did not return the selected trend');
      latest=result.flatMap(row=>{
        const key=period.mode==='daily'?row.statDate:row.statHr;
        if (period.mode==='daily' ? !isoDate(key)||key<period.startDate||key>period.endDate : !/^\d{2}$/.test(key??'')) return [];
        const values=Object.fromEntries(metricFields.flatMap(field=>[field,field+'1dPln',field+'1dOst'])
          .filter(field=>row[field]===null || typeof row[field]==='number' ||
            (typeof row[field]==='string'&&/^[\d.,%-]+$/.test(row[field])))
          .map(field=>[field,row[field]]));
        return [{[period.mode==='daily'?'date':'hour']:key,...values}];
      }).sort((a,b)=>String(a.date??a.hour).localeCompare(String(b.date??b.hour)));
    }).catch(e=>{error=e;});
  };
  return {onEvent,read:()=>{if (error) throw error;return summary&&latest?{trend:latest,summary}:undefined;}};
}

// Evaluate only read-only DOM location queries. All actions are normal clicks.
async function evaluate(request,expression) {
  const {result,exceptionDetails}=await request('Runtime.evaluate',{expression,returnByValue:true});
  if(exceptionDetails)throw fail('PDD_PAGE_LAYOUT_CHANGED','Could not inspect the product overview page');
  return result.value;
}

async function click(request, query) {
  const point=await evaluate(request,`(()=>{if(location.origin!==${JSON.stringify(origin)}||location.pathname!=='/sycm/goods_effect')return null;const el=(${query});if(!el)return null;const r=el.getBoundingClientRect();if(!r.width||!r.height||r.top<0||r.bottom>innerHeight)return null;const x=r.left+r.width/2,y=r.top+r.height/2;return el.contains(document.elementFromPoint(x,y))?{x,y}:null})()`);
  if(!point)throw fail('PDD_CONTROL_UNAVAILABLE','The selected product overview control is unavailable or covered');
  for(const type of ['mousePressed','mouseReleased'])
    await request('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
}

const overviewFilter = '[class*="goods-overview-new_rightWrapper"]';
const calendarHeader = '[class*="RPR_panelHeader"]';
const calendarCell = 'td[role="date-cell"]';
const monthNumber = string => {
  const [,year,month] = /^(\d{4})年(\d{1,2})月$/.exec(string)??[];
  return year ? Number(year)*12+Number(month) : null;
};
async function selectDate(request,date) {
  const [year,month,day]=date.split('-').map(Number);
  const targetMonth=year*12+month;
  for(let step=0;step<48;step++){
    const labels=await evaluate(request,`[...document.querySelectorAll(${JSON.stringify(calendarHeader)})].filter(x=>x.getBoundingClientRect().height>0).map(x=>x.textContent.trim())`);
    const months=labels.map(monthNumber);
    if(months.length!==2||months.includes(null))
      throw fail('PDD_PAGE_LAYOUT_CHANGED','The Pinduoduo date picker months are unavailable');
    const matched=months.indexOf(targetMonth);
    if(matched>=0){
      await click(request,`[...document.querySelectorAll('table')].filter(t=>t.getBoundingClientRect().height>0&&t.querySelector(${JSON.stringify(calendarCell)}))[${matched}]&&[...[...document.querySelectorAll('table')].filter(t=>t.getBoundingClientRect().height>0&&t.querySelector(${JSON.stringify(calendarCell)}))[${matched}].querySelectorAll(${JSON.stringify(calendarCell)})].find(x=>!/(outOfMonth|disabled)/.test(x.className)&&x.textContent.trim()===${JSON.stringify(String(day))})?.firstElementChild`);
      return;
    }
    const direction=targetMonth<months[0]?'left':'right';
    await click(request,`document.querySelector('[class*="RPR_headerWrapper"] [data-testid="beast-core-icon-${direction}"]:not([class*="disabled"])')`);
    await pause(180);
  }
  throw fail('PDD_DATE_UNAVAILABLE','Requested month is outside the visible date-picker range');
}

async function selectPeriod(request,period) {
  if(period.mode==='realtime')return;
  const label=period.mode==='hourly'?'昨日':'自定义';
  await click(request,`[...document.querySelectorAll(${JSON.stringify(overviewFilter+' label')})].find(x=>x.innerText.trim()===${JSON.stringify(label)})`);
  if(period.mode==='hourly')return;
  await until(()=>evaluate(request,`document.querySelector(${JSON.stringify(calendarHeader)})?.getBoundingClientRect().height>0`),'PDD_CONTROL_UNAVAILABLE','The custom date picker did not open');
  await selectDate(request,period.startDate);
  await pause(350);
  await selectDate(request,period.endDate);
  await pause(350);
  await click(request,`[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='确认'&&!x.disabled&&x.getBoundingClientRect().height>0)`);
}

function ocrNumber(buffer, key, sourceValue, layouts) {
  for(const layout of layouts) {
    const result=spawnSync('tesseract',['stdin','stdout','-l','eng','--psm',layout,
      '-c','tessedit_char_whitelist=0123456789.,%+-','tsv'],
    {input:buffer,encoding:'utf8',timeout:5000,windowsHide:true});
    const words=(result.stdout??'').split('\n').filter(x=>x.startsWith('5\t')).map(x=>x.split('\t'));
    if(result.status!==0||!words.length||words.some(x=>!(Number(x[10])>=65)))continue;
    let text=words.map(x=>x[11]).join('').replaceAll(',','');
    if(sourceValue.endsWith('%')&&/^\d+(?:\.\d+)?$/.test(text))text+='%';
    const pattern=key==='payUvRto'?/^\d+(?:\.\d+)?%$/:key==='payOrdrAmt'?/^\d+(?:\.\d{2})?$/:/^\d+$/;
    if(sourceValue.includes('.')!==text.includes('.'))continue;
    if(pattern.test(text))return text;
  }
  return null;
}

async function cards(request, responseSummary, mode) {
  const describe=`[...document.querySelectorAll('[class*="goods-overview-new_cardBox"] [class*="card_cardItem"]')].map(x=>{const e=x.querySelector('[class*="card_cardVal"]');if(!e)return null;const b=e.getBoundingClientRect();return {id:x.dataset.trackingClickViewid,label:x.firstElementChild.innerText.trim(),sourceValue:e.textContent.trim(),unit:x.querySelector('[class*="card_unit"]')?.textContent?.trim()??'',x:b.left+scrollX,y:b.top+scrollY,width:b.width,height:b.height};}).filter(Boolean)`;
  const stableFields=['guv','gpv','goodsFavCnt','vstGoodsCnt'];
  let matching;
  const descriptions=await until(async()=>{
    const visible=await evaluate(request,describe);
    const required=mode==='realtime'?stableFields.filter(key=>key!=='goodsFavCnt'):stableFields;
    matching=Object.fromEntries(required.map(key=>{
      const card=visible.find(box=>metrics[box.id]===key);
      const raw=responseSummary[key];
      const visibleText=card?.sourceValue;
      const displayMatches=visibleText!==undefined&&(raw===null||raw===undefined?
        /^[-–—\s]*$/.test(visibleText):visibleText===String(raw).trim());
      return [key,displayMatches];
    }));
    return Object.values(matching).every(Boolean)?visible:null;
  },'PDD_SUMMARY_NOT_READY','The displayed metric cards did not match the selected period response').catch(error=>{
    error.diagnostics={matchingCards:matching};
    throw error;
  });
  if(descriptions.length!==Object.keys(metrics).length||new Set(descriptions.map(x=>x.id)).size!==descriptions.length||
      descriptions.some(x=>!Object.hasOwn(metrics,x.id)||x.width<=0||x.height<=0||x.width>400||x.height>100)) {
    throw fail('PDD_PAGE_LAYOUT_CHANGED','The eight product overview cards could not be identified');
  }
  const summary={};
  for(const box of descriptions){
    const key=metrics[box.id];
    let displayValue=null;
    for(const [padX,padY,scale,layouts] of [[8,4,2,['7','8','10']],[14,7,3,['13','10','7']]]){
      const shot=await request('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
        clip:{x:Math.max(0,box.x-padX),y:Math.max(0,box.y-padY),width:box.width+2*padX,height:box.height+2*padY,scale}});
      displayValue=ocrNumber(Buffer.from(shot.data,'base64'),key,box.sourceValue,layouts);
      if(displayValue!==null)break;
    }
    summary[key]={label:box.label,displayValue,unit:box.unit};
  }
  return summary;
}

export async function productOverview(options) {
  const period=productPeriod(options);
  const connection=discover(options,{allowFixedDevCdp:true});
  if(connection.channel!=='dev')throw fail('PDD_DEV_REQUIRED','Use the selected Ecom Dev instance for the Pinduoduo overview page');
  const probe=spawnSync('tesseract',['--version'],{timeout:5000,windowsHide:true,stdio:'ignore'});
  if(probe.status!==0)throw fail('OCR_REQUIRED','Tesseract with English data is required to read the rendered metric cards');
  const session={profile:connection.endpoint.userDataDir};
  const endpoint=await cdpCommand('endpoint',session);
  const {container}=await inspectInConnection(connection,options.container);
  if(container.platform!=='pinduoduo')throw fail('CONTAINER_PLATFORM_MISMATCH','Select a Pinduoduo shop container');
  if(container.login.authenticationState==='signed-out'){
    const login=await openDesktopShop({...options,container:container.name,instance:connection.endpoint.instanceId});
    if(login.status!=='backend-page')throw fail('AUTH_REQUIRED','Complete Pinduoduo sign-in in the same Dev container');
  }
  const binding=await bindPage(connection,container);
  const chart=chartObserver(period);
  let result, cleanup;
  try{
    result=await withCdpTarget(endpoint.httpUrl.replace('http:','ws:')+'/devtools/page/'+binding.targetId,chart.onEvent,async request=>{
      await request('Network.enable');
      await request('Page.navigate',{url:page});
      await until(()=>evaluate(request,`location.origin===${JSON.stringify(origin)}&&location.pathname==='/sycm/goods_effect'&&document.body?.innerText.includes('商品概况')`),'PDD_PAGE_UNAVAILABLE','The product overview did not load in the selected container');
      if(period.mode!=='realtime')await pause(2200);
      await selectPeriod(request,period);
      let observedDates;
      const banner=await until(async()=>{
        const text=await evaluate(request,`document.querySelector(${JSON.stringify(overviewFilter)})?.innerText.split('\\n').find(x=>x.startsWith('统计时间'))??''`);
        const dates=text.match(/\d{4}-\d{2}-\d{2}/g)??[];
        observedDates=dates;
        return dates[0]===period.startDate&&dates.at(-1)===period.endDate?text:null;
      },'PDD_PERIOD_MISMATCH','The verified page did not show the requested dates').catch(error=>{
        error.diagnostics={requestedStart:period.startDate,requestedEnd:period.endDate,observedDates};
        throw error;
      });
      const {trend,summary:responseSummary}=await until(()=>chart.read(),'PDD_TREND_UNAVAILABLE','The page did not return the matching summary and trend');
      await until(()=>evaluate(request,'document.fonts.status==="loaded"'),
        'PDD_PAGE_UNAVAILABLE','The product overview metric font did not finish loading',5000);
      const summary=await cards(request,responseSummary,period.mode);
      const unread=Object.entries(summary).filter(([,item])=>item.displayValue===null).map(([key])=>key);
      const periodSize=period.mode==='daily'?(Date.parse(period.endDate)-Date.parse(period.startDate))/86400000+1:24;
      const observedPoints=new Set(trend.map(point=>point.date??point.hour)).size;
      const trendComplete=period.mode==='realtime'?trend.length>0:observedPoints===periodSize&&trend.length===periodSize;
      return {businessStatus:unread.length||!trendComplete?'partial':'success',period,banner,summary,trend,trendComplete,unread};
    });
  } finally {
    try {
      const {result:closed}=await cdpCommand('call',{...session,'cdp-method':'Target.closeTarget','params-json':JSON.stringify({targetId:binding.targetId})});
      cleanup=closed.success===true?'closed':'unconfirmed';
    } catch {cleanup='unconfirmed';}
  }
  return {ok:true,schemaVersion:1,instance:instanceOf(connection),container:{id:container.id,name:container.name},
    operationId:binding.operationId,source:page,transport:'pinduoduo-rendered-page',...result,cleanup};
}

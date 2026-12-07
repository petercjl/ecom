import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import ExcelJS from '@excel.js/exceljs';
import {createItemRoiReport,itemRoiCatalog,parseItemRoiWorkbook,readItemRoiReport,cleanupItemRoiReport} from '../lib/data/taobao/item-roi.mjs';
import {main,parse} from '../lib/cli.mjs';
import {saveWorkbook} from '../lib/data/taobao/item-report-files.mjs';

test('product ROI catalog pins the instance and container and returns public report options', async () => {
  const container = {id:'account-a', name:'Example'};
  const instance = {id:'stable-example', channel:'stable'};
  const connection = {};
  const payloads = {
    getAllShopListWithNoAuth:[{shopName:'Authorized', haveAuth:true, id:'internal'}, {shopName:'Other', haveAuth:false}],
    getDateTypeList:['day'],
    getValidDate:{dateStart:'2026-09-01 23:59:59', dateEnd:'2026-11-30 23:59:59'},
    getDimFilterList:[{columnName:'is_online',columnEnums:{Y:'当前在线',N:'已下架'}}],
  };
  const {options} = parse(['sycm','item-roi','catalog','--container',container.name,'--json']);
  const calls = [];
  const result = await itemRoiCatalog(options, {
    discover:() => connection,
    list:async () => ({instance, containers:[container]}),
    request:async (target, request) => {
      assert.equal(target, connection);
      assert.equal(request.container, container.id);
      const url = new URL(request.url);
      assert.equal(url.origin, 'https://sycm.taobao.com');
      const route = url.pathname.split('/').at(-1).replace('.json','');
      calls.push(route);
      if (route !== 'getAllShopListWithNoAuth') {
        assert.equal(url.searchParams.get('dataDimension'), '经营投产比');
        assert.equal(url.searchParams.get('dataType'), '商品');
      }
      if (route === 'getValidDate') assert.equal(url.searchParams.get('dateType'),'day');
      return {data:{code:200, data:payloads[route]}};
    },
  });
  assert.deepEqual(calls, Object.keys(payloads));
  assert.deepEqual(result.sourceShops, ['Authorized']);
  assert.deepEqual(result.sourceShopIdentities, [{shopName:'Authorized',sourceShopId:null}]);
  assert.equal(result.instance, instance);
  assert.deepEqual(result.supportedDateRange, {startDate:'2026-09-01', endDate:'2026-11-30'});
  assert.deepEqual(result.productStatuses.map(status => status.value), ['Y','N']);
  assert.throws(() => parse(['sycm','item-roi','catalog']), {code:'INVALID_ARGUMENT'});
});

test('ROI create submits an all-product report, read follows generation, and cleanup uses the same report ID', async () => {
  const instance = {id:'dev-example',channel:'dev'};
  const connection = {endpoint:{sycmRoiReportProtocol:1}};
  const container = {id:'account-a',name:'Example'};
  const options = {container:container.name};
  const date = '2026-11-30';
  const reportId = '99';
  let reportName;
  let sources = [{id:10,shopName:'Example',haveAuth:true}];
  let reportShopIds = '["10"]';
  const calls = [];
  const deps = {
    discover:() => connection,
    list:async () => ({instance,containers:[container]}),
    request:async (found, request) => {
      assert.equal(found,connection);
      assert.equal(request.container,container.id);
      const url = new URL(request.url);
      const route = url.pathname.split('/').at(-1);
      calls.push(route);
      const responses = {
        'getAllShopListWithNoAuth.json':sources,
        'getDateTypeList.json':['day'],
        'getValidDate.json':{dateStart:'2026-11-01',dateEnd:date},
        'getDimFilterList.json':[{columnName:'is_online',columnEnums:{Y:'当前在线',N:'已下架'}}],
        'getReportById.json':{id:99,reportName,channelName:'天猫淘宝',dataPlatform:'生意参谋',dataType:'商品',dataDimension:'经营投产比',dateType:'day',startDate:date,endDate:date,itemIds:'[]',shopIds:reportShopIds},
        'download.json':{},
        'queryDownloadUrl.json':{status:'1',url:'https://one-fetch-report.oss-cn-zhangjiakou.aliyuncs.com/reports/file.xlsx?Signature=opaque'},
      };
      assert.ok(Object.hasOwn(responses,route));
      return {data:{code:200,data:responses[route]}};
    },
    mailbox:async (found, payload) => {
      assert.equal(found,connection);
      assert.equal(payload.method,'sycm.roi.report');
      assert.equal(payload.containerId,container.id);
      calls.push(payload.action);
      let data = {};
      if (payload.action === 'fields') data = {indicators:{item_id:{columnIndex:0}}};
      if (payload.action === 'create') {
        assert.deepEqual(payload.params.itemIds,[]);
        assert.deepEqual(payload.params.shopIds,['10']);
        assert.deepEqual(payload.params.dims.is_online,['Y','N']);
        reportName = payload.params.reportName;
        data = {id:99};
      }
      if (payload.action === 'delete') assert.deepEqual(payload.params,{reportId});
      return {containerId:container.id,businessOperation:'sycm.report.roi-'+payload.action,httpStatus:200,data:{code:200,data}};
    },
    fetch:async (url, config) => {
      assert.equal(url.hostname,'one-fetch-report.oss-cn-zhangjiakou.aliyuncs.com');
      assert.equal(config.redirect,'error');
      assert.equal(config.credentials,'omit');
      return new Response(Buffer.from('xlsx'));
    },
    parseWorkbook:async (file, scope) => {
      assert.equal(await fs.readFile(file,'utf8'),'xlsx');
      assert.deepEqual(scope,{startDate:date,endDate:date,itemIds:[],shopName:'Example'});
      return {rows:[['1']],rowCount:1};
    },
  };
  const createOptions = {...options,'start-date':date,'end-date':date};
  const created = await createItemRoiReport(createOptions,deps);
  assert.equal(created.reportId,reportId);
  assert.equal(created.sourceShopId,'10');
  assert.equal(created.shopName,'Example');
  const reportOptions = {...options,'report-id':reportId};
  const result = await readItemRoiReport(reportOptions,deps);
  assert.deepEqual(result.rows,[['1']]);
  assert.equal(result.sourceShopId,'10');
  assert.equal(result.shopName,'Example');
  assert.equal(result.container.id,container.id);
  assert.equal((await cleanupItemRoiReport(reportOptions,deps)).temporaryReportDeleted,true);
  assert.deepEqual(calls.slice(-8),[
    'fields','create','getReportById.json','getAllShopListWithNoAuth.json','download.json',
    'queryDownloadUrl.json','getReportById.json','delete',
  ]);
  assert.throws(() => parse(['sycm','item-roi','create','--container','Example','--start-date','2026-02-29','--end-date','2026-03-01']),{code:'INVALID_ARGUMENT'});
  const saved = reportName;
  reportName = 'existing-user-report';
  await assert.rejects(cleanupItemRoiReport(reportOptions,deps),{code:'REPORT_NOT_OWNED'});
  assert.equal(calls.at(-1),'getReportById.json');
  reportName = saved;

  for (const shopIds of ['["11"]', '["10","11"]']) {
    reportShopIds = shopIds;
    await assert.rejects(readItemRoiReport(reportOptions,deps),{code:'REPORT_SHOP_MISMATCH'});
    assert.deepEqual(calls.slice(-2),['getReportById.json','getAllShopListWithNoAuth.json']);
  }
  reportShopIds = '[9007199254740992]';
  sources = [{id:'9007199254740992',shopName:'Example',haveAuth:true}];
  await assert.rejects(readItemRoiReport(reportOptions,deps),{code:'REPORT_SHOP_MISMATCH'});
  sources.push({id:'11',shopName:'Example',haveAuth:true});
  await assert.rejects(readItemRoiReport(reportOptions,deps),{code:'REPORT_SHOP_AMBIGUOUS'});
  await assert.rejects(createItemRoiReport(createOptions,deps),{code:'REPORT_SHOP_AMBIGUOUS'});
});

test('ROI workbook preserves all columns and validates the shop and requested days', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('data');
  sheet.addRow(['统计日期','店铺名称','商品ID','推广ROI']);
  sheet.addRow(['2026-11-30','Example','999349616151',0]);
  sheet.addRow(['NULL','NULL','NULL','NULL']);
  const bytes = await workbook.xlsx.writeBuffer();
  const scope = {startDate:'2026-11-30',endDate:'2026-11-30',shopName:'Example',itemIds:[]};
  const result = await parseItemRoiWorkbook(bytes,scope);
  assert.deepEqual(result.columns,['统计日期','店铺名称','商品ID','推广ROI']);
  assert.deepEqual(result.rows,[['2026-11-30','Example','999349616151',0]]);
  assert.equal(result.placeholderRows,1);
  await assert.rejects(parseItemRoiWorkbook(bytes,{...scope,shopName:'Wrong shop'}),{code:'REPORT_ROW_SCOPE_MISMATCH'});
});

test('item overall catalog selects shared and terminal fields, and accepts only complete periods', async () => {
  const container = {id:'account-a',name:'Example'};
  const connection = {endpoint:{sycmItemOverallReportProtocol:1}};
  const base = ['sycm','item-overall','create','--container',container.name];
  assert.throws(() => parse([...base,'--date-type','week','--start-date','2026-11-24','--end-date','2026-11-30']),{code:'INVALID_ARGUMENT'});
  assert.throws(() => parse([...base,'--date-type','customDaySum','--device','pc','--start-date','2026-11-24','--end-date','2026-11-30']),{code:'INVALID_ARGUMENT'});
  assert.equal(parse([...base,'--date-type','week','--start-date','2026-11-23','--end-date','2026-11-29']).command,'sycm item-overall create');
  const result = await itemRoiCatalog({container:container.name,'date-type':'week',device:'pc'},{
    discover:()=>connection,
    list:async()=>({instance:{channel:'dev'},containers:[container]}),
    request:async(_,req)=>{
      const url = new URL(req.url);
      const route = url.pathname.split('/').at(-1);
      if (route!=='getAllShopListWithNoAuth.json') assert.equal(url.searchParams.get('dataDimension'),'整体');
      if (route==='getValidDate.json') assert.equal(url.searchParams.get('dateType'),'week');
      const responses = {
        'getAllShopListWithNoAuth.json':[
          {haveAuth:true,shopName:'Example',id:'9007199254740993'},
          {haveAuth:false,shopName:'Other',id:'12'},
          {haveAuth:true,shopName:'Example',id:13},
          {haveAuth:true,shopName:'Unusable ID',id:9007199254740992},
        ],
        'getDateTypeList.json':['day','week','month','customDaySum'],
        'getDimFilterList.json':[{columnName:'is_online',columnEnums:{Y:'在线',N:'下架'}}],
        'getValidDate.json':{dateStart:'2026-09-01',dateEnd:'2026-11-29'},
      };
      return {data:{code:200,data:responses[route]}};
    },
    mailbox:async(_,payload)=>{
      assert.equal(payload.method,'sycm.item-overall.report');
      assert.equal(payload.params.dateType,'week');
      return {containerId:container.id,businessOperation:'sycm.report.item-overall-fields',httpStatus:200,
        data:{code:200,data:{needFilterDeviceType:true,indicators:{
          item:{deviceType:'none',columnNameZh:'商品ID'},
          uv:{deviceType:'0',columnNameZh:'商品访客数'},
          pcUv:{deviceType:'1',columnNameZh:'PC端访客数'},
          wirelessUv:{deviceType:'2',columnNameZh:'无线端访客数'},
        }}}};
    },
  },true);
  assert.deepEqual(result.dateTypes,['day','week','month','customDaySum']);
  assert.deepEqual(result.availableDevices,['overall','pc','wireless']);
  assert.deepEqual(result.fields.map(({name})=>name),['商品ID','PC端访客数']);
  assert.deepEqual(result.sourceShops,['Example','Example','Unusable ID']);
  assert.deepEqual(result.sourceShopIdentities,[
    {shopName:'Example',sourceShopId:'9007199254740993'},
    {shopName:'Example',sourceShopId:'13'},
    {shopName:'Unusable ID',sourceShopId:null},
  ]);
});

test('item overall decoder validates date ranges without changing platform period labels', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('data');
  sheet.addRow(['统计日期','店铺名称','商品ID','商品访客数']);
  sheet.addRow(['20261124~20261130','Example','999349616151',7]);
  const buffer = await workbook.xlsx.writeBuffer();
  const scope = {startDate:'2026-11-24',endDate:'2026-11-30',shopName:'Example',itemIds:[],dateType:'customDaySum',fieldNames:['商品访客数']};
  assert.equal((await parseItemRoiWorkbook(buffer,scope)).rows[0][0],'20261124~20261130');
  await assert.rejects(parseItemRoiWorkbook(buffer,{...scope,startDate:'2026-11-23'}),{code:'REPORT_ROW_SCOPE_MISMATCH'});
  await assert.rejects(parseItemRoiWorkbook(buffer,{...scope,fieldNames:['PC端访客数']}),{code:'REPORT_WORKBOOK_INVALID'});
});


test('item table reads validate export status and confirm deletion in the originating dataset', async t => {
  const container = {id:'shop-id',name:'Example'};
  const date = '2026-11-30';
  const reportId = '42';
  const options = {container:container.name,dataset:'traffic-source','report-id':reportId};
  let deleted = false;
  const columns = ['统计日期','店铺名称','商品ID','一级流量来源','二级流量来源','三级流量来源'];
  const emptyPreview = {pageNo:1,totalSize:0,rows:[],columns,shopIds:null};
  let previewResponse = {code:200,data:emptyPreview};
  let previewCalls = 0;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('data');
  sheet.addRow(columns);
  const metadata = {
    id:reportId,channelName:'天猫淘宝',dataPlatform:'生意参谋',dataType:'商品',
    dataDimension:'流量来源',dateType:'day',startDate:date,endDate:date,
    shopIds:'["11"]',itemIds:'[]',dims:'{"own_principle":["nearest"]}',
    indicators:'["item_id","src_name"]',reportName:'ecom-item-table-temp-088eba75-3c14-4983-8980-e6bf4b212d01',
  };
  const deps = {
    discover:()=>({endpoint:{sycmItemTableReportProtocol:1}}),
    list:async()=>({instance:{id:'dev-id'},containers:[container]}),
    request:async (_connection,{url})=>{
      switch(new URL(url).pathname.split('/').at(-1)) {
        case 'getReportById.json': return {data:deleted ? {code:404} : {code:200,data:metadata}};
        case 'getAllShopListWithNoAuth.json': return {data:{code:200,data:[{id:'11',shopName:'Example',haveAuth:true}]}};
        case 'download.json': return {data:{code:200,data:{}}};
        case 'queryDownloadUrl.json': return {data:{code:200,data:{
          status:'1',url:'https://one-fetch-report.oss-cn-zhangjiakou.aliyuncs.com/reports/fixture.xlsx',
        }}};
        case 'preview.json':
          assert.equal(new URL(url).searchParams.get('reportId'),reportId);
          previewCalls++;
          return {data:previewResponse};
        default: throw new Error('Unexpected report endpoint');
      }
    },
    mailbox:async (_connection,payload)=>{
      assert.equal(payload.dataset,'traffic-source');
      assert.equal(payload.method,'sycm.item-tables.report');
      let data = {};
      if (payload.action === 'fields') {
        assert.deepEqual(payload.params.dims,{own_principle:['nearest']});
        data = {indicators:{item_id:{columnNameZh:'商品ID'},src_name:{columnNameZh:'流量来源'}}};
      } else {
        assert.equal(payload.action,'delete');
        deleted = true;
      }
      return {containerId:container.id,businessOperation:'sycm.report.item-tables-'+payload.action,
        httpStatus:200,data:{code:200,data}};
    },
    fetch:async()=>new Response(await workbook.xlsx.writeBuffer()),
    parseWorkbook:async (buffer,scope,onRow)=>{
      assert.deepEqual(scope.fieldNames,['商品ID','一级流量来源','二级流量来源','三级流量来源']);
      return parseItemRoiWorkbook(buffer,scope,onRow);
    },
  };
  const result = await readItemRoiReport(options,deps,true);
  assert.equal(result.dataset,'traffic-source');
  assert.equal(result.sourceShopId,'11');
  assert.equal(result.dataStatus,'empty');
  assert.equal(previewCalls,0);

  const statuses = async () => {
    const {dataStatus,rowCount,placeholderRows,rows} = await readItemRoiReport(options,deps,true);
    return {dataStatus,rowCount,placeholderRows,rows};
  };
  const placeholder = columns.map(()=>'NULL');
  sheet.addRow(placeholder);
  assert.deepEqual(await statuses(),{dataStatus:'empty',rowCount:0,placeholderRows:0,rows:[]});
  assert.equal(previewCalls,1);
  const unconfirmed = {dataStatus:'all-null-placeholder',rowCount:0,placeholderRows:1,rows:[]};
  for (const preview of [
    {...emptyPreview,totalSize:30},
    {...emptyPreview,totalSize:null},
    {...emptyPreview,rows:[placeholder]},
    {...emptyPreview,columns:['other report']},
    {...emptyPreview,shopIds:['12']},
  ]) {
    previewResponse = {code:200,data:preview};
    assert.deepEqual(await statuses(),unconfirmed);
  }
  previewResponse = {data:emptyPreview};
  assert.deepEqual(await statuses(),unconfirmed);
  previewResponse = {code:500,message:'请登录'};
  await assert.rejects(statuses(),{code:'AUTH_REQUIRED'});
  previewResponse = {code:403,message:'权限不足'};
  await assert.rejects(statuses(),{code:'PERMISSION_REQUIRED'});
  const callsBeforeData = previewCalls;
  const row = [date,'Example','999349616151','一级','二级','三级'];
  sheet.getRow(2).values = row;
  assert.deepEqual(await statuses(),{dataStatus:'data',rowCount:1,placeholderRows:0,rows:[row]});
  assert.equal(previewCalls,callsBeforeData);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'ecom-report-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const xlsx = path.join(dir,'report.xlsx');
  const out = path.join(dir,'report.json');
  const source = await workbook.xlsx.writeBuffer();
  let downloads = 0;
  const fetch = async()=>{downloads++;return new Response(source);};
  const both = await readItemRoiReport({...options,out,'xlsx-out':xlsx},{...deps,fetch},true);
  assert.equal(downloads,1);
  assert.deepEqual(await fs.readFile(xlsx),source);
  assert.equal(both.xlsxOutput.path,await fs.realpath(xlsx));
  assert.deepEqual(JSON.parse(await fs.readFile(out,'utf8')).rows,[row]);
  assert.equal(both.rows,undefined);
  await assert.rejects(readItemRoiReport({...options,out,'xlsx-out':xlsx},{...deps,fetch},true),{code:'OUTPUT_EXISTS'});
  assert.equal(downloads,1);
  const excelOnly = await readItemRoiReport({...options,'xlsx-out':path.join(dir,'raw.xlsx')},
    {...deps,fetch,parseWorkbook:()=>assert.fail('Excel-only must not parse data')},true);
  assert.equal(downloads,2);
  assert.equal(excelOnly.xlsxOutput.bytes,source.length);
  let receipt;
  const recovered = path.join(dir,'recovered.json');
  await assert.rejects(readItemRoiReport({...options,out:recovered},{...deps,fetch,parseWorkbook:async()=>{
    throw Error('conversion interrupted');
  }},true),error=>{
    receipt=error.recovery.receipt;
    t.after(()=>fs.rm(path.dirname(receipt),{recursive:true,force:true}));
    assert.equal(error.code,'REPORT_OUTPUT_FAILED');
    return true;
  });
  const offline = spawnSync(process.execPath,[fileURLToPath(new URL('../bin/ecom-cli.mjs',import.meta.url)),'sycm','item-report','read',
    '--from-receipt',receipt,'--out',recovered,'--json'],{encoding:'utf8'});
  assert.equal(offline.status,0,offline.stdout||offline.stderr);
  assert.deepEqual(JSON.parse(await fs.readFile(recovered,'utf8')).rows,[row]);
  assert.equal(downloads,3);
  await fs.appendFile(path.join(path.dirname(receipt),'source.xlsx'),'corrupt');
  await assert.rejects(readItemRoiReport({'from-receipt':receipt,out:path.join(dir,'corrupt.json'),
    reportCommand:'item-report'},{},true),{code:'REPORT_RECEIPT_INVALID'});
  await assert.rejects(cleanupItemRoiReport({...options,dataset:'traffic-audience'},deps,true),{code:'REPORT_MISMATCH'});
  assert.equal(deleted,false);
  assert.equal((await cleanupItemRoiReport(options,deps,true)).temporaryReportDeleted,true);
});

test('streamed workbook decoding preserves Chinese characters across XML chunk boundaries',async()=>{
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('data');
  const date = '2026-12-04';
  sheet.addRow(['统计日期','店铺名称','商品ID','商品名称']);
  const rows = Array.from({length:8},(_,index)=>[date,'样例店',String(100+index),
    String(index)+'家具甲乙丙丁'.repeat(3000)]);
  sheet.addRows(rows);
  const result = await parseItemRoiWorkbook(await workbook.xlsx.writeBuffer(),{
    startDate:date,endDate:date,shopName:'样例店',itemIds:[],
  });
  assert.equal(result.rowCount,rows.length);
  for (let index=0;index<rows.length;index++) {
    assert.ok(result.rows[index][3]===rows[index][3],'A product name changed during UTF-8 decoding');
  }
});

test('streamed report conversion retains all rows at the former 100,000-row threshold',async t=>{
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'ecom-report-rows-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file = path.join(dir,'rows.xlsx');
  const date = '2026-12-04';
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({filename:file,useSharedStrings:true});
  const sheet = workbook.addWorksheet('data');
  sheet.addRow(['统计日期','店铺名称','商品ID','访客数','支付金额']).commit();
  for (let index=0;index<100_000;index++) sheet.addRow([date,'样例店','1234',0,null]).commit();
  await workbook.commit();
  let count = 0;
  const result = await parseItemRoiWorkbook(file,{startDate:date,endDate:date,shopName:'样例店',itemIds:[]},async row=>{
    if (++count===100_000) assert.deepEqual(row,[date,'样例店','1234',0,null]);
  });
  assert.equal(result.rowCount,100_000);
  assert.equal(count,100_000);
  assert.deepEqual(result.rows,[]);
  assert.equal(result.completeness,'unverified');
  assert.equal(result.partial,true);
});

test('workbook download spools bytes beyond the former 64 MiB cap',async t=>{
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'ecom-report-bytes-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file = path.join(dir,'source.xlsx');
  const chunk = new Uint8Array(1024*1024);
  let remaining = 65;
  const body = new ReadableStream({
    pull(controller) {
      if (remaining-- > 0) controller.enqueue(chunk);
      else controller.close();
    },
  });
  const result = await saveWorkbook(body,file);
  assert.equal(result.bytes,65*1024*1024);
  assert.equal((await fs.stat(file)).size,result.bytes);
  assert.match(result.sha256,/^[a-f0-9]{64}$/);
});


test('refund report catalogs default to both time bases and disjoint refund scenes', async () => {
  const container = {id:'shop-id',name:'Example'};
  const filters = [
    {filterType:'enum',columnName:'date_type',columnEnums:{pay:'订单支付时间',rfd:'退款完结时间'}},
    {filterType:'enum',columnName:'case_scene',columnEnums:{ALL:'全部',THTK:'退货退款',WFHJTK:'未发货仅退款'}},
  ];
  const payloads = {
    'getAllShopListWithNoAuth.json':[{id:'11',shopName:'Example',haveAuth:true}],
    'getDateTypeList.json':['day','week','month'],
    'getValidDate.json':{dateStart:'2026-09-01',dateEnd:'2026-11-30'},
    'getDimFilterList.json':filters,
  };
  const calls = [];
  const deps = {
    discover:()=>({endpoint:{sycmItemTableReportProtocol:1}}),
    list:async()=>({instance:{id:'dev-id'},containers:[container]}),
    request:async (_connection,{url})=>({data:{code:200,data:payloads[new URL(url).pathname.split('/').at(-1)]}}),
    mailbox:async (_connection,payload)=>{
      calls.push(payload.params.dims);
      return {containerId:container.id,businessOperation:'sycm.report.item-tables-fields',httpStatus:200,
        data:{code:200,data:{indicators:{item_id:{columnNameZh:'商品ID'}}}}};
    },
  };
  const options = {container:container.name,dataset:'refund-completed'};
  const result = await itemRoiCatalog(options,deps,true);
  assert.deepEqual(result.sourceShopIdentities,[{shopName:'Example',sourceShopId:'11'}]);
  await itemRoiCatalog({...options,'filters-json':'{"date_type":["rfd"],"case_scene":["ALL"]}'},deps,true);
  assert.deepEqual(calls,[
    {date_type:['pay','rfd'],case_scene:['THTK','WFHJTK']},
    {date_type:['rfd'],case_scene:['ALL']},
  ]);
});

test('CLI schema declares source identity outputs consistently for all product report commands', async () => {
  const {commandContracts} = await main(['schema','--json']);
  for (const command of ['sycm item-overall','sycm item-roi','sycm item-report']) {
    const catalog = commandContracts[command+' catalog'].output;
    assert.ok(catalog.sourceShops);
    assert.match(catalog.sourceShopIdentities,/shopName, sourceShopId/);

    const created = commandContracts[command+' create'].output;
    assert.ok(created.shopName);
    assert.match(created.sourceShopId,/authorized Shengyicanmou source/);

    const read = commandContracts[command+' read'].output;
    assert.ok(read.shopName);
    assert.ok(read.reportId);
    assert.match(read.sourceShopId,/verified against the saved report definition/);
  }
});

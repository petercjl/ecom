import test from 'node:test';
import assert from 'node:assert/strict';
import {main} from '../lib/cli.mjs';
import {dataRoutes, readDataRoute, validateDataDefinition} from '../lib/data/managed-routes.mjs';

const operation = 'data.alimama-material-items';
const options = {operation, container:'sample-taobao'};

test('signed routes are discoverable independently of the compiled registry', async () => {
  const {operations} = await main(['data','routes','--json']);
  const route = operations.find(value => value.id === operation);
  assert.equal(route.platform,'taobao');
  assert.equal(route.fields.pageSize.max,200);
  assert.equal((await main(['data','schema','--operation',operation])).operation.path,
    '/material/item/findPage.json');
  await assert.rejects(main(['data','schema','--operation','../escape']),{code:'UNKNOWN_OPERATION'});
});

test('signed data passes only allowed values to the selected browser and checks business success', async () => {
  const connection = {endpoint:{businessReadProtocol:1,signedDataReadProtocol:1}};
  const deps = {discover:()=>connection,request:async (target, selector, id, params, hash, route, envelope) => {
    assert.equal(target,connection);
    assert.equal(selector.container,options.container);
    assert.equal(id,operation);
    assert.deepEqual(params,{pageSize:10});
    assert.equal(hash,undefined);
    assert.equal(route,undefined);
    assert.equal(envelope.protocol,2);
    return {operationId:'signed-attempt',data:{info:{ok:true},data:{list:[]}}};
  }};
  const selected = {...options,'params-json':'{"pageSize":10}'};
  assert.equal((await readDataRoute(selected,deps)).businessStatus,'success');
  for (const value of ['{"pageSize":201}','{"pageSize":"10"}','{"url":"https://example.com"}']) {
    await assert.rejects(readDataRoute({...options,'params-json':value},deps),{code:'INVALID_ARGUMENT'});
  }
  await assert.rejects(readDataRoute(selected,{
    ...deps,request:async () => ({operationId:'signed-attempt',data:{info:{ok:false},data:{list:[]}}}),
  }),{code:'BUSINESS_RESPONSE_INVALID',operationId:'signed-attempt',executed:true});
  await assert.rejects(readDataRoute(options,{discover:()=>({endpoint:{businessReadProtocol:1}})}),
    {code:'BROWSER_UPGRADE_REQUIRED'});
});

test('generic browser-session definitions do not depend on a native platform list', () => {
  const material = dataRoutes().operations.find(route => route.id === operation);
  const generic = {...material,id:'data.example-catalog',platform:'example-shop',
    origin:'https://seller.example.com',path:'/catalog',method:'GET',
    auth:'browser-cookie',authPlacement:undefined,query:{},body:{},fields:{}};
  assert.equal(validateDataDefinition(generic),generic);
  for (const origin of ['http://seller.example.com','https://127.0.0.1','https://a.local','https://seller.example.com:444']) {
    assert.throws(()=>validateDataDefinition({...generic,origin}),{code:'DATA_ROUTE_INVALID'});
  }
  assert.throws(()=>validateDataDefinition({...generic,sideEffect:'write'}),{code:'DATA_ROUTE_INVALID'});
  assert.throws(()=>validateDataDefinition({...generic,query:{cookie:'invalid'}}),{code:'CREDENTIAL_INPUT_REJECTED'});
});

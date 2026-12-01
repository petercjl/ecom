import {fail} from '../common.mjs';
import {discover, readMailbox, resolveContainer, callMailbox, instanceOf} from '../browser/session.mjs';
import {loginLabels, secureField, isDocument, isVisible, canClick, named, descend, uniqueButton, containedPoint} from './accessibility.mjs';

const backendTitle = /^(?:天猫商家中心|天猫(?:国际)?商家工作台|淘宝卖家中心|千牛卖家中心|千牛工作台|Taobao Seller Center|Tmall Merchant Center)(?:\s*[-·|—].*)?$/i;
const qianniuOrigins = new Set(['https://loginmyseller.taobao.com','https://myseller.taobao.com']);
const textInput = node => ['textfield','textbox','edit','securetextfield'].includes(node.role);

export function qianniuDesktopState(documents, pageNodes, address, insecure) {
  const loginRegions = pageNodes.filter(node =>
    (isDocument(node) || node.role === 'form') && (named(node, loginLabels) ||
      node.role === 'form' && [...descend(node)].some(secureField)));
  const pressable = loginRegions.flatMap(region => [...descend(region)].filter(node =>
    canClick(node) && named(node, loginLabels)));
  if (loginRegions.length || address?.hostname === 'loginmyseller.taobao.com') {
    const trusted = qianniuOrigins.has(address?.origin) && !insecure;
    const state = {status:'login-pending',requiresPrefill:trusted};
    if (!trusted) return state;
    const button = uniqueButton(pressable, 'LOGIN_BUTTON_AMBIGUOUS', 'The login region has more than one enabled Login button.');
    if (!button) return state;
    // Chromium can expose the visual form as nested groups rather than a form.
    for (const region of pageNodes.toReversed()) {
      if (!['form','group'].includes(region.role)) continue;
      const members = [...descend(region,isDocument)].filter(isVisible);
      if (!members.includes(button)) continue;
      const accounts = members.filter(node => textInput(node) && !secureField(node));
      const passwords = members.filter(node => textInput(node) && secureField(node));
      if (accounts.length === 1 && passwords.length === 1) {
        const greetings = [...new Set(pageNodes.filter(node => ['heading','statictext'].includes(node.role) &&
          node.name === '欢迎登录' && !node.available_actions?.includes('Click')))];
        return {...state,button,password:passwords[0],account:accounts[0],
          ...(greetings.length === 1 ? {prefillMarker:greetings[0]} : {}),
          accountFilled:typeof accounts[0].value === 'string' && accounts[0].value.trim() !== ''};
      }
    }
    return state;
  }
  if (address?.hostname === 'myseller.taobao.com' && address.protocol === 'https:' && !insecure &&
      backendTitle.test(documents[0].name ?? '')) {
    return {status: 'backend-page', host: address.hostname};
  }
  return {status: 'unconfirmed'};
}

export async function awaitQianniuPrefill(readPage, desktop, pause) {
  let missing = false;
  let activated = false;
  for (let retry = 0; retry <= 5; retry++) {
    if (retry > 0) await pause(300);
    const current = readPage({bounds:true});
    if (['backend-page','verification-required'].includes(current?.status)) return current;
    if (!current?.requiresPrefill || !current.button || !current.password || !current.window.is_focused) {
      missing = false;
      continue;
    }
    const point = containedPoint(current.password,current.window);
    const password = point ? desktop.securePrefill?.(current.window,point) : 'unknown';
    missing = !current.accountFilled || password === 'empty';
    if (current.accountFilled && password === 'filled') return current;
    // Chromium paints saved credentials before committing them to the form.
    // A real gesture on the verified login page releases the normal autofill
    // preview; only subsequent field observations can authorize submission.
    if (missing && !activated && retry < 5 && desktop.activatePrefill) {
      const marker = current.prefillMarker && containedPoint(current.prefillMarker,current.window);
      const account = current.account && containedPoint(current.account,current.window);
      if (marker || account) {
        activated = true;
        desktop.activatePrefill(...(marker ?? account));
      }
    }
  }
  throw fail(missing ? 'LOGIN_CREDENTIALS_MISSING' : 'LOGIN_PREFILL_UNVERIFIABLE',
    missing ? 'Wait for Ecom to fill both the account and password in this container.' :
      'Could not confirm both prefilled credentials in the selected Qianniu form.', {executed:false});
}

export async function qianniuLoginStep(action, options) {
  const connection=discover(options);
  const listed=await readMailbox(connection);
  const container=resolveContainer(listed.containers,options.container);
  const body=await callMailbox(connection,{method:'shops.'+action,containerId:container.id,
    ...(action==='open'?{service:'qianniu'}:{})});
  const statuses={
    open:['started'],
    'login-status':['page-unavailable','loading','login-page','backend-page','ambiguous'],
  };
  const status=action==='open'?body.navigation:body.status;
  if(body.containerId!==container.id||!statuses[action].includes(status)||
      (action==='open'&&(body.service!=='qianniu'||body.requestedUrl!=='https://myseller.taobao.com/'))) {
    throw fail('PROTOCOL_MISMATCH','Unexpected Qianniu response',{operationId:body.operationId,executed:'unknown'});
  }
  return {ok:true,schemaVersion:1,operationId:body.operationId,instance:instanceOf(connection),
    container,service:'qianniu',status};
}

import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fail} from '../common.mjs';
import {createDesktop, ecomDesktop, selectDesktopInstance} from './desktop-runtime.mjs';
import {isDocument, isVisible, usableButton, canClick, named, descend, uniqueButton, containedPoint} from './accessibility.mjs';
import {pinduoduoHost, pinduoduoLoginState} from './pinduoduo.mjs';
import {qianniuDesktopState} from './qianniu.mjs';
import {alibaba1688LoginState, isAlibaba1688Login, isTaobaoLoginVerification} from './alibaba1688.mjs';
import {openContainerHome} from '../browser/session.mjs';

const managerLabels = ['账号管理', 'Account manager'];
const openLabels = ['打开', 'Open'];
const isManager = title => /^(?:Ecom(?: Dev)?\s*[·-]\s*)?(?:账号管理|Account manager)(?:\s*[·-]\s*Ecom(?: Dev)?)?$/i.test(title?.trim() ?? '');
const crashText = /^(?:喔唷[，,！？! ]*崩溃啦[！？!。 ]*|崩溃啦[！？!。 ]*|Aw, Snap!)(?:\s*[-·]\s*Ecom(?: Dev)?)?$/i;
const verificationText = /^(?:安全验证|身份验证|短信验证|手机验证|请完成安全验证|请完成验证|滑动验证|请拖动滑块(?:完成验证)?|Security verification|Verify your identity)$/i;
const addressLabels = ['地址和搜索栏', '地址与搜索栏', '地址栏', 'Address and search bar', 'Address and search', 'Address bar'];

function browserToolbars(tree) {
  return [...descend(tree, isDocument)].filter(node => node.role === 'toolbar');
}

function addressIn(toolbars) {
  const addresses = toolbars.flatMap(toolbar => [...descend(toolbar)].filter(node =>
    ['textfield', 'textbox', 'edit', 'combobox'].includes(node.role) && addressLabels.includes(node.name)));
  const value = addresses.length === 1 ? addresses[0].value : null;
  if (typeof value !== 'string' || addresses[0].states?.includes('focused')) return null;
  try {
    const url = new URL(/^[\w+.-]+:\/\//.test(value) ? value : 'https://' + value);
    return url.username || url.password ? null : url;
  } catch { return null; }
}

function managerRow(tree, container) {
  const tables = [...descend(tree)].filter(node => node.role === 'table' && isVisible(node));
  const rows = [...new Set(tables.flatMap(table => [...descend(table)].filter(node => node.role === 'row' && isVisible(node))))];
  const matches = rows.filter(row => {
    const nameCell = row.children?.find(node => ['cell', 'rowheader'].includes(node.role));
    return nameCell && [...descend(nameCell)].some(node => named(node, [container]));
  });
  if (matches.length > 1) throw fail('CONTAINER_AMBIGUOUS', 'More than one account row has the requested exact name.');
  const row = matches[0];
  if (!row) return null;
  const buttons = [...descend(row)].filter(node => node.role === 'button' && named(node, openLabels));
  if (buttons.length > 1) throw fail('CONTAINER_OPEN_AMBIGUOUS', 'The selected account row has more than one Open button.');
  const button = buttons[0];
  return {button: button && usableButton(button) ? button : null};
}

function loginState(tree, title, container) {
  const toolbars = browserToolbars(tree);
  const inContainer = toolbars.some(toolbar => [...descend(toolbar)].some(node =>
    node.role === 'button' && isVisible(node) && named(node, [container])));
  if (!inContainer) return null;
  const visible = [...descend(tree)].filter(isVisible);
  const documents = visible.filter(isDocument);
  const pageNodes = documents.flatMap(document => [...descend(document)].filter(isVisible));
  if (crashText.test(title) || [...visible.filter(node => node.role === 'heading'), ...documents]
    .some(node => crashText.test(node.name ?? ''))) return {status: 'tab-crashed'};
  if (!documents.length) return null;
  const address = addressIn(toolbars);
  const insecure = toolbars.some(toolbar => [...descend(toolbar)].some(node =>
    /^(?:不安全|Not secure)(?:$|[\s：:])/.test(node.name ?? '')));
  const verification = verificationText.test(title) || pageNodes.some(node =>
    ['heading', 'alert', 'dialog', 'document', 'webarea'].includes(node.role) && verificationText.test(node.name ?? ''));
  if (verification || (!insecure && isTaobaoLoginVerification(address))) {
    return {status: 'verification-required'};
  }
  if (address?.hostname === pinduoduoHost) {
    return address.origin === 'https://' + pinduoduoHost && !insecure ?
      pinduoduoLoginState(documents[0], address) : {status: 'unconfirmed'};
  }
  if (isAlibaba1688Login(address)) return alibaba1688LoginState(documents[0], insecure);
  return qianniuDesktopState(documents, pageNodes, address, insecure);
}

async function waitFor(check, timeout) {
  const deadline = Date.now() + timeout;
  do {
    const value = check();
    if (value) return value;
    if (Date.now() >= deadline) break;
    await delay(350);
  } while (true);
  return null;
}

async function recoverLoginFocus({readPage, readWindow, desktop, form, pause, onAttempt}) {
  const focus = desktop.focusForPrefill ?? desktop.focus;
  let lastError;
  for (const backoff of [0, 300, 600]) {
    if (backoff) await pause(backoff);
    const state = readPage();
    if (['backend-page', 'verification-required'].includes(state?.status)) return state;
    if (!state?.[form]) {
      throw fail('CONTAINER_OPEN_UNCONFIRMED', 'The pinned login tab changed before sign-in.', {executed:false});
    }
    if (state.window.is_focused) return state;
    if (!focus) break;
    onAttempt();
    try {
      focus(state.window);
    } catch (error) {
      if (error.diagnostics?.desktopKind === 'lease_directory_untrusted' ||
          !['ACTION_FAILED','WINDOW_NOT_FOREGROUND'].includes(error.desktopCode)) {
        const message = error.diagnostics?.desktopKind === 'lease_directory_untrusted'
          ? error.message : 'Could not focus the selected Ecom window to confirm the login form.';
        throw fail('LOGIN_CLICK_FAILED', message, {executed:false,diagnostics:error.diagnostics});
      }
      lastError = error;
    }
    if (readWindow()?.is_focused) return state;
  }
  throw fail('LOGIN_FOCUS_FAILED', 'The selected login window did not stay in the foreground.', {
    executed:false,diagnostics:lastError?.diagnostics,
    recovery:{retryable:!!focus,action:'Recheck the same Ecom window and login state before any new login attempt.'},
  });
}

export async function openDesktopShop(options, dependencies = {}) {
  const operationId = randomUUID();
  const desktop = dependencies.desktop ?? ecomDesktop(createDesktop(operationId), {instance: selectDesktopInstance(options)});
  const instance = desktop.instance;
  const channel = instance?.channel ?? 'stable';
  const navigate = dependencies.navigate ?? (instance && process.platform === 'win32'
    ? container => openContainerHome({instance: instance.id, container})
    : null);
  const wait = dependencies.wait ?? waitFor;
  const container = options.container;
  let window;
  let phase = 'discover';
  let loginClick = 'not-attempted';
  let focusAttempts = 0;
  let launched = false;
  let navigation = 'desktop';
  const receipt = (status, evidence = {}) => ({
    ok: true, schemaVersion: 1, operationId, transport: 'desktop', channel,
    windowId: window.id, pid: window.pid, navigation, ...(instance ? {instance} : {}),
    container: {name: container}, launched, status, loginClick, ...(focusAttempts ? {focusAttempts} : {}), ...evidence,
  });
  const readWindow = () => desktop.listWindows().find(candidate => candidate.id === window.id &&
    candidate.pid === window.pid && candidate.process_instance === window.process_instance && !candidate.minimized);
  const snapshot = (current, depth, bounds) => {
    const page = desktop.snapshot(current, depth, bounds);
    if (page.complete && page.tree && page.window?.id === window.id) return page;
    return null;
  };
  const readPage = ({confirmCrash = true, bounds = false} = {}) => {
    const current = readWindow();
    if (!current || isManager(current.title)) return null;
    const page = snapshot(current, undefined, bounds);
    if (!page || isManager(page.window.title)) return null;
    const state = loginState(page.tree, page.window.title, container);
    if (confirmCrash && state?.status === 'tab-crashed') throw fail('TAB_CRASHED', 'The selected container tab shows Ecom’s crash page.', {executed: true});
    return state && {...state, window: current};
  };
  try {
    if (!instance && !options['window-id'] && desktop.listWindows().length === 0) {
      desktop.launch();
      launched = true;
    }
    window = await wait(() => {
      const candidates = desktop.listWindows().filter(candidate => candidate.accessible && !candidate.minimized);
      if (options['window-id']) return candidates.find(candidate => candidate.id === options['window-id']);
      if (candidates.length <= 1) return candidates[0];
      const focused = candidates.filter(candidate => candidate.is_focused);
      if (focused.length === 1) return focused[0];
      throw fail('DESKTOP_WINDOW_AMBIGUOUS', 'Select an accessible Ecom window with --window-id.',
        {diagnostics: {windowIds: candidates.map(candidate => candidate.id)}});
    }, 12000);
    if (!window) throw fail('DESKTOP_WINDOW_UNAVAILABLE', 'No accessible window in the selected Ecom instance. Check the window and the interactive desktop session.');

    let openError;
    const existing = readPage({confirmCrash:false});
    if (existing?.qianniu || existing?.alibaba1688 || existing?.status === 'backend-page' ||
        existing?.status === 'verification-required') {
      navigation = 'reused';
    } else if (navigate && desktop.listWindows().length === 1 && readWindow()) {
      phase = 'open-container';
      navigation = 'native';
      await navigate(container);
    } else {
      phase = 'account-manager';
      let manager = isManager(window.title) ? window : null;
      if (!manager) {
        const button = await wait(() => {
          const current = readWindow();
          if (!current) return null;
          const page = snapshot(current, 12);
          if (!page) return null;
          const buttons = browserToolbars(page.tree).flatMap(toolbar => [...descend(toolbar)].filter(node =>
            canClick(node) && named(node, managerLabels)));
          return uniqueButton(buttons, 'ACCOUNT_MANAGER_AMBIGUOUS', 'Multiple Account manager toolbar buttons matched.');
        }, 8000);
        if (!button) throw fail('ACCOUNT_MANAGER_UNAVAILABLE', 'The Account manager toolbar button was unavailable.');
        let clickError;
        try { desktop.click(button.ref_id); }
        catch (error) { if (error.executed === false) throw error; clickError = error; }
        manager = await wait(() => {
          const current = readWindow();
          return isManager(current?.title) ? current : null;
        }, 10000);
        if (!manager) throw clickError ?? fail('ACCOUNT_MANAGER_UNCONFIRMED', 'Account manager did not become active in the selected window.', {executed: 'unknown'});
      }

      phase = 'account-row';
      let row;
      const accountRow = (current, bounds = false) => {
        if (!isManager(current?.title)) return null;
        const page = snapshot(current, undefined, bounds);
        const address = page && addressIn(browserToolbars(page.tree));
        if (!page || address?.protocol !== 'ecom:' || address.hostname !== 'shops') return null;
        return managerRow(page.tree, container);
      };
      const open = await wait(() => {
        row = accountRow(readWindow());
        return row?.button && (row.button.ref_id || desktop.clickPoint) ? row.button : null;
      }, desktop.focus ? 25000 : 7000);
      if (!open) throw row
        ? fail('CONTAINER_OPEN_UNAVAILABLE', 'The exact account row has no available Open button.')
        : fail('CONTAINER_NOT_FOUND', 'The requested exact name was not found in the current account table. Check the selected platform, filters and account name.');

      phase = 'open-container';
      try {
        let usePoint = !open.ref_id;
        if (open.ref_id) {
          try { desktop.click(open.ref_id); }
          catch (error) {
            if (!desktop.clickPoint || error.executed !== false || error.desktopCode !== 'AMBIGUOUS_TARGET') throw error;
            usePoint = true;
          }
        }
        // UI Automation may refuse repeated Open buttons with identical identities.
        // Refresh the uniquely matched row in the foreground before using its bounds.
        if (usePoint) {
          let current = readWindow();
          if (current && !current.is_focused && desktop.focus) {
            desktop.focus(current);
            current = readWindow();
          }
          const fresh = current?.is_focused && accountRow(current, true);
          const point = fresh?.button && containedPoint(fresh.button, current);
          if (!point || !readWindow()?.is_focused) throw fail('CONTAINER_OPEN_UNAVAILABLE', 'The exact Open button has no safe visible bounds.');
          desktop.clickPoint(...point);
        }
      } catch (error) { if (error.executed !== 'unknown') throw error; openError = error; }
    }
    let state;
    let ready = await wait(() => {
      state = readPage();
      return state?.button || state?.prepare ||
        ['backend-page', 'verification-required'].includes(state?.status) ? state : null;
    }, desktop.focus ? 25000 : 12000);

    if (ready?.prepare) {
      ready = await ready.prepare(ready, {desktop, readPage, wait, setPhase: next => {phase = next;}});
    }
    const autofilledForm = ready?.qianniu ? 'qianniu' : ready?.alibaba1688 ? 'alibaba1688' : null;
    if (autofilledForm) {
      phase = 'wait-login-page';
      await (dependencies.loginDelay ?? delay)(500);
      ready = readPage({bounds:!!desktop.clickPoint});
      if (ready && !ready[autofilledForm] && !['backend-page','verification-required'].includes(ready.status)) {
        throw fail('CONTAINER_OPEN_UNCONFIRMED', 'The pinned login tab changed before sign-in.', {executed:false});
      }
    }
    if (!ready?.button) {
      const observed = ready ?? state;
      if (!observed) throw openError ?? fail('CONTAINER_OPEN_UNCONFIRMED', 'The active tab could not be confirmed in the requested container.', {executed: 'unknown'});
      return receipt(observed.status, observed.host ? {host: observed.host} : {});
    }

    let clickError;
    const clickLimit = autofilledForm ? 3 : 1;
    for (let attempt = 1; attempt <= clickLimit; attempt++) {
      let point;
      if (autofilledForm) {
        if (!ready.window.is_focused) {
          phase = 'focus-login-window';
          ready = await recoverLoginFocus({readPage,readWindow,desktop,form:autofilledForm,pause:dependencies.focusDelay ?? delay,
            onAttempt:()=>{focusAttempts++;}});
        }
        ready = readPage({bounds:!!desktop.clickPoint});
        if (['backend-page','verification-required'].includes(ready?.status)) {
          return receipt(ready.status, ready.host ? {host:ready.host} : {});
        }
        if (!ready?.[autofilledForm] || !ready.button) break;
      }
      if (desktop.clickPoint) {
        phase = 'prepare-login-click';
        if (!ready.window.is_focused && !autofilledForm) {
          try { desktop.focus(ready.window); }
          catch (error) {
            const message = error.diagnostics?.desktopKind === 'lease_directory_untrusted'
              ? error.message : 'Could not bring the selected Ecom window to the foreground. Bring that Ecom window to the foreground to continue sign-in.';
            throw fail('LOGIN_CLICK_FAILED', message, {executed:false,diagnostics:error.diagnostics});
          }
        }
        const fresh = autofilledForm ? ready : readPage({bounds:true});
        if (['backend-page','verification-required'].includes(fresh?.status)) {
          return receipt(fresh.status, fresh.host ? {host:fresh.host} : {});
        }
        const current = readWindow();
        const frame = fresh?.window.bounds;
        if (fresh?.button && fresh.window.is_focused && current?.is_focused && frame &&
            ['x','y','width','height'].every(key => frame[key] === current.bounds?.[key])) {
          point = containedPoint(fresh.button,current);
        }
        if (!point) {
          throw fail('LOGIN_CLICK_FAILED', 'The selected login button could not be confirmed in the foreground Ecom window.', {executed:false});
        }
      }
      phase = 'submit-login';
      clickError = undefined;
      if (autofilledForm && !readWindow()?.is_focused) {
        clickError = fail('LOGIN_FOCUS_FAILED','The selected Ecom window lost focus before sign-in.',{executed:false});
      } else {
        loginClick = 'unknown';
        try {
          const result = point ? desktop.clickPoint(...point) : desktop.click(ready.button.ref_id,true);
          if (result?.disposition?.delivery === 'not_delivered') {
            throw fail('LOGIN_CLICK_FAILED','The headed click was not delivered.',{executed:false});
          }
          loginClick = result?.disposition?.delivery?.startsWith('delivered') ? 'delivered' : 'unknown';
        } catch (error) {
          clickError = error;
          if (error.executed === false) loginClick = 'not-delivered';
        }
      }
      if (clickError?.executed !== false || attempt === clickLimit ||
          clickError.diagnostics?.desktopKind === 'lease_directory_untrusted') break;
      await (dependencies.loginDelay ?? delay)(300);
      ready = readPage({bounds:!!desktop.clickPoint,confirmCrash:false});
      if (['backend-page','verification-required'].includes(ready?.status)) {
        return receipt(ready.status, ready.host ? {host:ready.host} : {});
      }
      if (!ready?.[autofilledForm] || !ready.button) break;
    }
    phase = 'verify';
    const result = await wait(() => {
      state = readPage({confirmCrash: false});
      return ['backend-page', 'verification-required', 'tab-crashed'].includes(state?.status) ? state : null;
    }, clickError?.executed === false ? 0 : 12000);
    if (result?.status === 'tab-crashed') throw fail('TAB_CRASHED', 'The selected container tab shows Ecom’s crash page.', {executed: true});
    if (clickError && !result) {
      const message = clickError.diagnostics?.desktopKind === 'lease_directory_untrusted'
        ? clickError.message : 'The headed click failed or its delivery could not be confirmed. Inspect the current tab before retrying.';
      throw fail(clickError.code === 'LOGIN_FOCUS_FAILED' ? clickError.code : 'LOGIN_CLICK_FAILED', message,
        {executed:clickError.executed,diagnostics:clickError.diagnostics});
    }
    const observed = result ?? state;
    return receipt(observed?.status ?? 'unconfirmed', observed?.host ? {host: observed.host} : {});
  } catch (error) {
    error.operationId ??= operationId;
    error.diagnostics = {...error.diagnostics, phase, loginClick, focusAttempts, channel, navigation, pid: window?.pid ?? instance?.pid,
      instanceId: instance?.id, windowId: window?.id, launched};
    throw error;
  }
}

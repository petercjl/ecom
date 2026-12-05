// Copyright (c) 2026 The Brave Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this file,
// You can obtain one at https://mozilla.org/MPL/2.0/.

#ifndef BRAVE_BROWSER_ECOM_SHOP_TASK_SCRIPT_H_
#define BRAVE_BROWSER_ECOM_SHOP_TASK_SCRIPT_H_

namespace ecom {

// Runs in the browser's isolated world. Page scripts cannot read or replace
// the element handles captured here. The mailbox sends typed arguments only.
inline constexpr char kShopTaskScript[] = R"JS(
((args) => {
  const stateKey = '__ecomShopTaskSnapshot';
  const queryKey = '__ecomShopTaskQuery';
  const error = code => ({error: code});
  if (location.origin !== args.origin) return error('TASK_ORIGIN_CHANGED');

  const supportedInput = 'input:is([type="text" i],[type="search" i],[type="email" i],'
    + '[type="tel" i],[type="url" i],[type="number" i],:not([type])),textarea';
  const selectors = supportedInput + ',button,input[type="button" i],'
    + 'input[type="submit" i],a[href],[role="button"],h1,h2,h3,h4,h5,h6,output,[role="status"]';
  const humanInput = element => element.matches(
    'input[type="password" i],input[type="file" i],[autocomplete~="current-password" i],'
    + '[autocomplete~="new-password" i],[autocomplete~="one-time-code" i]');
  const visible = element => element.isConnected && element.getClientRects().length > 0 &&
    !element.closest('[hidden],[inert],[aria-hidden="true"]') &&
    getComputedStyle(element).visibility === 'visible';
  const enabled = element => !element.matches(':disabled') &&
    !element.closest('[aria-disabled="true"]');
  const clickBlocker = element => {
    if (!visible(element) ||
        !element.checkVisibility({opacityProperty:true, visibilityProperty:true}))
      return 'TASK_CLICK_NOT_VISIBLE';
    if (!enabled(element)) return 'TASK_CLICK_DISABLED';

    const point = () => {
      for (const rect of element.getClientRects()) {
        const left = Math.max(0, rect.left);
        const top = Math.max(0, rect.top);
        const right = Math.min(document.documentElement.clientWidth, rect.right);
        const bottom = Math.min(document.documentElement.clientHeight, rect.bottom);
        if (left < right && top < bottom) return [(left + right) / 2, (top + bottom) / 2];
      }
      return null;
    };
    let center = point();
    if (!center) {
      element.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'});
      center = point();
    }
    if (!center) return 'TASK_CLICK_NOT_VISIBLE';
    const hit = document.elementFromPoint(...center);
    return hit && element.contains(hit) ? null : 'TASK_CLICK_OBSCURED';
  };
  if (args.action === 'wait-read') {
    const {selector, state, login} = args.condition;
    try {
      const matches = document.querySelectorAll(selector);
      if (login && Array.from(document.querySelectorAll(login)).some(visible))
        return {outcome:'login-required'};
      const met = state === 'visible' ? Array.from(matches).some(visible)
        : state === 'attached' ? matches.length > 0 : matches.length === 0;
      return {outcome:met ? 'matched' : 'pending'};
    } catch {
      return error('TASK_WAIT_SELECTOR_INVALID');
    }
  }
  const clearQuery = id => {
    const query = globalThis[queryKey];
    if (query && query.id === id) {
      query.observer.disconnect();
      delete globalThis[queryKey];
    }
  };
  if (args.action === 'query-clear') {
    clearQuery(args.queryId);
    return {};
  }
  if (args.action === 'query-read') {
    const query = globalThis[queryKey];
    if (query?.id !== args.queryId) return error('TASK_PAGE_CHANGED');
    query.check();
    return query.result;
  }
  const nameOf = element => {
    const labelledBy = element.getAttribute('aria-labelledby');
    const referenced = labelledBy?.trim().split(/\s+/).map(
      id => document.getElementById(id)?.textContent ?? '').join(' ');
    return (referenced || element.getAttribute('aria-label') ||
      Array.from(element.labels ?? [], label => label.textContent).join(' ') ||
      (element instanceof HTMLInputElement
        ? (element.matches('input[type="button" i],input[type="submit" i]')
          ? element.value : element.placeholder)
        : element.innerText) || element.title || '').trim().slice(0, 240);
  };
  const describe = element => {
    const role = element.matches(supportedInput) ? 'textbox'
      : element.matches('a[href]') ? 'link'
      : element.matches('h1,h2,h3,h4,h5,h6') ? 'heading'
      : element.matches('output,[role="status"]') ? 'status' : 'button';
    const action = !enabled(element) ? '' : role === 'textbox'
      ? (element.readOnly ? '' : 'fill')
      : role === 'link' || role === 'button' ? 'click' : '';
    return {role, name: nameOf(element), action, type: element.type ?? '',
      href: element.href ?? '', form: element.form ?? null,
      formAction: element.form?.action ?? '', overrideAction: element.getAttribute('formaction')};
  };

  if (args.action === 'snapshot') {
    const handles = [];
    const entries = [];
    let truncated = false;
    for (const element of document.querySelectorAll(selectors)) {
      if (humanInput(element) || !visible(element)) continue;
      if (entries.length === 150) {
        truncated = true;
        break;
      }
      const description = describe(element);
      const ref = entries.length + 1;
      handles.push({element, description});
      entries.push({ref, role: description.role, name: description.name,
        action: description.action});
    }
    globalThis[stateKey] = {id: args.snapshotId, href: location.href, handles};
    return {title: document.title.slice(0, 240), entries, truncated};
  }

  const snapshot = globalThis[stateKey];
  delete globalThis[stateKey];
  if (!snapshot || snapshot.id !== args.snapshotId || snapshot.href !== location.href)
    return error('TASK_SNAPSHOT_STALE');
  const handle = snapshot.handles[args.ref - 1];
  if (!handle || !handle.element.isConnected || humanInput(handle.element))
    return error('TASK_ELEMENT_STALE');
  const queryAction = args.action === 'query';
  const clickAction = queryAction || args.action === 'click';
  if (clickAction && ['button', 'link'].includes(handle.description.role)) {
    if (!visible(handle.element)) return error('TASK_CLICK_NOT_VISIBLE');
    if (!enabled(handle.element)) return error('TASK_CLICK_DISABLED');
  } else if (!visible(handle.element)) {
    return error('TASK_ELEMENT_STALE');
  }
  const current = describe(handle.element);
  if (Object.keys(current).some(key => current[key] !== handle.description[key]))
    return error('TASK_ELEMENT_STALE');
  if (current.action !== (queryAction ? 'click' : args.action))
    return error('TASK_ACTION_UNSUPPORTED');
  if (queryAction) {
    if (Date.now() >= args.deadlineMs) return {outcome:'timeout'};
    const signals = args.signals;
    function marker(selector) {
      if (!selector) return null;
      for (const element of document.querySelectorAll(selector)) {
        if (visible(element)) return element;
      }
      return null;
    }
    try {
      for (const selector of Object.values(signals)) document.querySelector(selector);
    } catch {
      return error('TASK_QUERY_SELECTOR_INVALID');
    }
    const previous = {};
    for (const key of ['results', 'empty']) {
      const element = marker(signals[key]);
      previous[key] = {element, text:element?.innerText?.trim().slice(0, 2000)};
    }
    const query = {
      id:args.queryId,
      result:{outcome:'pending'},
      check() {
        if (query.result.outcome !== 'pending') return;
        if (marker(signals.login)) {
          query.result = {outcome:'login-required'};
        } else {
          const loading = marker(signals.loading);
          const matches = [];
          for (const key of ['results', 'empty']) {
            const element = marker(signals[key]);
            const text = element?.innerText?.trim().slice(0, 2000);
            if (!loading && element && (element !== previous[key].element || text !== previous[key].text))
              matches.push({outcome:key, text:text ?? ''});
            if (!element) previous[key] = {element:null, text:undefined};
          }
          if (matches.length === 1) query.result = matches[0];
        }
        if (query.result.outcome !== 'pending') query.observer.disconnect();
      },
      observer:new MutationObserver(() => query.check()),
    };
    if (marker(signals.login)) {
      query.check();
      return query.result;
    }
    const blocked = clickBlocker(handle.element);
    if (blocked) return error(blocked);
    clearQuery(globalThis[queryKey]?.id);
    globalThis[queryKey] = query;
    query.observer.observe(document, {childList:true, subtree:true, attributes:true, characterData:true});
    handle.element.click();
    query.check();
    return query.result;
  }
  if (args.action === 'click') {
    const blocked = clickBlocker(handle.element);
    if (blocked) return error(blocked);
    handle.element.click();
    return {outcome: 'dispatched'};
  }

  const prototype = handle.element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(handle.element, args.value);
  handle.element.dispatchEvent(new Event('input', {bubbles: true, composed: true}));
  handle.element.dispatchEvent(new Event('change', {bubbles: true}));
  return {outcome: handle.element.value === args.value ? 'filled' : 'value-changed'};
})
)JS";

}  // namespace ecom

#endif  // BRAVE_BROWSER_ECOM_SHOP_TASK_SCRIPT_H_

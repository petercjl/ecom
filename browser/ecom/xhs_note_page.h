// Copyright 2026 The Ecom Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. https://mozilla.org/MPL/2.0/
#ifndef BRAVE_BROWSER_ECOM_XHS_NOTE_PAGE_H_
#define BRAVE_BROWSER_ECOM_XHS_NOTE_PAGE_H_

#include <string_view>

#include "url/gurl.h"

namespace ecom {

inline std::string_view XhsNoteId(const GURL& url) {
  if (!url.SchemeIs("https") || url.host() != "www.xiaohongshu.com" ||
      url.has_username() || url.has_password() || url.has_port()) {
    return {};
  }
  auto id = url.path();
  if (id.starts_with("/explore/")) {
    id.remove_prefix(9);
  } else if (id.starts_with("/discovery/item/")) {
    id.remove_prefix(16);
  } else if (id.starts_with("/search_result/")) {
    id.remove_prefix(15);
  } else {
    return {};
  }
  if (id.size() != 24 || id.find_first_not_of("0123456789abcdef") != id.npos) {
    return {};
  }
  return id;
}

inline constexpr char16_t kReadXhsNotePage[] = uR"JS(JSON.stringify((() => {
  const visible = element => element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== 'hidden';
  const shown = (selectors, root = document) =>
    [...root.querySelectorAll(selectors)].find(visible);
  if (shown('[class*=captcha], iframe[src*=captcha]'))
    return {state:'verification-required'};
  if (shown('.login-container, .login-modal')) return {state:'login-required'};
  const note = shown('#noteContainer, .note-detail-mask, .note-detail');
  if (!note) {
    const error = shown('.error-page, .not-found, .error-wrapper');
    return {state: error && /笔记不存在|不可见|无法查看|访问受限|已删除/.test(error.innerText)
      ? 'access-restricted' : 'waiting'};
  }
  const content = shown('#detail-desc, .note-content', note);
  const text = (root, selector, limit) =>
    ((shown(selector, root)?.innerText || '').trim()).slice(0, limit);
  const title = text(note, '#detail-title, .title', 512);
  const description = (content?.innerText || '').trim().slice(0, 24000);
  const resource = value => {
    if (!value) return null;
    try {
      const url = new URL(value, location.href);
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
          /(^|\.)(xhscdn\.com|xiaohongshu\.com)$/.test(url.hostname) && url.href.length <= 4096)
        return url.href;
    } catch {}
    return null;
  };
  const images = [];
  for (const image of note.querySelectorAll('.swiper-slide img, .note-slider-img')) {
    if (image.closest('.swiper-slide-duplicate')) continue;
    const url = resource(image.currentSrc || image.getAttribute('src') || image.dataset.src);
    if (!url) continue;
    images.push({index:images.length + 1,url,width:image.naturalWidth || null,
      height:image.naturalHeight || null});
    if (images.length === 30) break;
  }
  const player = shown('video', note);
  const metadata = selector => resource(document.querySelector(selector)?.content);
  const videoUrl = player?.mediaKeys ? null :
    resource(player?.currentSrc || player?.src) ||
    metadata('meta[property="og:video:secure_url"], meta[property="og:video"]');
  const noteType = player || videoUrl ? 'video' : images.length ? 'image' : 'unknown';
  if (!title && !description && noteType === 'unknown') return {state:'waiting'};
  return {state:'ready',title,description,author:text(note,'.author-container .name, .username',160),
    noteType, images, coverUrl:resource(player?.poster) || metadata('meta[property="og:image"]'),
    video:noteType === 'video' ? {durationSeconds:Number.isFinite(player?.duration) ? player.duration : null,
      width:player?.videoWidth || null,height:player?.videoHeight || null,
      url:videoUrl,protected:!!player?.mediaKeys} : null};
})()))JS";

}  // namespace ecom

#endif  // BRAVE_BROWSER_ECOM_XHS_NOTE_PAGE_H_

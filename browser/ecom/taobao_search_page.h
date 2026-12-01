// Copyright 2026 Ecom Authors. MPL-2.0.
#ifndef BRAVE_BROWSER_ECOM_TAOBAO_SEARCH_PAGE_H_
#define BRAVE_BROWSER_ECOM_TAOBAO_SEARCH_PAGE_H_

#include <string_view>

#include "brave/browser/ecom/url_routing_rules.h"
#include "net/base/url_util.h"
#include "url/gurl.h"

namespace ecom {

inline GURL TaobaoSearchPageUrl(std::string_view keyword) {
  return net::AppendQueryParameter(GURL("https://s.taobao.com/search"), "q",
                                   keyword);
}

// The routing selector provides a direct comparison with the product jump.
// The remaining anchors include layouts not covered by that selector.
inline constexpr char16_t kReadTaobaoSearchPage[] = uR"JS(JSON.stringify((() => {
  const text = document.body?.innerText || '';
  const cards = [...document.querySelectorAll('a[class*="CardWrapper"][href]')];
  const routingCards = new Set(cards.slice(0, 100));
  const visibleLinks = [...document.querySelectorAll('a[href]')]
      .slice(0, 3000).filter(link => link.getClientRects().length > 0);
  const links = [...new Set([...routingCards, ...visibleLinks])]
      .filter(link => link.href.length <= 8192 &&
          /^https:\/\/(?:item\.taobao\.com|detail\.tmall\.com|m?click\.simba\.taobao\.com)\//.test(link.href))
      .map(link => ({
        href: link.href,
        title: (link.querySelector('[class*="Title"]')?.innerText ||
                link.getAttribute('title') || link.innerText || '')
                .trim().split('\n')[0].slice(0, 240),
        routingCandidate: routingCards.has(link),
      }));
  return {
    links,
    cardCount: cards.length,
    loading: document.readyState === 'loading' || /(?:^|\n)\s*加载中[.…]*\s*(?:\n|$)/.test(text),
    empty: /没有找到相关宝贝|没有找到相关商品|未找到相关宝贝|暂无相关商品|没有找到符合条件的宝贝/.test(text),
    verification: !!document.querySelector('#baxia-punish #nocaptcha') ||
        /请完成安全验证|请进行安全验证|拖动滑块|滑块验证/.test(text),
    accessRestricted: /访问异常提示|系统检测到当前访问存在异常/.test(text),
  };
})()))JS";

}  // namespace ecom

#endif  // BRAVE_BROWSER_ECOM_TAOBAO_SEARCH_PAGE_H_

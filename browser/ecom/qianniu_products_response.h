// Copyright 2026 The Ecom Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. https://mozilla.org/MPL/2.0/
#ifndef BRAVE_BROWSER_ECOM_QIANNIU_PRODUCTS_RESPONSE_H_
#define BRAVE_BROWSER_ECOM_QIANNIU_PRODUCTS_RESPONSE_H_

#include <cstddef>
#include <cstdint>
#include <map>
#include <string>
#include <utility>
#include <vector>

#include "base/containers/span.h"
#include "base/memory/scoped_refptr.h"
#include "base/values.h"
#include "content/public/browser/devtools_agent_host_client.h"

namespace content {
class WebContents;
}

namespace ecom {

// A browser-owned client observes only the fixed list endpoints of this
// operation's hidden WebContents. No remote debugging listener is needed.
class QianniuProductsResponse : public content::DevToolsAgentHostClient {
 public:
  static constexpr size_t kMaxResponseBytes = 24 * 1024 * 1024;

  explicit QianniuProductsResponse(bool filtered);
  ~QianniuProductsResponse() override;

  bool Start(content::WebContents* contents);

  bool AddResponses(base::DictValue& result);

  bool oversized() const { return oversized_; }

 private:
  static constexpr size_t kMaxPageBytes = 2 * 1024 * 1024;
  static constexpr char kApiOrigin[] = "https://h5api.m.taobao.com";

  struct Request {
    std::string endpoint;
    bool render;
  };
  struct Response {
    base::DictValue data;
    int total;
    size_t bytes;
    std::vector<std::string> ids;
  };

  bool IsTrusted() override;
  bool MayReadLocalFiles() override;
  bool MayWriteLocalFiles() override;
  bool AllowUnsafeOperations() override;

  void AgentHostClosed(content::DevToolsAgentHost*) override;

  void Send(const char* method, base::DictValue params);

  void DispatchProtocolMessage(content::DevToolsAgentHost*,
                               base::span<const uint8_t> message) override;

  void WatchResponse(const std::string& id, const GURL& url);

  void Record(const Request& request, const base::DictValue& reply);

  Response* Match(int page, int total, const base::ListValue& items);

  const bool filtered_;
  scoped_refptr<content::DevToolsAgentHost> host_;
  int sequence_ = 1;
  size_t size_ = 0;
  bool oversized_ = false;
  std::map<std::string, Request> requests_;
  std::map<int, Request> bodies_;
  std::map<std::pair<int, bool>, Response> responses_;
};

}  // namespace ecom

#endif  // BRAVE_BROWSER_ECOM_QIANNIU_PRODUCTS_RESPONSE_H_

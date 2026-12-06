// Copyright 2026 The Ecom Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. https://mozilla.org/MPL/2.0/
#ifndef BRAVE_BROWSER_ECOM_QIANNIU_PRODUCTS_RESPONSE_H_
#define BRAVE_BROWSER_ECOM_QIANNIU_PRODUCTS_RESPONSE_H_

#include <map>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "base/base64.h"
#include "base/containers/span.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/memory/scoped_refptr.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_view_util.h"
#include "base/values.h"
#include "content/public/browser/devtools_agent_host.h"
#include "content/public/browser/devtools_agent_host_client.h"
#include "url/gurl.h"

namespace ecom {

// A browser-owned client observes only the fixed list endpoints of this
// operation's hidden WebContents. No remote debugging listener is needed.
class QianniuProductsResponse : public content::DevToolsAgentHostClient {
 public:
  static constexpr size_t kMaxResponseBytes = 24 * 1024 * 1024;

  explicit QianniuProductsResponse(bool filtered) : filtered_(filtered) {}
  ~QianniuProductsResponse() override {
    if (host_)
      host_->DetachClient(this);
  }

  bool Start(content::WebContents* contents) {
    host_ = content::DevToolsAgentHost::GetOrCreateFor(contents);
    if (!host_ || !host_->AttachClient(this)) {
      host_.reset();
      return false;
    }
    Send("Network.enable",
         base::DictValue().Set("maxTotalBufferSize", 4 * 1024 * 1024)
             .Set("maxResourceBufferSize", static_cast<int>(kMaxPageBytes)));
    return true;
  }

  bool AddResponses(base::DictValue& result) {
    auto* pages = result.FindList("pages");
    const auto total = result.FindIntByDottedPath("pagination.total");
    if (!pages || !total)
      return false;
    std::vector<Response*> matches;
    for (auto& page : *pages) {
      const auto number = page.GetDict().FindInt("page");
      const auto* items = page.GetDict().FindList("items");
      if (!number || !items)
        return false;
      Response* match = Match(*number, *total, *items);
      if (!match)
        return false;
      matches.push_back(match);
    }
    for (size_t i = 0; i < matches.size(); ++i)
      (*pages)[i].GetDict().Set("response", std::move(matches[i]->data));
    return true;
  }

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

  bool IsTrusted() override { return false; }
  bool MayReadLocalFiles() override { return false; }
  bool MayWriteLocalFiles() override { return false; }
  bool AllowUnsafeOperations() override { return false; }

  void AgentHostClosed(content::DevToolsAgentHost*) override { host_.reset(); }

  void Send(const char* method, base::DictValue params) {
    auto command = base::WriteJson(base::DictValue()
                                       .Set("id", sequence_)
                                       .Set("method", method)
                                       .Set("params", std::move(params)));
    if (command)
      host_->DispatchProtocolMessage(this, base::as_byte_span(*command));
  }

  void DispatchProtocolMessage(content::DevToolsAgentHost*,
                               base::span<const uint8_t> message) override {
    auto event = base::JSONReader::ReadDict(
        base::as_string_view(message), base::JSON_PARSE_RFC);
    if (!event)
      return;
    if (const auto sequence = event->FindInt("id")) {
      auto entry = bodies_.extract(*sequence);
      if (!entry.empty())
        Record(entry.mapped(), *event);
      return;
    }
    const auto* method = event->FindString("method");
    const auto* request_id = event->FindStringByDottedPath("params.requestId");
    if (!method || !request_id)
      return;
    if (*method == "Network.responseReceived") {
      const auto* url = event->FindStringByDottedPath("params.response.url");
      const auto status =
          event->FindIntByDottedPath("params.response.status");
      if (url && status == 200)
        WatchResponse(*request_id, GURL(*url));
    } else if (*method == "Network.loadingFailed") {
      requests_.erase(*request_id);
    } else if (*method == "Network.loadingFinished") {
      auto entry = requests_.extract(*request_id);
      if (!entry.empty()) {
        bodies_.emplace(++sequence_, std::move(entry.mapped()));
        Send("Network.getResponseBody",
             base::DictValue().Set("requestId", *request_id));
      }
    }
  }

  void WatchResponse(const std::string& id, const GURL& url) {
    if (!url.SchemeIs("https") || url.host_piece() != "h5api.m.taobao.com" ||
        url.has_username() || url.has_password() ||
        url.EffectiveIntPort() != 443 || requests_.size() + bodies_.size() >= 8)
      return;
    const auto path = url.path_piece();
    const bool render =
        path == "/h5/mtop.taobao.sell.pc.manage.render/1.0/" ||
        path == "/h5/mtop.tmall.sell.pc.manage.render/1.0/";
    if ((render && filtered_) ||
        (!render && path != "/h5/mtop.taobao.sell.pc.manage.async/1.0/" &&
         path != "/h5/mtop.tmall.sell.pc.manage.async/1.0/"))
      return;
    requests_.insert_or_assign(id, Request{kApiOrigin + std::string(path), render});
  }

  void Record(const Request& request, const base::DictValue& reply) {
    const auto* payload = reply.FindStringByDottedPath("result.body");
    if (!payload)
      return;
    std::string decoded;
    if (reply.FindBoolByDottedPath("result.base64Encoded").value_or(false)) {
      if (!base::Base64Decode(*payload, &decoded))
        return;
      payload = &decoded;
    }
    if (payload->size() > kMaxPageBytes) {
      oversized_ = true;
      return;
    }
    auto envelope = base::JSONReader::ReadDict(*payload, base::JSON_PARSE_RFC);
    auto* data = envelope ? envelope->FindDict("data") : nullptr;
    const auto* ret = envelope ? envelope->FindList("ret") : nullptr;
    if (!data || !ret || ret->empty() || !(*ret)[0].is_string() ||
        !(*ret)[0].GetString().starts_with("SUCCESS"))
      return;
    const auto* result_text = data->FindString("result");
    auto parsed = result_text
        ? base::JSONReader::ReadDict(*result_text, base::JSON_PARSE_RFC)
        : std::nullopt;
    auto* result = parsed ? &*parsed : data->FindDict("result");
    if (!result || !result->FindBool("success").value_or(false))
      return;
    const auto* table = result->FindDictByDottedPath("data.table");
    const auto* pagination = result->FindDictByDottedPath("data.pagination");
    if (request.render) {
      if (const auto* sections = result->FindList("data")) {
        for (const auto& section : *sections) {
          const auto* object = section.GetIfDict();
          const auto* name = object ? object->FindString("name") : nullptr;
          if (name && *name == "table")
            table = object;
          if (name && *name == "pagination")
            pagination = object;
        }
      }
    }
    const auto page = pagination ? pagination->FindInt("current") : std::nullopt;
    const auto total = pagination ? pagination->FindInt("total") : std::nullopt;
    const auto* rows = table ? table->FindList("dataSource") : nullptr;
    if (!page || *page < 1 || *page > 40 || (request.render && *page != 1) ||
        !total || *total < 0 || !rows || rows->size() > 20)
      return;
    std::vector<std::string> ids;
    for (const auto& row : *rows) {
      const auto* object = row.GetIfDict();
      if (!object)
        return;
      if (const auto* id = object->FindString("itemId")) {
        ids.push_back(*id);
      } else if (const auto id = object->FindDouble("itemId")) {
        ids.push_back(base::NumberToString(*id));
      } else {
        return;
      }
    }
    const auto key = std::make_pair(*page, request.render);
    const auto previous = responses_.find(key);
    const size_t old_size =
        previous == responses_.end() ? 0 : previous->second.bytes;
    if (size_ - old_size + payload->size() > kMaxResponseBytes - 1024 * 1024) {
      oversized_ = true;
      return;
    }
    size_ = size_ - old_size + payload->size();
    if (parsed)
      data->Set("result", std::move(*parsed));
    responses_.insert_or_assign(key, Response{
        base::DictValue().Set("endpoint", request.endpoint)
            .Set("httpStatus", 200)
            .Set("body", std::move(*envelope)),
        *total, payload->size(), std::move(ids)});
  }

  Response* Match(int page, int total, const base::ListValue& items) {
    for (bool render : {false, true}) {
      auto it = responses_.find({page, render});
      if (it == responses_.end() || it->second.total != total ||
          it->second.ids.size() != items.size())
        continue;
      size_t i = 0;
      for (const auto& item : items) {
        const auto* id = item.GetDict().FindString("itemId");
        if (!id || *id != it->second.ids[i])
          break;
        ++i;
      }
      if (i == items.size())
        return &it->second;
    }
    return nullptr;
  }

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

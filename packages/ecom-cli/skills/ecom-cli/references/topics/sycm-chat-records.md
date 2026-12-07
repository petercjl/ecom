# 生意参谋 → 服务 → 绩效明细 → 接待明细 → 旺旺咨询明细

Read the consultation rows and each row's chat messages from a selected shop container.

```bash
ecom-cli sycm chat-records --container SHOP --start-date YYYY-MM-DD --end-date YYYY-MM-DD [--account-nick WANGWANG_NAME] [--pages N] --json
```

Dates are inclusive in Asia/Shanghai. `--account-nick` matches the full customer service Wangwang name in the page's account picker. Omit it to include all accounts. `--pages` caps consultation list pages, at 10 rows per page. Each selected chat's message pagination is independent of this cap. Omit `--pages` to read the entire list. Use the chosen instance's session and keep the browser's existing tabs in place.

| Source | Request | Output |
| --- | --- | --- |
| Customer service account picker | `GET /csp/api/account/search.json` with `pageNo`, `pageSize=100`. Queried when a Wangwang name is supplied. | Match `data.result[].accountNick` exactly, then use its `accountId`. |
| Consultation list | `GET /csp/api/ww/consultation/detail/list` with compact date bounds, `dateType=day`, `dateRange` in days, `pageNo`, `pageSize=10`, `orderBy=dateId`, `order=desc`, and optional `accountId`. | `data.count` is the full filtered total. `data.dataSource` holds the rows, including start and end times, customer service account, and reply state. |
| Message details | `GET /csp/api/detail/list` with `pageNo`, `dataId`, and `dateType`, `startDate`, `endDate`, `dateRange` set to `1`. The lookup uses the row's `dateId`, `sellerId`, `accountId` and `buyerId` in that order, joined with underscores. | `data.count` is the total message count. Each row in `data.dataSource` contains the original message fields, including `msg`, `msgId`, `gmtCreated`, `userNickFrom`, and `userNickTo` when returned. |

Every request uses the existing container session. Requests run sequentially with a random 300–500 ms delay between calls. Business success requires `success: true` and `code: 200`.

Consultation and message pages keep the full browser-redacted response. Match `chats[].listPage` and `chats[].rowIndex` to the consultation list page and zero-based row index. `status: "complete"` covers the requested scope, which may be capped. A later failed request yields `status: "partial"`, the failed stage and page, and the pages already collected. An empty list is a valid complete result. Use original message values and types when inspecting attachments, which may need separate platform support.

# 达摩盘打爆路径与竞品画像

Use `ecom-cli dmp competitor-report --container SHOP --item-id ITEM_ID --json` in the authorized Taobao or Tmall shop container. The CLI reads the first eligible owned product on the analysis-items page as its request context and reports the chosen ID. Supply `--anchor-id OWNED_ID` to reproduce a particular owned/competitor pair.

## Periods

- Growth dates default to 30 completed calendar days ending yesterday in Asia/Shanghai. Use `--days 1–90` or a matched `--start-date` and `--end-date` pair for an inclusive range of up to 90 days. The service decides actual coverage.
- Indicators, promotion, keywords and new/returning customer comparisons use the growth dates unless a matched `--comparison-start-date` and `--comparison-end-date` pair is supplied. Supply the site's selected stage dates to reproduce the stage shown on the page.
- Audience profiles independently use rolling `--audience-days 7|15|30|90` (default 30). Use `--audience-type purchase|browse|favorite|cart|search` (default purchase). The service does not echo calendar coverage for the rolling window.

## Platform results

| Module | Request and output |
| --- | --- |
| Owned context | GET `/api/goods/analysis/item/list` reads the first page of owned products in the selected container. |
| Success-item lookup | GET `/api/goods/grow/define/success/item/list` searches by competitor ID using the owned item context and latest date. |
| Growth path | GET `/api/goods/grow/define/line/data` uses the owned and success-item IDs and returns trend points, growth stages and strategies. |
| Key indicators and new/returning customers | POST `/api_2/goods/grow/comparison/key/indicators` and `/api_2/goods/grow/comparison/key/crowd` use the owned ID and competitor ID array with comparison dates. |
| Promotion and keywords | GET `/api/goods/grow/comparison/scene` and `/api/goods/grow/comparison/scene/keyword` use the owned ID, competitor ID and comparison dates. |
| Audience profile | POST `/api/dmp/insight/tag/chart` reads gender, age, purchasing power, city tier and strategy segments, one native request per dimension. It uses the competitor ID, behavior and rolling window. |

The comparison POSTs use `dmp.taobao.com`. Other requests above use `dmp.advgateway.taobao.com`. Ecom owns merchant authentication. Requests are read-only and do not change saved success items or initiate AI analysis.

Use `sycm run --operation dmp.competitor-audience --container SHOP --params-json '{"itemId":"ITEM_ID","days":30,"audienceType":"purchase"}' --json` to get the audience profile by itself. Optional `dimension` explicitly selects one of `gender`, `age`, `consumption`, `city` or `segments` and preserves the single-response form.

Inspect `modules` and each audience dimension status. Keep every business field in `response` or `data`, including both product sides, raw intervals, percentages, nulls and missing fields. Strategy labels can overlap. A platform verification, authentication or rate-limit signal stops subsequent reads. A service that returns a business failure is distinct from one that returns an empty result.

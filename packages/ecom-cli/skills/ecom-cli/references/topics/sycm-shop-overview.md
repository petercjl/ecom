# 生意参谋 → 首页 → 店铺概况

Read the shop overview card by selecting a store container and supplying the homepage statistics date in Asia/Shanghai. This card covers the payment rank and level, the current month's payment and target, recent ranking and experience scores.

```bash
ecom-cli sycm shop-overview --container SHOP --date YYYY-MM-DD --json
```

Use `--instance` or `--profile` to pin an explicitly selected instance. The command issues three background GETs to `https://sycm.taobao.com` with the same container session. No tab is needed. Stop on a login, permission or verification error and use the original container for recovery. A successful response requires HTTP 200 and business success at `content.code`.

| Response | Endpoint | Request and scope | Returned fields to check |
| --- | --- | --- | --- |
| `monthlyOverview` | `/portal/month/overview.json` | `dateType=day`, `dateRange=DATE\|DATE`, `sellerType=online` | `statDate.value`, `cateLevel1Name`, `cateLevel`, `rank`, `rankCycleCqc`, `payAmt`, `monthTargetPayAmt`, `pctRank` and any additional fields |
| `monthlyTrend` | `/portal/month/trend.json` | Same filters as the overview. The observed response contains 30 daily points ending on the selected date. It is returned in full by one request. | `statDate`, `rank`, `payAmt`, `pctRank` and the other parallel arrays. Match array values by index and verify the actual first and last dates. |
| `experienceScorecard` | `/portal/new/experience/scorecard.json` | No date parameter. It returns its own latest `dateId`. | `npsValueOut`, `goodsExpValue`, `logisticsExpValue`, `serviceExpValue`, and any grades, aliases and additional fields |

Raw envelopes are at `responses.<response>.response`, and business fields at `response.content.data`. Keep the platform's field names, types, original values and omissions. For page comparison, payment amounts are in yuan before display scaling, `statDate` uses epoch milliseconds, and `pctRank` is a ratio. Compare the overview date, trend dates and scorecard date independently. Report an absent field or a date difference as returned, without filling it from another endpoint.

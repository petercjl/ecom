# 万相台 AI 无界 → 洞察 → 流量解析 → 市场数据趋势

Read one exact keyword and a calendar window in the selected shop's Alimama session. The command queries every category returned by Alimama for the keyword, including the separate All category when offered.

```bash
ecom-cli alimama keyword-trend --container SHOP --keyword KEYWORD [--period 13m] --json
ecom-cli alimama keyword-trend --container SHOP --keyword KEYWORD --start-date YYYY-MM-DD --end-date YYYY-MM-DD --json
```

Omit dates for the past 30 days. Presets are `yesterday`, `7d`, `14d`, `30d`, `1y` and `13m`. For a custom window, give both inclusive dates instead of a preset. Dates follow Asia/Shanghai and cover up to yesterday within the 13-calendar-month start boundary shown by the page.

The command calls `/cube/triggerDynamicModule.json` using registered read-only modules `1571` for categories and `1541` for trends. Authentication remains in Ecom. The result contains the platform responses, effective date bounds, and per-category daily rows. Those rows retain original field names and values for impression index, click index, click rate, click conversion rate, competition index and average market price. Display any missing dates or fields as returned. A partial result includes individual category statuses and any completed responses.

If Alimama access fails during session initialization, open the Alimama service in that same Ecom container and complete its normal access or login flow. Check that the keyword analysis page loads successfully before retrying.

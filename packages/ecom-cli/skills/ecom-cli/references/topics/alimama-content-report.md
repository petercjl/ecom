# 万相台内容报表

**页面**　万相台 AI 无界 → 报表 → 基础报表 → 内容报表 → 内容数据明细

**简称**　万相台内容报表、万相台内容数据明细、万相台内容分日报表

固定全选内容、时间和计划，使用页面的内容筛选、末次点击归因、15 天累计数据和分日粒度。结果按统计日期组织，每行对应一个内容和推广计划组合。

## 输入与取数

| 输入 | 说明 |
| --- | --- |
| 店铺 | `--container` 指定唯一准确的店铺名称或稳定容器 ID，使用该容器的万相台会话。 |
| 报表 | `--report other_promotion` 选择内容分日明细。 |
| 单日 | `--date YYYY-MM-DD`。 |
| 日期范围 | `--start-date YYYY-MM-DD --end-date YYYY-MM-DD`，包含首尾两天，使用 Asia/Shanghai 日历日期。 |
| Ecom 实例 | 多实例环境用 `--profile` 或 `--instance` 固定。浏览器需支持注册万相台报表原生读取。 |

用 `sycm schema --operation alimama.report --json` 查看 `operation.pageQueries.other_promotion`。将示例店铺替换为实际容器。

```text
ecom-cli sycm run --operation alimama.report --report other_promotion --container "示例店铺" --date 2026-12-04 --json
ecom-cli sycm run --operation alimama.report --report other_promotion --container "示例店铺" --start-date 2026-11-05 --end-date 2026-12-04 --json
```

核对 `reportType=other_promotion`、`period`、`data.rowCount` 和 `pagination`。平台原始明细通过 `data.days[].rows[]` 按日期升序交付，保留原值、零值和缺项。成功无明细时返回 `data.rowCount=0` 和空的 `data.days`。

| 请求的指标字段 | 含义 |
| --- | --- |
| `adPv`、`click`、`charge`、`ctr`、`ecpc` | 展现量、点击量、花费（元）、点击率、平均点击花费（元）。 |
| `alipayInshopAmt`、`alipayInshopNum`、`cvr` | 总成交金额（元）、总成交笔数、点击转化率。 |
| `cartInshopNum`、`itemColInshopNum`、`shopColDirNum`、`colNum`、`itemColInshopCost` | 购物车、宝贝收藏、店铺收藏、收藏合计、宝贝收藏成本（元）。 |

## 接口与分页

- **请求**　`POST https://one.alimama.com/report/query.json`。固定 `rptType=other_promotion`、`queryDomains=["promotion","date","campaign"]`、`strategySubPromotionTypeNotIn=["11"]`、`needCountAccelerate=false`、`splitType=day`、`unifyType=zhai` 和 `effectEqual=15`。认证由指定 Ecom 容器完成。
- **响应**　要求 `info.ok=true` 且 `data.list` 为数组。每页最多 20 行，按首页 `data.count` 校验各页应有行数，之后以绝对 `offset` 继续读取。翻页前随机等 1 至 2 秒，页长不符时随机等 2 至 3 秒再读一次。实现使用 `thedate`、`promotionId` 和 `campaignId` 校验明细日期与重复行。
- **恢复**　平台限流、会话验证或分页持续不完整时按错误和失败页回执处理，恢复后沿用原店铺和日期。

验收覆盖 Ecom Dev 的空报表与网页对照，以及合成数据的跨日、翻页、延时和尾页校验。真实非空明细的字段和分页待有投放样本时对照。

# 万相台权益报表

**页面**　万相台 AI 无界 → 报表 → 基础报表 → 权益报表 → 权益数据明细

**简称**　万相台权益报表、万相台权益数据明细、万相台权益分日报表

固定全选单元、权益类型、时间和计划，沿用关键词推广、末次点击归因、15 天累计数据及分日粒度。以同一个统计日、单元、权益类型和计划作为明细口径。页面上的流量来源和权益类型筛选保持默认范围。

## 输入与取数

| 输入 | 说明 |
| --- | --- |
| 店铺 | `--container` 指定唯一准确的店铺名称或稳定容器 ID，使用该容器的万相台会话。 |
| 报表 | `--report coupon` 选择权益分日明细。 |
| 单日 | `--date YYYY-MM-DD`。 |
| 日期范围 | `--start-date YYYY-MM-DD --end-date YYYY-MM-DD`，包含首尾两天，使用 Asia/Shanghai 日历日期。 |
| Ecom 实例 | 多实例环境用 `--profile` 或 `--instance` 固定。浏览器需支持注册万相台报表原生读取。 |

用 `sycm schema --operation alimama.report --json` 查看 `operation.pageQueries.coupon`。将示例店铺替换为实际容器。

```text
ecom-cli sycm run --operation alimama.report --report coupon --container "示例店铺" --date 2026-12-04 --json
ecom-cli sycm run --operation alimama.report --report coupon --container "示例店铺" --start-date 2026-11-05 --end-date 2026-12-04 --json
```

核对 `reportType=coupon`、`period`、`data.rowCount` 和分页回执。平台明细在 `data.days[].rows[]`，按有明细的日期升序分组，保留原值、零值和缺项。成功无明细时返回 `data.rowCount=0` 和空的 `data.days`。

| 请求的指标字段 | 含义 |
| --- | --- |
| `newImpressionUv`、`clickUv`、`newAlipayInshopUv` | 曝光新客数、进店新客数、支付新客数。 |
| `newCartInshopUv`、`newItemColInshopUv`、`newAlipayInshopAmt` | 新客加购人数、新客收藏人数、新客成交金额。 |
| `newCtr`、`newCvr`、`newRoi` | 新客点击率、新客转化率、新客投入产出比，计算口径沿用平台。 |
| `adPv`、`click`、`charge`、`ctr`、`ecpc` | 展现量、点击量、花费、点击率、平均点击花费。 |

## 接口与分页

- **请求**　`POST https://one.alimama.com/report/query.json`。固定 `rptType=coupon`、`queryDomains=["adgroup","coupon","date","campaign"]`、`bizCodeIn=["onebpSearch"]`、`needCountAccelerate=false`、`splitType=day`、`unifyType=zhai` 和 `effectEqual=15`。Ecom 在指定容器里完成认证。
- **响应**　要求 `info.ok=true` 且 `data.list` 为数组。每页最多 20 行，按首页 `data.count` 校验各页应有行数，后续以绝对 `offset` 继续读取。翻页前随机等 1 至 2 秒，页长不符时随机等 2 至 3 秒再读一次。实现以 `thedate`、`adgroupId`、`couponTypeName`、`campaignId` 组成行键，`couponTypeName` 为网页权益类型列的取值字段。
- **恢复**　平台限流、会话验证或分页持续不完整时按错误和失败页回执处理，恢复后沿用原店铺和日期。

验收覆盖 Ecom Dev 与网页的空报表对照，以及合成数据的不同权益类型、分日、翻页和尾页。真实非空明细的字段及分页待有投放样本时对照。

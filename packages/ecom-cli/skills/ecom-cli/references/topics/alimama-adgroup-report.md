# 万相台单元报表

**页面**　万相台 AI 无界 → 报表 → 基础报表 → 单元报表 → 单元数据明细

**简称**　万相台单元报表、万相台单元数据明细、万相台单元分日报表

固定全选单元、时间和计划，沿用页面的关键词推广、末次点击归因、15 天累计数据和分日粒度。一行对应一个统计日、推广单元和推广计划。

## 输入与取数

| 输入 | 说明 |
| --- | --- |
| 店铺 | `--container` 指定唯一准确的店铺名称或稳定容器 ID，使用该容器的万相台会话。 |
| 报表 | `--report adgroup` 选择单元分日明细。 |
| 单日 | `--date YYYY-MM-DD`。 |
| 日期范围 | `--start-date YYYY-MM-DD --end-date YYYY-MM-DD`，包含首尾两天，使用 Asia/Shanghai 日历日期。 |
| Ecom 实例 | 多实例环境通过 `--profile` 或 `--instance` 固定。浏览器需支持注册万相台报表原生读取。 |

用 `sycm schema --operation alimama.report --json` 查看 `operation.pageQueries.adgroup`。将示例店铺名称替换为实际容器。

```text
ecom-cli sycm run --operation alimama.report --report adgroup --container "示例店铺" --date 2026-12-04 --json
ecom-cli sycm run --operation alimama.report --report adgroup --container "示例店铺" --start-date 2026-12-03 --end-date 2026-12-04 --json
```

核对 `reportType=adgroup`、`period`、`data.rowCount` 和分页回执。平台明细在 `data.days[].rows[]`，按有明细的日期升序分组。保留原值、零值和缺项，金额对照使用页面显示精度。

| 字段 | 含义 |
| --- | --- |
| `thedate` | 统计日期。 |
| `adgroupId`、`adgroupName` | 推广单元 ID 和名称。 |
| `campaignId`、`campaignName` | 推广计划 ID 和名称。 |
| `adPv`、`click`、`charge`、`ctr`、`ecpc` | 展现量、点击量、花费（元）、点击率、平均点击花费（元）。 |
| `alipayInshopAmt`、`alipayInshopNum`、`cvr` | 总成交金额（元）、总成交笔数、点击转化率。 |
| `cartInshopNum`、`itemColInshopNum`、`shopColDirNum`、`colNum`、`itemColInshopCost` | 购物车、宝贝收藏、店铺收藏、收藏合计、宝贝收藏成本（元）。 |

## 接口与分页

- **请求**　`POST https://one.alimama.com/report/query.json`。固定 `rptType=adgroup`、`queryDomains=["adgroup","date","campaign"]`、`bizCodeIn=["onebpSearch"]`、`splitType=day`、`unifyType=zhai` 和 `effectEqual=15`。Ecom 在指定容器中完成认证。
- **响应**　要求 `info.ok=true` 且 `data.list` 为数组。首页用 `data.count` 记录总行数。页长 20，按绝对 `offset` 串行读取，后续页启用 `byPageWithoutCount=true`。CLI 按首页总行数校验各页应有的行数，同时校验日期、单元和计划 ID 及组合是否重复。翻页前随机等待 1 至 2 秒，页长不符时随机等待 2 至 3 秒后复读一次。
- **恢复**　平台限流、会话验证或分页持续不完整时按错误和失败页回执处理，恢复后沿用原店铺和日期。

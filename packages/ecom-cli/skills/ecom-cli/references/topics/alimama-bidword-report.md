# 万相台关键词报表

**页面**　万相台 AI 无界 → 报表 → 基础报表 → 关键词报表 → 关键词数据明细

**简称**　万相台关键词报表、万相台关键词数据明细、万相台关键词分日报表

固定全选关键词／词包、时间、计划和单元，沿用关键词推广、末次点击归因、15 天累计数据和分日粒度。一行对应一个统计日、关键词或词包、计划和单元的组合。页面另有独立的「店铺直达数据明细」区块。

## 输入与取数

| 输入 | 说明 |
| --- | --- |
| 店铺 | `--container` 指定唯一准确的店铺名称或稳定容器 ID，使用该容器的万相台会话。 |
| 报表 | `--report bidword` 选择关键词分日明细。 |
| 单日 | `--date YYYY-MM-DD`。 |
| 日期范围 | `--start-date YYYY-MM-DD --end-date YYYY-MM-DD`，包含首尾两天，使用 Asia/Shanghai 日历日期。 |
| Ecom 实例 | 多实例环境通过 `--profile` 或 `--instance` 固定。浏览器需支持注册万相台报表原生读取。 |

用 `sycm schema --operation alimama.report --json` 查看 `operation.pageQueries.bidword`。将示例店铺名称替换为实际容器。

```text
ecom-cli sycm run --operation alimama.report --report bidword --container "示例店铺" --date 2026-12-04 --json
ecom-cli sycm run --operation alimama.report --report bidword --container "示例店铺" --start-date 2026-12-03 --end-date 2026-12-04 --json
```

核对 `reportType=bidword`、`period`、`data.rowCount` 和分页回执。平台明细在 `data.days[].rows[]`，按有明细的统计日期升序分组。保留原值、零值和缺项，金额对照使用页面显示精度。

| 字段 | 含义 |
| --- | --- |
| `thedate` | 统计日期。 |
| `bidWordType`、`bidwordId`、`originalWord`、`bidwordPkgId`、`bidwordPkgName` | 关键词或词包类型及标识。实测 `word` 为关键词，`wordPkg` 为词包。结合类型和对应名称读取。 |
| `campaignId`、`campaignName`、`adgroupId`、`adgroupName` | 推广计划和单元的 ID 和名称。 |
| `avgRank` | 平均排名。部分关键词和词包会缺少该值。 |
| `adPv`、`click`、`charge`、`ctr`、`ecpc` | 展现量、点击量、花费（元）、点击率、平均点击花费（元）。 |
| `alipayInshopAmt`、`alipayInshopNum`、`cvr` | 总成交金额（元）、总成交笔数、点击转化率。 |
| `cartInshopNum`、`itemColInshopNum`、`shopColDirNum`、`colNum`、`itemColInshopCost` | 购物车、宝贝收藏、店铺收藏、收藏合计、宝贝收藏成本（元）。 |

## 接口与分页

- **请求**　`POST https://one.alimama.com/report/query.json`。固定 `rptType=bidword`、`queryDomains=["word","date","campaign","adgroup"]`、`bizCodeIn=["onebpSearch"]`、`isKeyWordNotContainChase="true"`、`splitType=day`、`unifyType=zhai`、`effectEqual=15`，指标清单包含 `avgRank`。Ecom 在指定容器中完成认证。
- **响应**　要求 `info.ok=true` 且 `data.list` 为数组。首页用 `data.count` 确认总行数。选用网页支持的每页 100 行，按绝对 `offset` 串行读取，后续页启用 `byPageWithoutCount=true`。CLI 根据首页总行数逐页校验应有行数，用日期、关键词 ID、类型、词包 ID、计划 ID 和单元 ID 校验重复行。翻页前随机等待 1 至 2 秒，页长不符时随机等待 2 至 3 秒后复读一次。
- **恢复**　平台限流、会话验证或分页持续不完整时按错误和失败页回执处理，恢复后沿用原店铺和日期。

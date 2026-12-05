# 万相台计划报表

**页面**　万相台 AI 无界 → 报表 → 基础报表 → 计划报表 → 计划数据明细

**简称**　万相台计划报表、万相台计划数据明细、万相台计划分日报表

通过注册操作 `alimama.report` 查询「数据汇总周期」内的计划明细。固定全选计划和时间，时间粒度为分天。沿用页面的全部计划、末次点击归因和 15 天累计数据。一行对应一个统计日和一条推广计划。

## 输入与取数

| 输入 | 说明 |
| --- | --- |
| 店铺 | `--container` 指定唯一准确的店铺名称或稳定容器 ID，使用该容器的万相台会话。 |
| 报表 | `--report campaign` 选择计划分日模式。 |
| 单日 | `--date YYYY-MM-DD`。 |
| 日期范围 | `--start-date YYYY-MM-DD --end-date YYYY-MM-DD`，包含首尾两天，使用 Asia/Shanghai 日历日期。 |
| Ecom 实例 | 多实例环境通过 `--profile` 或 `--instance` 固定。浏览器需支持注册万相台报表原生读取。 |

使用 `sycm schema --operation alimama.report --json` 查看 `operation.pageQueries.campaign`。示例店铺名需替换为实际容器名称。

```text
ecom-cli sycm run --operation alimama.report --report campaign --container "示例店铺" --date 2026-12-04 --json
ecom-cli sycm run --operation alimama.report --report campaign --container "示例店铺" --start-date 2026-11-28 --end-date 2026-12-04 --json
```

`data.days[]` 按日期升序排列，每组含 `date` 和平台明细 `rows[]`。核对 `reportType=campaign`、日期范围及 `data.rowCount`，每页回执在 `pagination.operationIds`。结果按平台实际返回的日期分组，保留原值、零值和缺项。 同一天以单日或范围查询时，可按日期和计划 ID 对齐指标。行内 `countNum` 和关联的 `promotions` 列表以本次查询窗口为准，可能随窗口变化。金额按平台原值交付，对照页面金额时使用页面显示精度。

| 字段 | 页面口径 |
| --- | --- |
| `thedate` | 统计日期 |
| `campaignId`、`campaignName` | 推广计划 ID 和名称 |
| `adPv`、`click`、`charge`、`ctr`、`ecpc` | 展现量、点击量、花费（元）、点击率、平均点击花费（元） |
| `alipayInshopAmt`、`alipayInshopNum`、`cvr` | 总成交金额（元）、总成交笔数、点击转化率 |
| `cartInshopNum`、`itemColInshopNum`、`shopColDirNum`、`colNum`、`itemColInshopCost` | 购物车、宝贝收藏、店铺收藏、收藏合计、宝贝收藏成本（元） |

## 接口与分页

- **请求**　`POST https://one.alimama.com/report/query.json`。固定 `rptType=campaign`、`queryDomains=["campaign","date"]`、`splitType=day`、`unifyType=zhai`、`effectEqual=15`。Ecom 在指定容器里完成认证。
- **响应**　`info.ok=true` 且 `data.list` 为数组。首页用 `data.count` 确认总行数。以绝对偏移量 `offset` 串行取数，每页最多 20 行。后续页使用 `byPageWithoutCount=true`，该页的 `count` 可以为 0。两页之间随机等 1 至 2 秒；页长不符时随机等 2 至 3 秒复读一次。CLI 校验日期、计划 ID、重复行和总行数。
- **恢复**　平台限流、会话验证或分页持续不完整时按错误和失败页回执处理。恢复后沿用相同店铺和日期。

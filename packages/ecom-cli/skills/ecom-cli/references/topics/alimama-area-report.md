# 万相台地域报表

**页面**　万相台 AI 无界 → 报表 → 基础报表 → 地域报表 → 地域数据明细

**简称**　万相台地域报表、万相台地域数据明细、万相台地域分日报表

用注册操作 `alimama.report` 查询「数据汇总周期」内的地域明细。固定全选省份、城市、时间、计划，时间粒度为分天。沿用页面的全部计划、末次点击归因和 15 天累计数据。每行对应一个统计日、一个省市组合和一条推广计划。

## 输入与取数

| 输入 | 说明 |
| --- | --- |
| 店铺 | `--container` 指定唯一准确的店铺名称或稳定容器 ID，使用该容器的万相台会话。 |
| 报表 | `--report area` 选择地域分日模式。 |
| 单日 | `--date YYYY-MM-DD`。 |
| 自定义日期 | `--start-date YYYY-MM-DD --end-date YYYY-MM-DD`，包含首尾两天，以 Asia/Shanghai 日历日期为准。 |
| Ecom 实例 | 多实例环境通过 `--profile` 或 `--instance` 固定。浏览器需支持注册万相台报表原生读取。 |

使用 `sycm schema --operation alimama.report --json` 查看 `operation.pageQueries.area`。将示例中的店铺名替换为实际容器名称。

```text
ecom-cli sycm run --operation alimama.report --report area --container "示例店铺" --date 2026-12-04 --json
ecom-cli sycm run --operation alimama.report --report area --container "示例店铺" --start-date 2026-11-28 --end-date 2026-12-04 --json
```

`data.days[]` 按日期升序排列，每组有 `date` 和平台明细 `rows[]`。核对 `reportType=area`、日期和 `data.rowCount`，每页回执位于 `pagination.operationIds`。结果按平台实际返回的行分组，保留平台原值、零值和缺项。明细中的 `countNum` 属于该行取数窗口的计数，逐日读取时对应当天。整段日期的总行数使用 `data.rowCount`。

| 字段 | 页面口径 |
| --- | --- |
| `thedate` | 统计日期 |
| `provinceId`、`provinceName` | 省份 ID 和名称 |
| `cityId`、`cityName` | 城市 ID 和名称 |
| `campaignId`、`campaignName` | 推广计划 ID 和名称 |
| `adPv`、`click`、`charge`、`ctr`、`ecpc` | 展现量、点击量、花费（元）、点击率、平均点击花费（元） |
| `alipayInshopAmt`、`alipayInshopNum`、`cvr` | 总成交金额（元）、总成交笔数、点击转化率 |
| `cartInshopNum`、`itemColInshopNum`、`shopColDirNum`、`colNum`、`itemColInshopCost` | 购物车、宝贝收藏、店铺收藏、收藏合计、宝贝收藏成本（元） |

## 接口与分页

- **请求**　`POST https://one.alimama.com/report/query.json`，JSON 固定 `rptType=area`、`queryDomains=["province","city","date","campaign"]`、`splitType=day`、`unifyType=zhai`、`effectEqual=15`。Ecom 在指定容器里处理认证。
- **响应**　`info.ok=true` 且 `data.list` 为数组。多日查询按统计日依次执行。每个统计日的首页用 `data.count` 确认行数，以绝对偏移量 `offset` 串行读取，每页最多 100 行。所有页均使用 `byPageWithoutCount=false`，并核对同一统计日的总行数是否一致。页间及相邻统计日之间随机等待 1 至 2 秒。页长或总行数不符时，随机等待 2 至 3 秒复读一次。大页仍不一致时，随机等待后从同一偏移量按 20 行一页继续读取当日数据。CLI 校验四维标识和总行数。
- **恢复**　平台限流或会话验证时，按原生错误处理。恢复后复用原店铺和日期。分页持续不完整时返回失败页回执。

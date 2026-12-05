# 万相台人群报表

**页面**　万相台 AI 无界 → 报表 → 基础报表 → 人群报表 → 人群数据明细

**简称**　万相台人群报表、万相台人群数据明细、万相台人群分日报表

通过同一个已注册操作 `alimama.report` 选择人群报表。查询对应页面的「数据汇总周期」。明细固定全选人群、主体、时间、计划、单元，时间粒度固定为分天。沿用页面的全部计划、末次点击归因和 15 天累计数据。主体对应推广对象，保留平台返回的主体类型和标识。

## 输入与取数

| 输入 | 说明 |
| --- | --- |
| 店铺 | `--container` 指定唯一准确的店铺名称或稳定容器 ID，使用该容器的万相台会话。 |
| 报表 | `--report crowd` 选择人群分日模式。 |
| 单日 | `--date YYYY-MM-DD`。 |
| 自定义日期 | `--start-date YYYY-MM-DD --end-date YYYY-MM-DD`，包含首尾两天，使用 Asia/Shanghai 日历日期。 |
| Ecom 实例 | 多实例环境通过 `--profile` 或 `--instance` 固定。浏览器需支持注册万相台报表原生读取。 |

使用 `sycm schema --operation alimama.report --json` 查看 `operation.pageQueries.crowd` 的口径。示例中的店铺名替换为实际容器名称。

```text
ecom-cli sycm run --operation alimama.report --report crowd --container "示例店铺" --date 2026-12-04 --json
ecom-cli sycm run --operation alimama.report --report crowd --container "示例店铺" --start-date 2026-11-28 --end-date 2026-12-04 --json
```

`data.days[]` 按日期升序排列，每组有 `date` 和平台明细 `rows[]`。核对 `reportType=crowd`、请求日期及 `data.rowCount`，每页回执在 `pagination.operationIds`。无明细的日期没有分组，空报表是零行和空数组。保留平台原值、零值和缺项。

| 字段 | 页面口径 |
| --- | --- |
| `thedate` | 统计日期 |
| `bpCrowdId`、`crowdName`、`crowdType` | 人群 ID、名称、类型 |
| `promotionId`、`promotionName`、`subPromotionTypeName` | 主体 ID、名称、类型 |
| `campaignId`、`campaignName` | 推广计划 ID、名称 |
| `adgroupId`、`adgroupName` | 推广单元 ID、名称 |
| `adPv`、`click`、`charge`、`ctr`、`ecpc` | 展现量、点击量、花费（元）、点击率、平均点击花费（元） |
| `alipayInshopAmt`、`alipayInshopNum`、`cvr` | 总成交金额（元）、总成交笔数、点击转化率 |
| `cartInshopNum`、`itemColInshopNum`、`shopColDirNum`、`colNum`、`itemColInshopCost` | 购物车、宝贝收藏、店铺收藏、收藏合计、宝贝收藏成本（元） |

## 接口与分页

- **请求**　`POST https://one.alimama.com/report/query.json`。JSON 固定 `rptType=crowd`、`queryDomains=["crowd","promotion","date","campaign","adgroup"]`、`splitType=day`、`filterAppendSubwayChannel=true`、`filterNullCrowdSubwayTag=true`、`unifyType=zhai`、`effectEqual=15`。Ecom 在指定容器里处理认证。
- **响应**　`info.ok=true` 且 `data.list` 为数组。首页用 `data.count` 定总行数。CLI 以 40 行上限按 `offset` 串行翻页，后续页使用 `byPageWithoutCount=true` 且该页的 `count` 可为 0。相邻页随机等待 1 至 2 秒，遇页长不符随机等待 2 至 3 秒复读一次。校验五维标识、日期和总行数。
- **恢复**　如遇平台限流或登录验证，按原生错误处理，恢复后沿用原店铺和日期。分页持续不完整时返回失败页回执。

# 万相台实时报表

**页面**　万相台 AI 无界 → 报表 → 基础报表 → 实时报表 → 实时数据明细

**简称**　万相台实时报表、万相台实时数据明细、万相台实时分小时报表

固定全选营销场景、计划、时间和原二级场景，沿用页面的全部营销场景及末次点击归因。实时数据明细固定上海时区当天，按小时返回。上方周期对比是独立的汇总区块。

## 输入与取数

| 输入 | 说明 |
| --- | --- |
| 店铺 | `--container` 指定唯一准确的店铺名称或稳定容器 ID，使用该容器的万相台会话。 |
| 报表 | `--report real_time` 选择实时小时明细。 |
| 日期 | 自动使用上海时区当天。显式传入 `--date` 时使用当天的 `YYYY-MM-DD`。页面明细的日期范围为当天，粒度固定为小时。 |
| Ecom 实例 | 多实例环境使用 `--profile` 或 `--instance` 固定。浏览器需支持注册万相台报表原生读取。 |

用 `sycm schema --operation alimama.report --json` 查看 `operation.pageQueries.real_time`。将示例店铺替换为实际容器。

```text
ecom-cli sycm run --operation alimama.report --report real_time --container "示例店铺" --json
```

核对 `period.grain=hour`、`data.rowCount` 和分页回执。明细位于当天的 `data.days[0].rows`，每行保留平台小时戳 `thedate`（`YYYY-MM-DD HH:00`）和 `hourId`。仅返回平台有明细的小时和组合。成功无明细时返回 `data.rowCount=0` 和空的 `data.days`。

| 字段 | 含义 |
| --- | --- |
| `thedate`、`hourId` | 统计日期与小时、小时编号。 |
| `sceneId`、`scene1Name` | 营销场景 ID 和名称。 |
| `campaignId`、`campaignName` | 推广计划 ID 和名称。 |
| `originalSceneId`、`originalSceneName` | 原二级场景 ID 和名称。 |
| `adPv`、`click`、`charge`、`ctr`、`ecpc` | 展现量、点击量、花费、点击率、平均点击花费。 |
| `alipayInshopAmt`、`alipayInshopNum`、`cvr` | 总成交金额、总成交笔数、点击转化率。 |
| `cartInshopNum`、`itemColInshopNum`、`shopColDirNum`、`colNum`、`itemColInshopCost` | 购物车、宝贝收藏、店铺收藏、收藏合计及宝贝收藏成本。 |

页面提示实时数据可能延时 1 至 2 小时，且统计范围排除货品全站推广、超播券、超播全站推。保留平台原值、零值与缺项。对照网页时使用同一条件，并记录各自查询时点。

## 接口与分页

- **请求**　`POST https://one.alimama.com/report/query.json`。固定 `rptType=real_time`、`queryDomains=["scene","campaign","date","original_scene"]`、`splitType=hour`、`fromRealTime=true`、`needCountAccelerate=false`、`unifyType=zhai`；起止日期都为上海时区当天，认证由 Ecom 容器完成。
- **响应**　要求 `info.ok=true` 且 `data.list` 为数组。每页最多 20 行，按绝对 `offset` 读取，每页复核 `data.count` 和实际页长。CLI 校验小时戳，以及小时、营销场景、计划和原二级场景的组合是否重复。
- **节奏与恢复**　页间随机等 1 至 2 秒，页长或总数不符时随机等 2 至 3 秒后复读一次。平台限流、会话验证或持续不完整时以失败页回执处理。

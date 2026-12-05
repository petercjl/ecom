# 万相台商品报表

**页面**　万相台 AI 无界 → 报表 → 商品报表 → 商品数据明细

**简称**　万相台商品报表、万相台商品数据明细、万相台商品分日报表

查询对应页面的「数据汇总周期」。维度固定为商品、计划、时间，时间粒度固定为分天。采用全部营销场景、全部计划、末次点击归因和 15 天累计数据。每行保留平台返回的日期、商品、推广计划和业务指标。

## 输入与取数

| 输入 | 说明 |
| --- | --- |
| 店铺容器 | `--container` 接受稳定容器 ID 或唯一准确的账号名称，使用该店铺的万相台会话。 |
| 单日 | `--date YYYY-MM-DD`。 |
| 自定义时间范围 | `--start-date YYYY-MM-DD --end-date YYYY-MM-DD`，包含首尾两日，以 Asia/Shanghai 日历日期为准。 |
| Ecom 实例 | 多实例环境用 `--profile` 或 `--instance` 固定目标。浏览器需支持已注册的万相台报表原生读取。 |

通过 `sycm schema --operation alimama.report --json` 查看商品分日报表模式。示例中的店铺名替换为实际容器名称。

```text
ecom-cli sycm run --operation alimama.report --report item_promotion --container "示例店铺" --date 2026-12-03 --json
ecom-cli sycm run --operation alimama.report --report item_promotion --container "示例店铺" --start-date 2026-11-27 --end-date 2026-12-03 --json
```

`data.days[]` 按日期升序排列，每组包含 `date` 和原始 `rows[]`。日期组来自平台实际返回的行。空报表返回 `rowCount: 0` 和空的 `days`。核对 `data.rowCount`、各组行数与 `pagination.pageCount`，各次原生读取回执在 `pagination.operationIds`。指标以平台原值交付，保留零值、缺项和空值的区别。

| 字段 | 页面口径 |
| --- | --- |
| `thedate`、`promotionId`、`promotionName` | 统计日期、商品 ID、商品名称 |
| `campaignId`、`campaignName` | 推广计划 ID、名称 |
| `adPv`、`click`、`charge` | 展现量、点击量、花费（元） |
| `ctr`、`ecpc`、`cvr` | 点击率、平均点击花费（元）、点击转化率。原始比率为小数，例如 `0.05792` 对应页面的 5.79%。 |
| `alipayInshopAmt`、`alipayInshopNum` | 总成交金额（元）、总成交笔数 |
| `cartInshopNum`、`itemColInshopNum`、`shopColDirNum` | 总购物车数、收藏宝贝数、收藏店铺数 |
| `colNum`、`itemColInshopCost` | 收藏合计、宝贝收藏成本（元） |

## 接口与分页

- **操作**　`alimama.report`。使用 `sycm run --report item_promotion` 和单日或起止日期选择商品分日模式，按完整口径自动分页。只传日期也会选择商品报表。
- **请求**　`POST https://one.alimama.com/report/query.json`，JSON 请求体。固定 `bizCode=universalBP`、`rptType=item_promotion`、`queryDomains=["promotion","campaign","date"]`、`splitType=day`、`subPromotionTypes=["ITEM"]`、`unifyType=zhai`、`effectEqual=15`。日期模式使用报表的固定字段和筛选。需要其他报表类型时，按相应的业务契约查询。Ecom 在指定容器内处理万相台认证。
- **响应**　成功要求 `info.ok=true` 且 `data.list` 为数组。首页用 `data.count` 确定总行数。每页最多 40 行，后续页传入 `offset` 及 `byPageWithoutCount=true`。后续响应的 `count` 可为 0。CLI 校验每页行数、日期范围和商品及计划 ID，前一页读取完成后，随机等待 1 至 2 秒再读下一页。页长不符时随机等待 2 至 3 秒复读一次。持续不一致时返回 `BUSINESS_RESPONSE_INVALID` 和失败页回执。
- **恢复**　会话未准备好时，按原生错误在同一个 Ecom 店铺容器完成万相台授权，再恢复原日期查询。平台要求人工验证时在该容器完成验证。核对返回的实例和容器后再使用业务结果。

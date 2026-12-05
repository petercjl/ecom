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
- **响应**　成功要求 `info.ok=true` 且 `data.list` 为数组。首页用 `data.count` 确定总行数。每页最多 40 行，后续页传入 `offset` 及 `byPageWithoutCount=true`。后续响应的 `count` 可为 0。CLI 串行校验页长、原请求日期和日期 × 商品 × 计划组合，正常翻页间隔为 1 至 2 秒。首页总数和行数均为 0 时交付空报表。

## 异常恢复与交付

1. 页长不符时，CLI 等待 2 至 3 秒，用原参数复读一次。后续页仍不符时，整次查询最多增加一次带总数的复读。CLI 再等待 2 至 3 秒，以相同 `offset` 和 `pageSize` 查询，将 `byPageWithoutCount` 设为 `false`。
2. 带总数复读的总数和页长分别与首页总数和当前预期页长一致后，CLI 接受该页并恢复正常翻页。成功结果中 `pagination.pageCount` 统计有效页，`pagination.operationIds` 按请求顺序保留重试回执。
3. 页长或总数持续不一致时，CLI 返回 `BUSINESS_RESPONSE_INVALID`。读取 `error.operationId` 与 `error.diagnostics`，核对日期、失败偏移、原始总数、预期页长和各次请求的实际行数及回执。将本次取数标为失败并交付失败范围。待源端状况确认后，可重新执行原实例、容器、日期与口径的查询。
4. 遇到登录失效、权限不足、人工验证或限流时，按返回状态暂停。需要人工验证时交给用户在原容器完成，恢复后再执行原查询。结果完整时核对实例、容器、日期和总行数后交付。

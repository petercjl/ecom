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

通过 `sycm schema --operation alimama.report --json` 查看商品分日报表模式。`operation.pageQueries.item_promotion.metricGroups` 列出页面 10 个分组及各字段键对应的中文名，`operation.pageQueries.item_promotion.requestedFields` 列出按请求顺序排列的 68 个指标键。示例中的店铺名替换为实际容器名称。

```text
ecom-cli sycm run --operation alimama.report --report item_promotion --container "示例店铺" --date 2026-12-03 --json
ecom-cli sycm run --operation alimama.report --report item_promotion --container "示例店铺" --start-date 2026-11-27 --end-date 2026-12-03 --json
```

`requestedFields` 是成功 JSON 的顶层数组，记录本次每页实际发送的 68 个指标键。即使平台只返回维度或整份报表没有数据，成功结果也包含该数组。用它核对请求口径。

`data.days[]` 按日期升序排列，每组包含 `date` 和平台原始 `rows[]`。每行保留维度字段、业务指标和 `imgUrl` 等随行属性。指标按平台原值交付，缺键、`null` 与 `0` 分别保留。例如 `shopColInshopCost` 可能只在部分行出现。空报表返回 `data.rowCount: 0` 和空的 `data.days`。

核对 `data.rowCount` 与日期组行数，以及 `pagination.pageCount` 和 `pagination.operationIds`。各次原生请求共用相同的指标范围。

## 接口与分页

- **操作**　`alimama.report`。使用 `sycm run --report item_promotion` 和单日或起止日期选择商品分日模式，按完整口径自动分页。只传日期也会选择商品报表。
- **请求**　`POST https://one.alimama.com/report/query.json`，JSON 请求体。固定 `bizCode=universalBP`、`rptType=item_promotion`、`queryDomains=["promotion","campaign","date"]`、`splitType=day`、`subPromotionTypes=["ITEM"]`、`unifyType=zhai`、`effectEqual=15`。日期模式以 `queryFieldIn` 显式请求页面全部 68 个指标。其他报表类型使用各自的业务契约。Ecom 在指定容器内处理万相台认证。
- **响应**　成功要求 `info.ok=true` 且 `data.list` 为数组。首页用 `data.count` 确定总行数。每页最多 40 行，后续页传入 `offset` 及 `byPageWithoutCount=true`。后续响应的 `count` 可为 0。CLI 串行校验页长、原请求日期和日期 × 商品 × 计划组合，正常翻页间隔为 1 至 2 秒。首页总数和行数均为 0 时交付空报表。

## 异常恢复与交付

1. 页长不符时，CLI 等待 2 至 3 秒，用原参数复读一次。后续页仍不符时，整次查询最多增加一次带总数的复读。CLI 再等待 2 至 3 秒，以相同 `offset` 和 `pageSize` 查询，将 `byPageWithoutCount` 设为 `false`。
2. 带总数复读的总数和页长分别与首页总数和当前预期页长一致后，CLI 接受该页并恢复正常翻页。成功结果中 `pagination.pageCount` 统计有效页，`pagination.operationIds` 按请求顺序保留重试回执。
3. 页长或总数持续不一致时，CLI 返回 `BUSINESS_RESPONSE_INVALID`。读取 `error.operationId` 与 `error.diagnostics`，核对日期、失败偏移、原始总数、预期页长和各次请求的实际行数及回执。将本次取数标为失败并交付失败范围。待源端状况确认后，可重新执行原实例、容器、日期与口径的查询。
4. 遇到登录失效、权限不足、人工验证或限流时，按返回状态暂停。需要人工验证时交给用户在原容器完成，恢复后再执行原查询。结果完整时核对实例、容器、日期和总行数后交付。

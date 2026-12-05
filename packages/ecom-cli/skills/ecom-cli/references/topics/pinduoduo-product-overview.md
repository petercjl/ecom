# 拼多多商品概况

## 业务位置

拼多多商家后台 → 商品数据 → 商品概况。页面地址为 `https://mms.pinduoduo.com/sycm/goods_effect`。读取上方指标卡和趋势图。

## 调用

```text
ecom-cli pinduoduo product-overview --container <拼多多店铺容器> --date 2026-12-03 --json
ecom-cli pinduoduo product-overview --container <拼多多店铺容器> --start-date 2026-12-01 --end-date 2026-12-03 --json
```

单日或含首尾的日期区间二选一，按北京时间。指定的日期须在商家后台日历可选范围内。当天为平台实时累计，昨日为分时趋势，其余用自定义日历的期间汇总及分日趋势。自定义日期即使只有一天，也采用页面自定义筛选的口径。

使用带本机 CDP 配置的 Ecom Dev 和 Tesseract 英文 OCR。CLI 在指定店铺容器开启临时标签，通过页面正常日期筛选读取平台显示的指标卡，并接收该页实际返回的趋势。CLI 会核对页面显示的期间。缺记录和无法可靠读取的值分别通过 `trendComplete`、`unread` 和 `businessStatus` 报告。

## 平台响应与指标

观察到的请求均为 `POST https://mms.pinduoduo.com/sydney/api/goodsDataShow/<接口名>`，平台成功条件为 `success=true`、`errorCode=1000000`。

| 接口名 | 请求业务参数 | 结果 |
| --- | --- | --- |
| `queryGoodsPageOverviewForMms` | 实时模式由页面发起 | `result.todayData`、`result.todayList` 等 |
| `queryGoodsPageOverView` | 昨日传 `queryType=0`、`queryDate`。自定义传 `queryType=7`、`startDate`、`endDate`、`queryDate=endDate` | `result` 的总览指标及对比，界面显示的数字取自指标卡 |
| `queryGoodsDataDayTrendForMms` | `statDate` | `result[]`，时间点为 `statHr`。当前签名读取操作为 `data.pinduoduo-product-overview-hourly` |
| `queryGoodsPagePlnOstListByDate` | `queryType=7`、`startDate`、`endDate`、`queryDate=endDate` | `result[]`，日期为 `statDate`。平台可能附带额外周期，CLI 按请求区间筛选 |

页面自行携带平台的会话和请求校验材料。Dev 的原生直连对历史汇总返回 `3000000 非法请求`，因此汇总走商家页面，保留平台期间口径。

| 字段 | 对应指标卡 |
| --- | --- |
| `guv` | 商品访客数 |
| `gpv` | 商品浏览量 |
| `goodsFavCnt` | 商品收藏用户数 |
| `vstGoodsCnt` | 被访问商品数 |
| `payOrdrAmt` | 成交金额 |
| `payOrdrCnt` | 成交订单数 |
| `payOrdrUsrCnt` | 成交买家数 |
| `payUvRto` | 成交转化率 |

`summary` 保留卡片显示值和标注单位。趋势保留平台返回的业务字段原值，包括分时或分日时间点和可用对比字段。区间汇总直接读取页面显示值。

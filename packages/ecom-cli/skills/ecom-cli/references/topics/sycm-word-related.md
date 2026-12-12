# 生意参谋搜索词相关分析

页面入口为生意参谋 → 市场 → 搜索排行 → 搜索词详情 → 相关分析。操作为 `word.related`，通过已登录的淘宝／天猫容器调用 `GET /mc/mq/mkt/keyword/relate/analysis.json`。

## 输入

| 参数 | 口径 |
|---|---|
| `keyWord` | 必填，输入一个搜索词。 |
| `dateRange`、`dateType` | 默认查询北京时间最近 30 个完整自然日，`dateType=recent30`。默认首请求出现平台的未分页空响应时，尝试结束日提前一天的同长度区间。指定时间时传 `YYYY-MM-DD\|YYYY-MM-DD` 和对应口径，单日使用 `day`。 |
| `rankType` | `related` 为相关热搜词（默认），`bluesea` 为相关蓝海词。按该次选择的榜单获取平台返回的全部词。 |
| `cycleFlag` | `cycle` 为环比（默认），`yearSync` 为年同比。 |
| `orderBy`、`order` | 默认 `seIpvUvHits`、`desc`，按搜索人气降序。 |
| `marketVersion`、`device` | 默认 `free`、`"0"`。 |
| `pageSize` | 全量查询默认 20，允许 1 至 20。 |
| `page` | 省略时串行拉取全部页。明确传入时只读该页，沿用单页默认 10 条。 |

## 输出和完整性

结果是结构化 JSON。默认全量取数时，`data.data.data` 按首次出现顺序合并原始词记录，`data.data.recordCount` 是平台上报总数，`pages[].response` 保留各次分页响应及外层字段，`queryPeriod` 标明实际区间。分页请求之间随机间隔 1.8 至 3 秒。若页面间有重复词，首轮结束后对涉及页面最多补读一次。补读响应标为 `recovery`。检查 `pagination.complete` 和实收数量再使用全量结果。限流、验证或总数变化会停止后续读取，保留已读数据并标明中断页。

已核对的原始字段包括 `relatedSekeyword`（词），`seIpvUvHits`（搜索人气），`clickThroughRate`（点击率），`payConvRate`（支付转化率），`payByrCnt`（支付买家数），`simWeight`（需求供给比），`tmaoClickRatio`（天猫商品点击占比）和 `freeClkRate`。保留各指标的 `value`、`cycleCrc` 及平台返回的其他字段。区间字符串、数值和缺项按原样交付。

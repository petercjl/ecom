# 千牛我的商品

## 业务位置与口径

千牛商家后台 → 商品 → 商品管理 → 我的商品 → 出售中。入口为 [千牛出售中商品](https://myseller.taobao.com/home.htm/SellManage/on_sale)。该表展示指定店铺的在售商品，包含商品 ID、标题、缩略图链接、价格、库存、累计销量、30 日销量、质量分、创建时间和商品状态。店铺页面有「发布时间」列时一并读取。页面为其他状态提供标签和管理操作。

- `createdAt` 对应页面「创建时间」。即使接口使用 `upShelfDate_m` 作为组件名，也沿用对应列的页面口径。
- `publishedAt` 对应页面独立的「发布时间」。没有这列或平台没有给值时返回 `null`。平台未在页面标注该时间是否为历史首次发布，两列按各自原值返回。
- 列表时间为页面展示的本地字符串。价格保留页面格式，整数型库存和销量返回数值。质量分分别返回基础分、扶优分及页面原文。未覆盖或未给数值的字段保留缺项。

## CLI 调用

```text
ecom-cli taobao qianniu-products --container <店铺容器> --json
ecom-cli taobao qianniu-products --container <店铺容器> --item-ids <商品ID,商品ID> --json
ecom-cli taobao qianniu-products --container <店铺容器> --all --json
```

`--title`、`--item-ids` 和 `--seller-code` 分别对应商品标题、商品 ID 和商家编码搜索，默认读取第一页。用 `--pages` 读取从第一页开始指定的页数（最多 40 页）。用 `--all` 逐页读取全部匹配内容，每次最多 800 件，超出时缩小筛选范围。每页以表格显示的 20 条为准，按页面提供的总数停止。CLI 逐页执行并核对页码，发现读到重复商品或总数变化时报告分页状态变化。

要求所选 Ecom 实例通过 `doctor` 报告 `qianniuProductsProtocol=1`。Ecom 用指定容器的后台页面读取商品表，取数过程保持现有窗口和标签。结果包含实例、容器、查询条件、分页覆盖、逐页商品、可见标签对照和后台资源清理状态。需要重新登录时，单独记录登录准备。平台已有的安全验证按平台提示处理。

## 9223 观察到的页面接口

页面初始化发出 `POST https://h5api.m.taobao.com/h5/mtop.tmall.sell.pc.manage.render/1.0/` 获取表单结构。列表查询由同一商家页面发出 `POST https://h5api.m.taobao.com/h5/mtop.tmall.sell.pc.manage.async/1.0/`。以下是用于匹配列表流量的业务参数，协议和认证由平台页面处理。

| 字段 | 已观察到的业务值 |
| --- | --- |
| 表单 `data.url` | `/tmall/manager/table.htm` |
| `data.jsonBody.tab` | `on_sale` |
| `data.jsonBody.pagination` | `current` 从 1 开始，`pageSize` 为 20 |
| `data.jsonBody.filter` | 默认空对象。商品 ID 查询为 `queryItemId` 字符串 |
| `data.jsonBody.filtertab`、`data.jsonBody.table` | 空字符串、空对象，页面根据筛选和排序生成 |

外层 `ret` 为 `SUCCESS`，将 `data.result` 解析成 JSON 后校验 `success: true`。分页来自 `data.pagination`，行位于 `data.table.dataSource`，列名位于 `data.table.column`。

| 行字段 | 页面含义 |
| --- | --- |
| `itemId`、`itemDesc` | 商品 ID 和标题区 |
| `managerPrice.currentPrice`、`managerQuantityNew.text` | 价格、库存 |
| `soldQuantity_m`、`monthlySoldQuantity.value` | 累计销量、30 日销量 |
| `diagnoseInfoV3` | 基础分、扶优分和相关提示 |
| `upShelfDate_m.value`、`upShelfDate_m.status.text` | 创建时间、商品状态，已对照 9223 店铺列头 |
| 页面独立「发布时间」 | 在目标正式版店铺的页面上观察到。由 CLI 按实际列名读取 |

9223 样本的「创建时间」与原截图对照一致。正式版验收店铺的两列时间在同一商品上可以不同。

# 商品首次上架时间

## 对应页面

生意参谋 → 商品 → 商品排行 → 观数 → 智能选款 → 源数据 → 上架时间列。

观数按商品 ID 合并生意参谋排行和万相台商品物料。这里的「上架时间」取万相台物料的 `firstStartsTime`，页面展示日期部分。选择的统计范围影响排行，首次上架时间是单个商品的属性。取数范围以店铺在万相台该推广场景可选的商品为准。

## 用 ecom-cli 读取

操作 ID 为 `alimama.item-first-listed`。要求 Ecom 浏览器包含该只读路由。先按名称或 ID 选定店铺容器，使用 `sycm schema --operation alimama.item-first-listed --json` 查看当前契约。

```text
ecom-cli sycm run --operation alimama.item-first-listed --container <店铺容器> --params-json '{"offset":0,"pageSize":50}' --json
```

| 输入 | 含义 | 范围 |
| --- | --- | --- |
| `offset` | 跳过的记录数 | 从 0 开始，默认 0 |
| `pageSize` | 每页请求条数 | 1 至 200，默认 50 |

按返回的 `data.data.count` 和每页实际条数分页。下一页的 `offset` 增加当前页实际条数。达到总量或收到空页即停止。如总量与实际覆盖不一致，报告已读范围。按字符串形式的 `itemId` 匹配目标商品。接口没有返回日期时保留缺项。

会话未登录时，在同一实例和容器用 `shops open-login` 恢复千牛登录，回读确认到达商家工作台，再用 `sycm open --operation alimama.item-first-listed` 重新打开万相台入口并执行原查询。万相台登录验证或权限问题以该服务实际结果为准。

## 接口契约

`POST https://one.alimama.com/material/item/findPage.json`，请求体为 JSON。浏览器在选定容器初始化万相台会话，设置查询参数 `bizCode=onebpDisplay` 以及浏览器托管的 `csrfId`。

| 请求体字段 | 本能力使用的值 |
| --- | --- |
| `offset`、`pageSize` | 调用方分页参数 |
| `bizCode` | `onebpDisplay` |
| `needQualification` | `true` |
| `materialType` | `1` |
| `promotionScene` | `promotion_scene_display_laxin` |
| `itemSelectedMode` | `user_define` |
| `subPromotionType`、`promotionType` | `item` |

| 原始响应路径 | CLI 结果路径 | 含义 |
| --- | --- | --- |
| `data.count` | `data.data.count` | 平台返回的查询总条数 |
| `data.list[]` | `data.data.list[]` | 平台商品物料，CLI 保留所有业务字段 |
| `data.list[].itemId` | `data.data.list[].itemId` | 商品 ID，用于对齐同一件商品 |
| `data.list[].firstStartsTime` | `data.data.list[].firstStartsTime` | 首次上架时间。样本格式为 `YYYY-MM-DD HH:mm:ss`，原值未附时区。页面直接使用日期部分 |

验收要求 HTTP 成功、平台业务成功、计数和商品列表均可读。浏览器路由不支持、认证初始化失败和平台业务拒绝按各自错误返回。商品未出现在本次分页覆盖内时，可继续分页核对覆盖范围。

# 在 Skill 中使用生意参谋商品报表

适合做商品周报、流量诊断、退款分析等需要反复取数的 Skill。报表都在 **生意参谋 → 自助分析 → 取数报表 → 商品**。应用 Skill 决定查哪张表、如何分析、交什么报告。Ecom CLI 负责找到店铺、按指定口径取完整数据，并清理本次临时报表。

## 先写清楚业务需求

可以把这段发给 Agent，请它按自己的业务场景改写。

> 帮我创建一个商品流量复盘 Skill。
>
> 1. **输入** — 我指定的 Ecom 淘宝店铺。默认看最近 7 个完整自然日、全店商品。
> 2. **取数** — 用 Ecom 获取「生意参谋 → 自助分析 → 取数报表 → 商品 → 流量来源」的逐日数据。
> 3. **分析** — 找出访客数和支付金额变化最大的商品，看看变化主要来自哪些流量来源。用实际数据说明变化，把可能原因和已经确认的事实分开写。
> 4. **输出** — 交一份 HTML，先列「发生了什么」，再写「可能的原因和可以做的动作」。附上统计日期、流量归因口径和原始数据文件。

## 找到对应的报表命令

在已安装的 Ecom 配套 Skill 中发现 CLI 入口，核对 `version --json` 和 `capabilities --json`。以下命令按 `@lumyne/ecom-cli@0.6.10` 的接口编写。运行报表还需要 Ecom 浏览器支持相应原生能力，可用 `doctor --json` 确认。示例中的 `ecom-cli` 代表当前宿主实际选用的 CLI 入口。

| 商品下的报表 | 命令组 | `--dataset` |
| --- | --- | --- |
| 经营投产比 | `sycm item-roi` | 省略 |
| 整体 | `sycm item-overall` | 省略 |
| SKU | `sycm item-report` | `sku` |
| 连带 | `sycm item-report` | `bundle` |
| 流量来源(新版) | `sycm item-report` | `traffic-source-new` |
| 流量来源详情(新版) | `sycm item-report` | `traffic-detail-new` |
| 流量来源分人群(新版) | `sycm item-report` | `traffic-audience-new` |
| 流量来源 | `sycm item-report` | `traffic-source` |
| 流量来源详情 | `sycm item-report` | `traffic-detail` |
| 流量来源分人群 | `sycm item-report` | `traffic-audience` |
| 整体退款分布 | `sycm item-report` | `refund-overall` |
| 已完结退款 | `sycm item-report` | `refund-completed` |
| 退款时间分布 | `sycm item-report` | `refund-time` |
| 退款后状态分布 | `sycm item-report` | `refund-status` |
| 退款原因分布 | `sycm item-report` | `refund-reason` |
| 流失竞店分布 | `sycm item-report` | `lost-competing-shops` |
| 退款SKU分布 | `sycm item-report` | `refund-sku` |

三组命令都提供 `catalog`、`create`、`read`、`cleanup`。`sycm item-report list --json` 可查看使用 `--dataset` 的 15 张表及其完整页面路径。用户说「流量来源」时，按表名选 `traffic-source`。用户只说「帮我看流量」，而多个表都合理时，先确认要看的表或分析口径。

## 选好店铺、日期和筛选

| 要选择的内容 | 在 Skill 中怎么处理 |
| --- | --- |
| 店铺 | 用 `containers list --json` 找到名称完全匹配且唯一的容器。匹配不唯一时请用户确认。记录已选实例和容器 ID，后续每一步都用同一组 ID。 |
| 日期 | 最近 7 天默认按北京时间取截至昨天的 7 个完整自然日。用 `--start-date`、`--end-date` 指定起止日，两端都包含。实际可取日期查 `catalog` 的 `supportedDateRange`。 |
| 时间粒度 | 查 `dateTypes`，按表使用 `day`（分日）、`week`（分周）、`month`（分月）或 `customDaySum`（区间汇总）。经营投产比固定分日，单次最多 90 天。连带固定分周，取周一至周日。分月使用完整自然月。用户指定的日期无法表示时，先确认替代区间。 |
| 商品 | 全商品时省略 `--item-ids`，无需先逐个查 ID。指定商品时传逗号隔开的商品 ID，最多 100 个。 |
| 终端和筛选 | 用 `catalog` 看当前表的终端、字段和筛选。整体和其他商品报表可在支持时选 `--device overall\|pc\|wireless`，默认全终端。其他商品报表可用 `--filters-json` 传枚举筛选，例如 `'{"own_principle":["nearest"]}'`。筛选名和值都以该表的目录为准。 |

## 取数流程示例

以「商品 → 流量来源」为例。将 `INSTANCE_ID`、`CONTAINER_ID` 换成已核验的实际值，将示例日期和输出路径换成本次任务的值。需查看选项时，可在任一命令后加 `--help --json`。

**1. 查目录。** 核对 `sourceShops` 与目标店铺、可取日期、可用筛选和字段。`filters` 中的 `selected` 说明当前采用的默认筛选。若业务需要不同筛选，在目录和创建命令中使用相同的 `--filters-json` 等参数。

```bash
ecom-cli sycm item-report catalog --dataset traffic-source \
  --instance INSTANCE_ID --container CONTAINER_ID --json
```

**2. 创建临时报表。** 以下请求全商品、按日、全终端及该表默认归因。记录响应中的 `reportId` 和 `reportName`。Ecom 会选择当前口径下所有适用字段。

```bash
ecom-cli sycm item-report create --dataset traffic-source \
  --instance INSTANCE_ID --container CONTAINER_ID \
  --start-date 2026-11-24 --end-date 2026-11-30 --json
```

**3. 读取完整数据。** 用创建返回的 `REPORT_ID` 读取，选择一个尚不存在的本机私有输出路径。使用 `--out` 时，终端返回摘要，完整行数据保存在 JSON 中。

```bash
ecom-cli sycm item-report read --dataset traffic-source \
  --instance INSTANCE_ID --container CONTAINER_ID --report-id REPORT_ID \
  --out '商品-流量来源-2026-11-24至2026-11-30.json' --json
```

**4. 清理本次临时报表。** 在 Skill 中把清理放进收尾分支，读取失败时也执行。仅清理本次创建且同一实例、容器及报表类别下的 ID。检查 `temporaryReportDeleted`，清理未确认时保留 ID 和状态。

```bash
ecom-cli sycm item-report cleanup --dataset traffic-source \
  --instance INSTANCE_ID --container CONTAINER_ID --report-id REPORT_ID --json
```

处理「整体」或「经营投产比」时，把命令组分别换成 `sycm item-overall` 或 `sycm item-roi`，省略 `--dataset`。同一个 Skill 需要多张表时，逐张记录各自的创建、读取和清理结果。

## 交付前核对

- **范围** — 核对实例、容器、店铺、`requestedPeriod`、商品范围及实际返回日期。全商品查询返回的 `returnedItemIds` 只统计有报表行的商品。实际缺失的日期或字段在报告中留空或标明缺失。
- **字段** — `columns` 给出字段顺序，`rows` 的每行按该顺序排列。按字段名定位指标。旧版流量表可能提供一级、二级、三级流量来源列。保留报表原来的分组和指标口径。
- **口径** — 「流量来源」默认按最后一次访问来源归因。带时间口径的退款表可能同时查询订单支付时间和退款完结时间，分析时分别处理；同一指标的两种时间口径不能直接相加。
- **数据状态** — `data` 表示有明细，`empty` 表示空表，`all-null-placeholder` 表示平台只返回空值占位。两种无明细状态都按平台结果说明，避免把缺数换算成 0。
- **异常恢复** — 收到 `AUTH_REQUIRED` 时走 Ecom 的登录恢复流程，在同一容器回读登录状态后重试目录。创建结果未知时先按原 `reportName` 核对，避免重复创建。平台提示可能截断时，按不重叠的日期或商品范围拆分，并核对覆盖后再交付。

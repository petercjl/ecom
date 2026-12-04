---
name: ecom-data-development
description: 从截图或数据目标开发 Ecom 平台取数能力。确认商家后台页面，用 9223 Chrome CDP 发现只读接口，维护 ecom-cli 及配套接口文档，并在指定 Ecom Dev 店铺容器验收。
---

# Ecom 平台取数开发

输入是已知页面截图或希望取得的数据。可补充平台、店铺、时间范围、样本商品，以及验收容器。交付包括经确认的业务页面路径、接口 Markdown、可发现的 ecom-cli 能力、Dev 实测和结论报告。

本 Skill 负责开发流程与验收。Ecom CLI 负责参数校验、受控取数及结构化结果。配套 `ecom-cli` Skill 保存数据含义、页面路径、调用方法和接口参考。

## 主线

1. **明确取数目标。** 根据截图或描述提炼业务对象、字段和口径。记录页面线索、可用于验收的样本和必要筛选。
2. **定位并确认页面。** 按 [页面定位](references/topics/page-discovery.md) 使用 9223 商家 Chrome。截图能定位时直接核对，目标未定位时从商家后台寻找。即使只有一个结果，也给用户完整页面路径并等其确认。用户已明确确认同一页面路径时沿用该确认。确认后进入接口发现。
3. **抓包并记录接口。** 按 [接口契约](references/topics/api-contract.md) 观察已确认页面正常查询的网络请求，关联请求、响应和页面样本。针对多来源字段，核对关联键。把调用参考写进源码仓库的 ecom-cli 配套 Skill 并添加按需入口。
4. **接入 ecom-cli。** 按项目 AGENTS.md 及 [接入与验收](references/topics/dev-validation.md) 优先复用已有只读能力。桌面端能力有缺口时做必要的原生改动并增量构建、重启 Ecom Dev。调用 CLI 的 help、capabilities 或 schema 核对入口和参数。
5. **在指定 Dev 容器实测。** 容器选择顺序是用户明确指定、项目本地默认值。默认值从与本文件同目录的 `local.config.json` 读取。固定 Dev 实例和容器 ID，容器不存在、同名或身份不一致时请用户确认。会话未登录时，先按服务能力用 ecom-cli 自动恢复登录，再用真实 CLI 请求核对业务结果。分别记录登录恢复和取数结果。
6. **交付结论报告。** 给出业务页面路径和字段含义、接口参考、实现入口、Dev 实际样本与范围。分别记录页面确认、接口验证、代码接入和真实取数的结果，未完成的环节写明原因与恢复条件。

## 工具与参考

进入知识层时读 [导航](references/index.md)，按当前步骤加载所需参考。能力和通用宿主映射见 [capabilities.json](capabilities.json) 与 [generic adapter](adapters/generic.json)。

仓库的 CLI 源码与配套 Skill 位于 `packages/ecom-cli`。开发验收运行本次候选源码入口。需要依赖当前发布版或现有桌面登录流程时，按精确名称解析 `ecom-cli` Skill 并加载它的实际说明，核对 CLI 版本和能力后回到当前步骤。

本地维护者可读 [方案与验收记录](planning/index.html)。

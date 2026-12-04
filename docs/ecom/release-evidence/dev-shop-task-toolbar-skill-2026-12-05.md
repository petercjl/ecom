# 工具栏待接管的配套 Skill 第 14 版验收

2026-12-05，在 macOS arm64 使用 Node.js 24.14.1 和 [Ecom Dev 原生工具栏版本](dev-shop-task-toolbar-2026-12-05.md) 验收。通过本地 npm 制品更新本机 Codex 托管的 `@lumyne/ecom-cli@0.8.1`。最终制品的 SHA-512 为 `8kEKF0JVSWsTLPwUTHPYoJT5XjfG+8LO5+X1wTSUJQ1Jy/oQwvIgphPqe8GLMKjVXawDnHwLf4Hs6FLyszdi8g==`。通过 Skill 自带运行时检查安装完整性、回查第 13 版恢复副本，并比对第 14 版正文、任务参考和规划台账。

使用 [Dev 验收脚本](../../../ecom/test-shop-task-dev.mjs) 的 `--toolbar` 模式，所有任务命令均从最终托管 Skill 的运行时入口发出。两个临时店铺用回环页面模拟商品筛选和登录。macOS 辅助功能读取并点击原生工具栏，Dev CDP 驱动测试页面响应及面板点击。

| 阶段 | 实测结果 |
| --- | --- |
| 等待登录 | 两店依次返回 `login-required`，原生工具栏显示 0 → 1 → 2。macOS 前台应用和 Ecom 选中标签保持原位，面板在主动点击工具栏后打开。 |
| 定位 | 面板展示对应店铺、标签、筛选步骤和登录指引。逐个定位都选中了原任务标签，Agent 仍为待接管，计数保持原值。 |
| 接管 | 两店分别进入 `panelState=human`，该任务的 Agent 快照被拒绝。工具栏和面板计数依次变为 1、0。 |
| 交回与完成 | 两店分别回到 `panelState=running` 和 `state=agent`，待接管数量保持。原标签重新筛选均读到 `After-login-200`，随后 Agent 与面板均确认 `completed`。 |

两轮验收均通过，测试面板、任务标签及临时店铺容器均已清理。格式、可移植性、能力契约、台账再生成、打包和 125 项 CLI 回归检查通过。知识层检查报告的三个查询路由缺项可在第 13 版源码快照中复现。公共 npm 版本保持原有发行制品。

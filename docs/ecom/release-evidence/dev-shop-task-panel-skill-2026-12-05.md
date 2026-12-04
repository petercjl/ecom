# 任务面板配套 Skill 第 12 版验收

2026-12-05 在 macOS arm64 使用 Node.js 24.22.2 和 Ecom Dev 验收。浏览器继续运行 [已验收的任务面板原生版本](dev-shop-task-panel-2026-12-05.md)。本轮变化在配套 Skill 和验收脚本。

本地打包 `@lumyne/ecom-cli@0.8.1` 并更新本机 Codex 托管 Skill。核对第 12 版台账、任务参考、能力清单、托管校验和旧安装的恢复副本。测试通过更新后的 `.runtime/bin/ecom-cli.mjs` 执行任务命令，CDP 测试驱动用于操作真实 Dev 面板及本地测试页。制品 SHA-512 为 `givUJDzgWqQHjzLdTmrxqPSw1x7SGuVHWDzg6wolanXLc/5ZokGqS1iD4uBgxaoHMffKv228lG49pFd2LdUqAA==`。

[验收脚本](../../../ecom/test-shop-task-dev.mjs) 逐项对照 CLI 与面板。核对同一店铺、任务、原生标签 ID 和状态。发出接管请求后显示待接管，点击界面接管后进入人工控制，面板交回后恢复运行。Agent 在恢复时取得新快照并回读人工输入，随后上报完成。任务标签关闭后，两端均保留已完成状态，面板刷新后取消查看标签按钮。

两个临时任务标签、面板测试标签和临时容器均已清理。125 项 CLI 回归测试通过。基础格式、可移植性、能力契约和打包检查通过，知识层的三条既有查询路由缺项与更新前一致。公共 npm 版本未变动。

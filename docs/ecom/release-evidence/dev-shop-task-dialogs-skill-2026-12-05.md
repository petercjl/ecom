# Ecom Dev 默认 Skill 网页对话框验收

2026-12-05，macOS arm64。通过本地 npm 制品把第 29 版 ecom-cli Skill 更新到本机默认 Codex 托管入口。入口由 CLI 完成更新，内容为当前制品，文件哈希与打包来源一致，原入口的恢复副本已校验。Ecom Dev 使用原生构建 `21a55d06e94f53deaecdda6d2f4615bad4ee576d`，公布 `shopTaskDialogsProtocol=1`。

[双店铺脚本](../../../ecom/test-shop-task-dev.mjs) 的 `--dialogs` 模式从默认 Skill 自带的 CLI 发起所有任务命令。两家模拟店铺分别使用独立回环容器。

| 验收项 | 实测结果 |
| --- | --- |
| 归属与待处理 | A 的子标签和 B 的原标签同时出现对话框。CLI 和面板对应同一店铺、任务、发起标签、消息和状态。跨店响应被拒绝，A 的同任务原标签保持原状。 |
| 确认、取消和输入 | Agent 确认 A 的 alert，取消 B 的 confirm，再向 A 子标签的 prompt 提交文本。原页面读回提示已关闭、`false` 和指定文本。旧对话框 ID 被拒绝，处理一店时另一店仍待处理。 |
| 人工接管与交回 | 从面板接管 B 的 prompt 后，Agent 的响应被拒绝。用户在面板填写并确认，交回后 Agent 在 B 的原标签读回输入。CLI 和面板的控制状态与终态一致。 |

验收脚本确认后台出现和 CLI 处理弹窗时选中标签未变化。测试标签、面板和临时容器已清理。Skill 格式、知识层、可移植性、能力契约和本地打包检查通过。

制品来自主分支提交 `298ff8865da8195874807a0e9329aff8cab91b63`，SHA-512 为 `ebd92c3edc61997d775f77d486e44c8408f24c1905937fb032067e9121c4a7b21d7da12da1679b773ec1f6b421ab0a6d56f80d024ea6b8dfd8dfb11b5e995338`。

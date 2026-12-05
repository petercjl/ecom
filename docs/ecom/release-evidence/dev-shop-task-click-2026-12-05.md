# 店铺任务点击检查与千牛会话回归

2026-12-05，macOS arm64。使用统一入口增量构建并重启 Ecom Dev，实际运行的原生源码为 `586902caa6a1748c0073451c850f50e579539786`。本机 Codex 托管 CLI 已从本地制品同步，配套 Skill 的第 15 版正文保持原样。

## 原生点击

从本机安装的 CLI 运行 [Dev 验收脚本](../../../ecom/test-shop-task-dev.mjs) 的 `--click-checks --query` 模式。回环测试页记录实际收到的点击，同时读取任务状态和面板中的对应原因。

| 页面状态 | Agent 与任务面板 |
| --- | --- |
| 正常按钮 | 新快照的引用只发送了一次点击，面板显示「点击已发送」。 |
| 按钮禁用 | 新近禁用和快照前已禁用的按钮均返回 `TASK_CLICK_DISABLED`。面板提示检查前置条件。 |
| 按钮隐藏 | 返回 `TASK_CLICK_NOT_VISIBLE`，面板提示目标不可见。 |
| 加载遮罩 | 普通点击和查询按钮点击均返回 `TASK_CLICK_OBSCURED`。没有触发查询。 |
| 页面重绘 | 替换成外观相同的控件后，旧引用返回 `TASK_ELEMENT_STALE`。面板提示重新获取快照。 |

被拒绝的点击均返回 `executed=false`，页面没有收到点击。查询结果、空结果、超时和登录接管回归通过；临时标签和容器已关闭和移除。125 项 CLI 回归测试与本地打包均通过。

## 实际千牛只读回归

使用用户指定的淘宝容器。固定 CDP 下的 `shops login-status` 已能发现明确指定的 Dev。选中其他标签时返回 `page-unavailable`，定位目标商家标签后返回 `backend-page`。现有桌面登录入口记录 `loginClick=not-attempted`。

在原容器后台读取千牛「我的商品 → 出售中」第一页，业务状态为 `success`，返回 20 条商品，`loginRecovered=false`。取数期间可见标签未变化，取数后状态仍为 `backend-page`。本轮沿用已有会话；[上轮从未登录到登录成功的证据](dev-shop-task-wait-skill-2026-12-05.md) 单独保留。

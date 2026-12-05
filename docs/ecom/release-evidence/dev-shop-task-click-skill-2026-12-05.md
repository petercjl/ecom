# 点击检查与千牛登录核对的配套 Skill 第 16 版验收

2026-12-05，macOS arm64，使用 [Ecom Dev 点击检查版本](dev-shop-task-click-2026-12-05.md)。本机 Codex 托管 Skill 从本地 `@lumyne/ecom-cli@0.8.1` 制品更新。最终制品 SHA-512 为 `AtN5yS5BRmVyqDkBJdXeUhmMryn1pmV5wwjkJKRtroirmytV46nve5HkV8c4bGdGAtgksq0GPbqozQ6azmKK4g==`。核对了第 16 版安装哈希、说明文件、规划台账和原安装恢复副本。

## 点击与面板

从最终安装的 Skill 自带运行时执行 [Dev 验收脚本](../../../ecom/test-shop-task-dev.mjs) 的 `--click-checks --query` 模式。Agent 用命令回执和 `task status` 观察状态，验收脚本同时读取真实任务面板。回环页面记录实际收到的点击。

| 情况 | Agent 与面板证据 |
| --- | --- |
| 正常点击 | 新快照只发送一次点击，任务面板显示点击已发送。 |
| 按钮禁用和隐藏 | `TASK_CLICK_DISABLED` 和 `TASK_CLICK_NOT_VISIBLE` 分别与面板提示对应。 |
| 加载遮罩 | `TASK_CLICK_OBSCURED`，普通点击和查询按钮均未执行。 |
| 页面重绘 | 同名控件替换后，旧引用返回 `TASK_ELEMENT_STALE`，面板提示重新获取快照。 |

所有拒绝场景均返回 `executed=false`，页面未收到点击。

## 千牛只读商品列表

在用户指定的淘宝容器内，从最终安装的 Skill 同一运行时读取「我的商品 → 出售中」第一页。固定 CDP 下，取数前后的 `shops login-status` 均返回 `backend-page`。本次沿用已有会话，未调用桌面登录提交，商品查询回执为 `businessStatus=success`、`loginRecovered=false`，返回 20 条商品。取数期间可见标签保持原位，临时后台读取资源已关闭。

格式、可移植性、能力契约、本地打包、台账再生成和 125 项 CLI 回归检查通过。知识层仍报告三个在第 15 版源码可复现的旧查询路由缺项。公共 npm 发行制品不变。

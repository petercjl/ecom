# 元素等待配套 Skill 第 15 版与千牛自动登录验收

2026-12-05，macOS arm64，使用 [Ecom Dev 元素等待版本](dev-shop-task-wait-2026-12-05.md)。通过本地 `@lumyne/ecom-cli@0.8.1` 制品更新本机 Codex 托管 Skill。最终制品 SHA-512 为 `aKfVpfh4jdWyrm6Zz8RnPz/bKYa8dzk2e0XF8rct9K1HAcmlJb8MSsTKegs00DjszCKjWTbA3gacM/UVz11M+g==`。校验了第 14 版恢复副本和第 15 版安装哈希。

## 双店铺任务

从最终安装的 Skill 自带运行时执行 [验收脚本](../../../ecom/test-shop-task-dev.mjs) 的 `--wait` 模式。两个回环店铺容器均完成测试。可见、出现、移除、超时、页面变化、无效选择器和人工接管中止均与 Agent 回执和面板一致。待接管数由 0 增至 2 时前台应用和选中标签保持原位。定位选中原标签且计数保持，接管后工具栏和面板依次降至 1、0。交回后两项任务在原标签继续并完成。临时测试容器及任务标签均已清理。

## 实际店铺自动登录和只读任务

在用户点名的淘宝容器运行现有 `shops open-login`。启动前容器待验证且无打开标签。Ecom 使用已有登录资料，CLI 返回 `loginClick=delivered` 和 `backend-page`。固定 CDP 模式下单独的 CLI 登录状态命令返回 `INSTANCE_NOT_RUNNING`，随后通过同一 Dev 实例的原生状态回读确认 `backend-page`。

千牛「我的商品 → 出售中」第一页只读查询成功，返回 20 条商品。另在同一容器创建只读网页任务。千牛页面跳转触发 `page-changed` 后，重新观察原任务标签再等待，匹配到商品标题筛选框。新快照读取 74 个页面条目，随后完成任务并关闭临时任务标签。原商家后台登录标签保留。本轮未提交商品变更。

格式、可移植性、能力契约、本地打包及规划台账再生成通过。知识层仍有三个既有查询路由缺项。公共 npm 发行制品不变。

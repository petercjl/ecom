# 店铺网页任务的配套 Skill 验收

2026-12-05 在 macOS arm64 上使用 Node.js 24.22.2 与 Ecom Dev 验证第 11 版 Skill。Ecom Dev 继续运行已验收的原生任务源码 `1482df798c31fef08b19ec8f478a84ebac45041c`。

本地打包 `@lumyne/ecom-cli@0.8.1`，检查制品包含 Skill 入口、店铺网页任务参考、规划台账及任务 CLI。先由制品执行托管安装并核对哈希，再更新本机 Codex 的同名托管 Skill，核对安装状态与旧版恢复副本。制品 SHA-512 为 `KimfmSAY4WpQaHC7/YdDHCvH5Aj3sPlQVy7j9rxq0KXIyG5CBklnxppwHHg5YYQPzMtUhafV+hol0TYDD4hBKg==`。

隔离安装和本机 Codex 安装均使用 [验收脚本](../../../ecom/test-shop-task-dev.mjs) 的第二个参数指定已安装 Skill。脚本检查 Skill 的任务参考，通过该 Skill 的 `.runtime/bin/ecom-cli.mjs` 探测版本与能力，并通过同一入口执行网页任务。两轮均验证了容器会话隔离、快照点击和填表、过期引用处理、人工控制期间的拒绝状态和回到同一任务后的页面回读。人工输入由本地测试驱动模拟。每轮关闭任务标签并移除两个临时容器。

格式、可移植性、能力契约及打包检查通过。知识层校验的三条旧查询路由错误已在更新前的 Git 快照复现。此次完成的是本机托管入口验证，npm 公共版本未变动。

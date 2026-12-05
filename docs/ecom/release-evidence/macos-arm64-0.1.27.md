# Ecom macOS arm64 0.1.27

正式载荷使用源码 `d0006cddbd55c9ef076edbae25bfed4d33e82305`，复用 macOS Release arm64 增量构建。归档签名、嵌套代码签名、架构、更新助手自检和本地更新恢复均通过。

使用打包的正式候选应用与独立 Profile 普通启动。进程未使用 CDP 参数且无 TCP 监听，ecom-cli 0.9.0 识别为稳定版，容器列表、任务列表和多标签、下载、iframe、网页对话框的原生协议探测均通过。任务操作验收见 [macOS Dev 网页任务验收](mac-dev-agent-workflows-0.1.27.md)。

公共 npm 的精确版本与 `latest` 均已核对。公开下载的完整载荷通过 SHA-512、签名及内嵌归档 SHA-256 校验。真实 npm 更新安装和重启往返未在本轮演练。

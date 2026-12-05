# Ecom Windows x64 0.1.27

正式载荷由 peter-new 使用源码 `d0006cddbd55c9ef076edbae25bfed4d33e82305` 构建，与 macOS 0.1.27 的固定源码提交一致。复用 Windows x64 Release 增量目录，编译和打包通过。

Windows 更新助手通过自检、五个分片验证、安装器重组及损坏分片拒绝测试。跨平台共用的网页任务流程见 [macOS Dev 验收](mac-dev-agent-workflows-0.1.27.md)。

公共 npm 的精确版本和 `latest` 均为 `0.1.27`。主包与五个分片均已从公开 npm 下载，SHA-512 和 SHA-256 与固定制品一致。按清单重组的安装器大小为 209171968 字节，SHA-256 为 `f8d366095b9eccff22818acf856d62c3dbd898de483f697b1cda1d016d67d831`。

Windows 正式版的交互式安装、更新重启和回滚未在本轮演练。

# Ecom Windows x64 0.1.23

2026-12-02 在物理构建机 peter-new 从 `0a0ab978060a1cd141405da62e7738aa9d81bb1c` 完成 Windows Release x64 增量构建。生成 npm 应用内更新载荷，含主包和五个分片。更新器自检、完整分片重组校验及损坏分片拒绝通过。通过 SSH 传回的更新载荷按构建回执核对传输归档和包哈希。

关联 [macOS Dev 固定端口验收](mac-dev-cdp-port-2026-12-02.md)。Windows 未执行独立桌面启动、应用内更新或回滚往返。

重组更新程序 SHA-256 为 `30b761c209ddfa41a56b929356200a217cd68a1f820d864dcb0467545a37a899`。

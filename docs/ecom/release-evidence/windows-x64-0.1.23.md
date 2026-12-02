# Ecom Windows x64 0.1.23

2026-12-02 在物理构建机 peter-new 从 `0a0ab978060a1cd141405da62e7738aa9d81bb1c` 完成 Windows Release x64 增量构建。生成 npm 应用内更新载荷，含主包和五个分片。更新器自检、完整分片重组校验及损坏分片拒绝通过。通过 SSH 传回的更新载荷按构建回执核对传输归档和包哈希。

关联 [macOS Dev 固定端口验收](mac-dev-cdp-port-2026-12-02.md)。在 peter-new 上用独立临时 Profile 启动与载荷哈希一致的 Ecom.exe，核对默认 IPv4 回环 9229 由该进程监听，CDP `Browser.getVersion` 成功。测试实例已正常退出，Profile 已清理。应用内更新和回滚往返未实测。

重组更新程序 SHA-256 为 `30b761c209ddfa41a56b929356200a217cd68a1f820d864dcb0467545a37a899`。

## 公共 npm 回验

2026-12-02 从公共 npm 完整下载并核对 5 个分片后发布主包。主包公开 `latest` 指向 0.1.23，完整下载 7,153 字节。主包及分片的 SHA-512 integrity、SHA-256 和字节数均与已验证固定制品一致。

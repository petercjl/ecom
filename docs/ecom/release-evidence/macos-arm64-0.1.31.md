# Ecom macOS arm64 0.1.31 验收

2026-12-11 使用 `4eab3937de1aba2f9ea324efeed32626f23d1c20` 构建正式候选。macOS Dev 原生验证提交为 `0311e172f332d3366a6f1b5f94db37aa94aca5bd`。验证后对正式应用构建输入的改动限于版本元数据。取数与淘宝素材回归见 [小红书能力对照](../xiaohongshu-xhscli-parity.md)。

- Developer ID 和 Hardened Runtime 签名通过。Apple 审核接受 `a24cfbf0-f710-4316-a52d-899b39f813a9`，送审 ZIP SHA-256 为 `e048fd6c483dfdce36a7f5da9a3c92f85205680622d8810788e9460276627d73`。附票应用和 npm 载荷解包后的应用通过严格签名、票据和 Gatekeeper 验证。
- 正式应用通过隔离 Profile 启动。主进程没有调试启动参数或 TCP 监听，原生信箱可读，`xhsResearchProtocol: 1`，容器枚举成功。实际平台账号测试使用指定 Ecom Dev 容器。
- 用真实已发布的 0.1.29 和 0.1.30 独立验证。0.1.29 走 Developer ID 迁移事务，0.1.30 走同签名体系更新事务。两组通过应用替换、签名回验、回滚、失败保留和隔离 Profile 文件校验。此证据来自生产更新函数对本地制品的事务测试。
- 送审应用自带更新器自检通过。最终 npm tarball SHA-256 为 `1d268de6262e60e23019adbf4cce1a2ba8b386377e48f6ff1a0510b4ee52b46d`，内含应用归档 SHA-256 为 `774259334fb3cdc3870f0950298ed978c9f2dd9e34d1dafee73fc518ba8c924b`。

## 公共注册表

公开 npm 已登记 `@lumyne/ecom-macos-arm64@0.1.31`，`latest` 指向 `0.1.31`，公开 SHA-512 SRI 为 `sha512-I6vR6bfLFj/z1XA6bWE288u8HhkOK68cKNijrSu/m2S397/5Ng7h9YxrvEbCTPkfBJDFVycabLl8cNEQH+LZtQ==`，与固定 tarball 一致。

公开 tarball 下载后，SHA-256 和归档 SHA-256 与正式制品一致。用公开安装的 Ecom CLI `0.10.0` 从稳定渠道下载、验签，并安装到独立目录。安装后的应用通过严格签名和 Apple 附票复验。

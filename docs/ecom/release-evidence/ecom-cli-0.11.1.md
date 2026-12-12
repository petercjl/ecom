# Ecom CLI 0.11.1

2026-12-12 从提交 `604b12170e326ca0e9c6c156efe5fe227e911292` 通过 npm-release-kit 本机发布 `@lumyne/ecom-cli@0.11.1`。公开注册表的 `latest` 指向 `0.11.1`，公开下载的 313,114 字节与准备的固定制品逐字节一致。

- SHA-256 为 `83dd82a0301810b096e7a9e57205cd9dc09ade8321887e015e1d5e406f466bcf`。
- SHA-512 SRI 为 `sha512-96fh8gg5RRdX2BfYjjNauUPwLBt9OeiUjjvwNvxosNQtFBCFcxrGCdIzQkmrbnUwLn53Dnrv0+qk3c6PO7R1XQ==`。
- 固定制品通过本机完整测试与预打包检查，包含 1688 登录页识别、自动点击和手机验证页接管。真实点击结果见 [1688 登录验收](dev-1688-login-verify-2026-12-12.md)。
- 从公开 npm 安装后，本机命令与 Codex 配套 Skill 的独立运行时均回报 `0.11.1`，Skill SHA-256 校验通过。已安装的桌面依赖可枚举 macOS Dev 窗口，独立运行时可回读 1688 容器的已核验登录状态。

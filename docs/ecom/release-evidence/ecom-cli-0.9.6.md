# Ecom CLI 0.9.6

2026-12-08 使用源码提交 `d7e0808b0827885c13e96382df0d82ab7141bd9f` 准备固定制品并通过 npm 本机发布。公共 npm 的 `latest` 指向 0.9.6。CLI 首装接收 Developer ID 签名并已公证的 Ecom macOS 载荷，也继续识别历史签名清单。

本机打包检查和 170 项 CLI 测试通过。公开 npm 实际下载的 288,281 字节与固定 tarball 逐字节一致，SHA-512 SRI 为 `sha512-fnzCbOPPblZ8IOu+FLyU1PF2Ojg7rT7D4azziAPkOiiM/lenuBVdbW5Dj//ocNONpuc+2N5I3Af844QjZhoT6w==`。

使用公开 0.9.6 同步本机 Codex 的独立 CLI 运行时和配套 Skill。实际入口回报 0.9.6，Skill 状态显示已同步，SHA-256 验证通过。使用同一运行时读取 `browser install` 命令契约。

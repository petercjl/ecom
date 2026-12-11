# Ecom CLI 0.10.0

2026-12-11 使用提交 `4eab3937de1aba2f9ea324efeed32626f23d1c20` 的 CLI 及配套 Skill 准备固定制品。npm 本机发布后，公共注册表回读 `@lumyne/ecom-cli@0.10.0`，`latest` 指向 `0.10.0`。公开下载的 300,039 字节与准备制品逐字节一致。

- SHA-512 SRI 为 `sha512-fwWIIK2/x6QfHb6YUMIT9NTUw2/Mnm4Pc2Xk5BwrVAnWC0rh9ZbKJdyzYK3bVmxbZ7R+TEr1KxuGBrD7I0grmQ==`。
- SHA-256 为 `9579ea0d8c0d42ba0d93964877e705d6097dbc36eac0a3f0d1a4b9667ee0bf9f`。
- 本机完整 npm 测试、预打包检查以及 Skill 格式、可移植性与能力契约检查通过。
- 本机 Codex 通过公开包同步 CLI 和物理隔离的 Skill 运行时，两入口均回报 `0.10.0`，已同步 Skill 通过 SHA-256 完整性核验。
- 从该独立运行时连接指定 Ecom Dev 实机，搜索“午睡枕”返回 40 条笔记、4 条其他卡片和 `hasMore: true`。使用同容器搜索缓存按 ID 读回视频笔记 `6ac233ed000000001203f21b`，得到 9.1 秒视频及封面。前后可见标签与选中状态一致。

完整命令映射、数据口径、图组和动态照片、错误验证以及淘宝商品素材回归见 [小红书能力对照](../xiaohongshu-xhscli-parity.md)。

# Ecom macOS arm64 0.1.23

2026-12-02 从 `0a0ab978060a1cd141405da62e7738aa9d81bb1c` 构建稳定更新载荷。复用已验证的本机 Release arm64 增量输出，并验证了签名、更新助手自检及固定 npm 制品。仅生成应用内更新载荷。

使用本轮正式包和独立测试 Profile 正常启动。确认应用版本为 0.1.23，默认在 IPv4 回环地址的 9229 端口监听，系统设置显示相同端口。原生 CLI 成功识别正式候选，Playwright 成功连接并点击测试页按钮。测试实例已退出，测试 Profile 已清理。已登录 Dev Profile 的已知 Playwright 初始化限制见 [Dev 验收](mac-dev-cdp-port-2026-12-02.md)。本轮未执行真实应用内更新往返。

macOS 更新归档 SHA-256 为 `3ae3a53599021c546202bc10b9c62674a3a99007ef47e8ab392c4fb04cd48ccd`。

## 公共 npm 回验

2026-12-02 核对公共 `latest` 为 0.1.23，并完整下载 132,828,375 字节。SHA-512 integrity 和 SHA-256 与已验证的固定制品一致。

# Ecom macOS arm64 0.1.30 分发记录

2026-12-08 将已公证的 0.1.30 迁移 DMG 上架 Lumyne 下载中心。文件为 201,944,425 字节，SHA-256 为 `751ce6bedf44542092cd57455a78c885f86bda5f5074ab4f83c6f52fbb2a7a97`。从公网按两个互不重叠的范围完整回读，两个请求均返回 206，拼接后散列一致，服务端日志确认两个覆盖范围。页面 Mac 卡片指向 0.1.30，提供 Mac 旧版升级说明。其他五个现有安装入口返回成功。

[官网下载](https://download.lumyne.cn/) · [0.1.30 迁移 DMG](https://download.lumyne.cn/files/Ecom-0.1.30-macos-arm64.dmg)

下载页源码提交为 `0dab1a86e3a8e75503d169e04365f02be0ae22cd`，保存于下载站源码仓库 `feat/petercjl` 分支。部署前的首页备份 SHA-256 为 `e07c68e0f001610821aa800e359f5ddb80fbc226d0cb6d75993a84a3e8e1d2d6`。部署后首页 SHA-256 为 `fd36cade31b01b263f4c8101bbb769eb3cfbccf052647450af4099d8f182d3f4`。

原生构建、Developer ID、公证、旧版迁移及测试边界见 [0.1.30 候选验收](macos-developer-id-2026-12-08.md)。

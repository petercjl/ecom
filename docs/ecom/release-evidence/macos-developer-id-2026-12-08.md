# macOS Developer ID 发布验证

## 验证环境

2026-12-08 在 macOS 27.2.1 arm64 验证。0.1.30 正式打包候选源提交为 `e1b6b7b5f2188003ba1e910526a50900cadbcb44`。验收使用独立目录与浏览器 Profile。日常安装与账号 Profile 保持原样。

## 发布路径

- `node ecom/build-macos.mjs` 构建 npm 首装和更新共用载荷。`--with-installer` 同时构建网站 DMG。成功制品、SHA-256 和验收回执存放在对应 `artifacts/delivery/`。
- `--resume <artifacts>` 查询和恢复原提交。第一次候选上传命令超时后，从 Apple 历史恢复到原编号 `511b814e-7621-4f36-8d3f-0e31a0292ee2`，上传 ZIP SHA-256 为 `50b14c1600e8fddf220ecdebefbcb0a678441840c5c160ac89a4ffe3750fe87f`。它用于验证未知上传结果的恢复逻辑。
- 对历史正式签名的 Ecom 0.1.22，用已接受记录 `1eee9c4d-17e1-418c-9a1d-8914ba470b0f` 回读日志并核对送审字节。故意使用同一编号核查另一组字节时，发布程序拒绝继续。历史已附票 DMG 和复制后的应用通过严格签名、票据和 Gatekeeper 检查。复制件的票据被破坏后，发布检查拒绝继续。历史应用通过当前 tar.xz 路径打包、解包后仍可核验票据。
- 本地读取 npm 稳定渠道。Lumyne `latest` 为 0.1.29，旧范围 `latest` 为 0.1.9，Lumyne `next` 为 0.1.15。验证期间保持现有 npm 渠道、公开 Release 和下载站状态。

## 旧版迁移

- 解包真实已发布的临时签名 macOS 0.1.9 和 0.1.16，先核对各自发行记录中的 tarball SHA-256。使用当前 Swift 迁移函数把隔离副本升级到已附票的 Ecom 0.1.22，跨过中间版本。迁移保留旧应用的恢复副本。
- 两个旧版均验证缺票和可执行文件改动会在替换前被拦截。用安装事务原有的恢复函数复原旧应用，校验原 bundle 身份和独立 Profile 文件字节。
- 正常退出旧浏览器后，发现旧版更新助手仍可继续持有更新锁。迁移工具保留原安装并检查该锁。操作入口见项目规则。
- 有界面模式中，从 0.1.16 启动隔离 Profile，写入本地测试 Cookie 和 LocalStorage。正常退出后仅结束已核对身份和归属的测试旧更新助手，再迁移到 0.1.22。重开同一路径时，Cookie、LocalStorage 和 Profile 名称仍可读取。此项使用测试钥匙串替身。
- 单独的临时钥匙串探针验证了签名切换的影响。原临时签名程序可以读取测试项，Developer ID 签名程序在无交互模式下返回 `errSecAuthFailed`，恢复旧程序后原条目仍可读取。真实安全存储的授权提示与登录解密仍需人工验收。
- 仓库发布和原生脚本的 57 项测试以及 Ecom CLI 的 170 项测试通过。发布清单和 CLI 安装的定向测试同时覆盖历史签名、Developer ID 声明和篡改处置。Swift 更新器和原有一次性修复编译检查通过。

## 0.1.30 候选验收

- 应用和 DMG 分别通过 Apple 审核。应用编号 `23a9c2a9-9800-4871-8517-7dc7286e013d`，提交 ZIP SHA-256 为 `580a760b984be6a71c3b1afda83cfbc3cfd1cc1e05fe7aad91cff556d9e33b95`。DMG 编号 `e8689507-f0e7-46d1-ac9c-595195a6dc50`，附票前 SHA-256 为 `3cac01d7d07654970bdab8ad90b89a0fac34673b60bf06b5a81881d224895d19`。两条 Apple 审核日志均匹配提交字节且没有报告问题。
- 候选应用、渲染组件和 Swift 更新助手的真实 Developer ID 签名、Hardened Runtime 和安全时间戳已检查。最终 DMG、挂载复制的应用与 npm tarball 解包后的应用通过严格签名、附票和 Gatekeeper 验证。最终 DMG SHA-256 为 `751ce6bedf44542092cd57455a78c885f86bda5f5074ab4f83c6f52fbb2a7a97`，npm tarball SHA-256 为 `0b7c9c9d878d2d258ac64b66c7c5de1c9b7bc55e577860f525dbe58c7ef3abbd`。
- 用最终候选自带 Swift 入口从真实 0.1.9 和 0.1.29 迁移到 0.1.30。两组都验证了缺票和签名篡改失败、恢复旧应用及隔离配置文件字节保留。以真实 0.1.29 运行有界面浏览器并写入隔离 Profile，迁移后 0.1.30 成功读取原 Cookie、LocalStorage 和 Profile 名称。隔离 Profile 使用测试钥匙串替身。
- 用已归档 Swift 0.1.29 和当前 0.1.30 源码编译清单检查入口。旧版接受历史清单并拒绝正式清单，新版验证两类清单的签名。CLI 首装通过本地 npm 响应夹具解析 `latest` 和精确 tarball URL，再用最终 tarball 实际安装并在安装位置回验票据。
- Ecom Dev 在相同提交上复用 `Release_arm64` 增量构建并通过就绪检查。Dev 保留本机已有调试端口 9230。正式候选浏览器使用隔离 Profile，在普通有界面模式下执行迁移与启动验证。
- 公开 npm 精确版本查询返回 0.1.30 不存在。真实账号钥匙串授权和正式签名版本之间的线上自动更新未验收。本轮范围为本机候选、Apple 公证和离线回归。

# Ecom CLI 与 xhscli 小红书能力对照

对照日期为 2026-12-11。npm `@lumyne/xhscli@latest` 指向 `0.1.1`，对应制品完整性为 `sha512-KzUd4ME5Sau6YzXvjQG74AWA4GBe7tBL7pzXnplPtHQswFdbhYTKne2KsPst/3Edj/YM6vWTNq7tjDGeMlpSzA==`。核对公开制品的 `version`、`capabilities`、实际 CLI 帮助、配套 Skill、本地对应源码及 20 项测试。另用独立前缀安装公开制品进行只读对照，实际 Chrome 会话在 9223。

## 命令、选项和结果

| xhscli 0.1.1 | Ecom CLI 对应入口 | 比对要点 |
| --- | --- | --- |
| `version`、`capabilities`、命令 `--help`、`--json` | `version`、`capabilities`、`schema`、命令 `--help --json` | Ecom 使用 `package`、`version` 、`protocolVersion`、`commandContracts`。命令输出始终为 JSON。 |
| `doctor` / `browser status` | `doctor --instance ID --json`，也可用 `--profile` | Ecom 回读所选实例 ID、渠道、进程和原生协议。`INSTANCE_NOT_RUNNING`、`INSTANCE_AMBIGUOUS` 对应实例发现问题。端口 9223 的 Chrome CDP 只属于原 xhscli。 |
| `browser open` | `xhs browser open --instance ID --container ID` | 在所选容器打开官方前台。结果包括容器、URL 和 `navigation: started`。已存在标签的自动复用是 xhscli 入口特性。 |
| `auth status` | `xhs auth status --instance ID --container ID` | 同样返回 `state`、`evidence`。使用同容器隐藏页面检查站点，没有现有标签仍可检查。Ecom 另区分 `access_restricted`。 |
| `search --keyword --output --pages --start-page --page-size` | `xhs search --container ID --via page`，支持同名选项 | `--output` 可选，提供时生成笔记与搜索记录两个 Sheet。第 1 页起连续加载，实际返回页以 `pagination.pages` 为准；每页 20，Ecom 单次末页上限 40。 |
| `search --sort general,latest,likes,comments,saves` | 同名 `--sort` | 通过正常网页筛选触发请求，以平台实际查询条件回读验收。 |
| `search --note-type all,video,image` | 同名 `--note-type` | 支持网页图文、视频和不限筛选。 |
| `search --published-within all,day,week,half-year` | 同名 `--published-within` | 按网页提供的发布时间窗口。 |
| `search --scope all,viewed,unviewed,following` | 同名 `--scope` | 会话身份与网页入口共同决定可用范围。 |
| `search --distance all,city,nearby` | 同名 `--distance` | 依赖网站定位权限。Ecom 在原生网页控件或请求缺失时返回对应错误并停止。 |
| `search` 结果 | `items`、`pagination`、`source.pages`、`requestWaitsMs`，可同时导出 Excel | 支持页内序号、原始类型、作者 ID 和头像、互动、封面、图片列表及接续链接。Excel 覆盖主要字段，JSON 提供做过凭证脱敏的平台响应。Ecom 的 `hasMore` 位于 `pagination`。 |
| `note get --id`、`--url` | `xhs note get` 同名选项，`--container` 必填 | ID 先查同一 Ecom Profile 与容器的近期搜索链接，再使用规范链接。完整 HTTPS 笔记 URL 支持实际访问参数。`xhslink.com` 仅接受可直接解析到官方笔记的跳转。 |
| `note get --output` | 同名 `--output`，Ecom 同时支持直接读取 JSON stdout | `note` 提供稳定投影，`rawNote` 提供网页业务字段，`comments` 和 `source.commentPages` 保存线程及网页评论页。输出仅创建新文件。 |
| 详情、评论、回复与完整性 | `xhs note get --comments all`，默认 `all` | `complete`、`completeness.topLevelPaginationEnded`、`pendingReplyThreads`、`failure` 描述完成范围。部分结果保留，退出码 1。可用 `--comments none` 只取正文和有序媒体。 |
| `note get --download-media` | 同名选项，与新路径 `--output NOTE.json` 一起使用 | 相邻 `.media` 目录内保存图组、封面、视频和可观察的动态照片，保留序号、状态、字节数、SHA-256 和失败项。媒体下载按已观察的直接 CDN 资源执行。 |
| `skill source --all/--skill` | `skill source --json` / `skill source --name ecom-cli` | Ecom 包只有一份规范 Skill。`items` 和 `complete` 表示所有来源。 |
| `skill status/install/update` | 同名命令，`--agent`、`--target`、可选 `--name ecom-cli` | `--target` 是宿主识别的绝对 Skill 目录，对应原 `--skill-directory`。原 `--target-dir` 的父目录由调用方换算。物理隔离模式由 Ecom 管理，版本来自 npm 包。 |
| `update check/install` | 同名命令，安装使用 `--agent`、`--target`、可选 `--version` 和显式 `--yes` | 只激活所选 Agent 的目标 Skill 和其运行时。精确结果由选定版本和宿主发现核对。 |
| `operation status`、`update recover` | `skill status`、更新回执中的 journal，以及回执指定的候选入口 `skill update` | Ecom 回执给出 acquisition 或 activation 阶段。当前通用维护命令映射提供人工核对与续接，CLI 入口和字段与 xhscli 不同。 |

## 错误与边界对照

| 场景 | Ecom 行为 |
| --- | --- |
| 没有容器、同名容器、平台不符 | `CONTAINER_NOT_FOUND`、`CONTAINER_AMBIGUOUS`、`XHS_CONTAINER_REQUIRED`。 |
| 旧桌面协议 | `BROWSER_UPGRADE_REQUIRED`，`doctor` 可读实际协议。老首屏 DOM 路径如可用，只报告首屏及 `hasMore: null`。 |
| 登录、验证码、访问限制和限流 | `XHS_LOGIN_REQUIRED`、`XHS_VERIFICATION_REQUIRED`、`XHS_ACCESS_RESTRICTED`、`XHS_RATE_LIMITED`。前台打开与手工验证保持在同一容器。 |
| 无法看到筛选、翻页或详情信号 | `XHS_CONTROL_UNAVAILABLE`、`XHS_SEARCH_RESPONSE_MISSING`、`XHS_NOTE_NOT_READY` 等，保留操作 ID 及已执行状态。 |
| 搜索请求页过大或平台改了页大小 | `UNSUPPORTED_PAGE_SIZE`、`XHS_PAGE_SIZE_CHANGED`。平台先结束又未到指定起始页时为 `START_PAGE_UNAVAILABLE`。成功的空结果保留平台页和 `hasMore`。 |
| 评论游标、响应或相应资源失败 | `COMMENT_CURSOR_STALLED`、`COMMENT_RESPONSE_INVALID`、`XHS_COMMENT_RESPONSE_MISSING`、`XHS_MEDIA_DOWNLOAD_INCOMPLETE`；按 `completeness` 报告未完成范围。 |
| 输出路径已用、非法链接和参数 | `OUTPUT_EXISTS`、`INVALID_ARGUMENT`、`XHS_SHARE_LINK_UNRESOLVED`。保留存量文件，通常参数错误退出 2。 |
| 页面操作中断、响应归属不符 | `OPERATION_TIMEOUT`、`INSTANCE_CHANGED`、`PROTOCOL_MISMATCH`。以原操作记录和浏览器当前状态确认结果。 |

## 实测与回归证据

- 公开版 xhscli 在蓝色 Chrome 搜索“午睡枕”两页，返回 40 条笔记、4 条非笔记卡片，`hasMore: true`。视频样本 `6ac233ed000000001203f21b` 完成 4 条一级评论、5 条回复及 2 个素材下载。图文样本 `6a4f4989000000002200ba47` 完成 6 条一级评论，5 张图及 4 个动态照片视频，共 9 个素材。
- Ecom Dev 原生首屏搜索在指定未登录容器返回 `XHS_LOGIN_REQUIRED`。不存在的容器返回 `CONTAINER_NOT_FOUND`，已安装旧桌面构建运行新详情入口返回 `BROWSER_UPGRADE_REQUIRED`。
- 经用户确认使用已登录的小红书容器，Ecom Dev 原生网络读取“午睡枕”第一页实测返回 20 条笔记，`hasMore: true`，均带可接续链接。视频样本 `6ac233ed000000001203f21b` 返回 9.1 秒、1080 × 1920、4 条一级评论和 5 条回复，下载视频与封面各 1 个。图文样本 `69d5f0a4000000001e00d7e5` 按序返回并下载 3 张图片，完成 2 条一级评论及 2 条回复。
- 最终 Dev 原生验证提交 `0311e172f332d3366a6f1b5f94db37aa94aca5bd`。同一查询两页读回 40 条笔记和 4 条非笔记卡片，40 条笔记有可接续链接，`hasMore: true`，回读确认隐藏页面关闭并写出 Excel。前一 Dev 验证同一查询的排序“最新”和“图文”组合，20 条均是图文笔记，已接入的其余筛选适用当前站点和会话条件。
- 安装固化 CLI 制品后实测 `--start-page 2 --pages 1` 只返回第 2 页。通过同容器搜索缓存按 ID 读取对照图文样本 `6a4f4989000000002200ba47`，返回并下载 5 张有序图片和 4 段动态照片，评论完成。用 `--comments none` 复测同一笔记前后，可见标签 ID、容器归属与当前选中标签一致。
- 未逐项实机遍历所有筛选组合。验证码及访问限制主要通过模拟分支验证。Ecom 详情使用 `rawNote` 和 `source.commentPages`，输出没有独立的原始 feed 响应副本。Mac 普通模式和签名验证见 [macOS 0.1.31 验收](release-evidence/macos-arm64-0.1.31.md)。Windows 原生构建与平台测试另行记录。
- 淘宝商品素材以搜推素材项目现有样本 `1084791862560` 回归。商家容器按已有路由得到 `URL_CONTAINER_CONFLICT`，固定实际路由的淘宝买家容器后读回 5 张主图、1 个视频、17 张详情图、8 张 SKU 图片。

采集结果与网页访问参数只存放于本机验收目录。本表仅记录脱敏证据。搜推素材接入示例见 [小红书取数契约](../../packages/ecom-cli/skills/ecom-cli/references/topics/xiaohongshu-research.md)。

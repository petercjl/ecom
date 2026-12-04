# Ecom CLI 签名取数接口

CLI 包维护可调用的只读接口、请求字段及业务响应判定。Ecom 桌面端验证 Ecom 签名、绑定店铺容器，并用该容器的原生会话执行 HTTPS JSON 读取。新的平台域名和业务路径可以通过 CLI 包分发，无需将逐接口名单编译进桌面端。

## 可发现入口

- `data routes --json` 列出当前 CLI 包内的签名取数能力。
- `data schema --operation <ID> --json` 查看参数、返回判定、平台和认证方式。
- `data read --operation <ID> --container <容器> --params-json <JSON> --json` 执行实际取数。使用 `--instance` 或 `--profile` 指定浏览器。
- `doctor --json` 返回浏览器的 `signedDataReadProtocol`。新取数入口要求协议值为 1。已有 `sycm` 命令和 Dev 达摩盘签名协议继续使用原入口。

## 接入与签名

1. 按项目取数流程核对平台页面、请求、响应和只读语义。一个签名定义绑定一个操作 ID、目标平台、HTTPS 来源、路径、方法和到期时间。
2. 在 `ecom/data-routes/` 写定义。常量查询参数和 JSON 请求体由签名锁定。可变参数逐项声明位置、类型、必填或默认值，整数声明上下界。声明响应成功条件，并根据调用需要使用平台结果。
3. 用仓库中的 `packages/ecom-cli/scripts/sign-data-route.mjs` 为定义生成新信封。签名私钥受本机权限保护，保存在包和仓库之外。维护者可通过 `ECOM_DATA_ROUTE_SIGNING_KEY` 指定受保护的签名密钥文件。浏览器和 CLI 只信任产品路由公钥。签名产物放入 `packages/ecom-cli/lib/data/routes/`，文件名为操作 ID 加 `.json`。续期后走相同 CLI 验收与分发流程。
4. 用同一浏览器进程验证 CLI 分发。验收要核对浏览器实例、容器、平台业务响应和数据范围。需要桌面登录时使用对应的既有 CLI 登录流程，再执行同一读操作。

## 执行边界

- `browser-cookie` 使用选定容器在目标 HTTPS 来源适用的浏览器会话。新域名由产品签名清单登记，现成的 Cookie 会话查询无需新增原生平台代码。
- `sycm-meta` 和 `alimama-access` 复用原生会话初始化，浏览器只在对应的第一方来源使用这两种认证适配。签名清单可选择万相台认证字段放在查询参数或请求体。
- 浏览器执行固定 GET 或只读 POST，检查签名、到期时间、参数及容器的平台归属，禁止重定向和调用方注入认证信息。没有新认证方式、不同响应载荷或页面自动执行能力时，记录对应缺口再增加必要的原生能力。

操作 `data.alimama-material-items` 使用万相台商品物料接口。业务字段可对照 [商品首次上架时间](../../packages/ecom-cli/skills/ecom-cli/references/queries/alimama-item-first-listed.md)。

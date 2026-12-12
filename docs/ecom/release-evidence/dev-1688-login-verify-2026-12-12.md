# 1688 前台容器登录验收

- CLI 自动点击提交 `7f388e223`。macOS Dev 真机返回 `loginClick: delivered`，1688 随后显示手机身份验证，用户确认点击验收通过。对应验证页返回 `verification-required`，已有验证页不会再次点击登录。桌面登录回归测试 26 项通过。
- 原生登录核验以 1688 首页访问的 `https://gobuy.1688.com/pc/base/account` 为依据。成功响应包含有效账号标识时记为已登录，访客成功响应没有账号对象。请求在指定容器的原生会话中执行，仅保存状态与时间。
- 提交 `b5064303bf147a654ab366556b170442dda46b22` 通过 macOS arm64 Dev 增量构建和重启。北京时间 23:31:51，`ecom-cli containers verify` 对同一个已登录 1688 前台容器返回 `signed-in`、`authenticated` 和 `verificationSupported: true`。账号管理页的同一行显示「已登录 · 登录已核验」。
- `shop_identity_parser_tests` 共 9 项通过，覆盖 1688 已登录、访客、错误响应和无效账号标识。此次真实核验覆盖 1688 前台会话，卖家后台权限和 Windows 真机流程待单独验收。

# 接入与验收

1. 从仓库根目录读取项目 AGENTS.md，使用已有 CLI 源码、路由、容器绑定与结构化错误。开发 npm 能力包时按准确名称加载 `cross-agent-npm-package-development`，配套 Skill 的创建或修订按 `portable-skill-creator` 的流程进行。
2. 已有桌面能力可满足需求时验证 CLI 改动。新增原生路由、会话适配或后台执行能力时按原生开发规则实现，使用 `node ecom/build-dev.mjs` 走已提交源码的增量构建和正常重启。开发测试使用工作区 Dev Profile。
3. 从 `packages/ecom-cli/bin/ecom-cli.mjs` 调用候选 CLI。先执行 `version`、`doctor --profile`、`containers list --profile` 和对应 `schema`，固定实际 Dev 实例、容器 ID 和参数。用户指定优先，其次本地配置 `defaultDevContainer`。缺少目标、无法唯一匹配或身份待确认时请用户选择。
4. 发起读取，核对来源、操作 ID、业务状态、容器、请求范围、字段和分页。会话未登录时优先用 ecom-cli 自动恢复。淘宝使用有恢复能力的注册读取或 `shops open-login`，始终传入当前 Dev 实例与同一账号。先检查 CLI 登录回执，再确认目标服务的会话并重跑原读取。仅在 CLI 确认需要验证码、人工验证、缺少凭据或当前服务的自动登录能力时交给用户。保留登录点击、商家页到达和目标服务授权的实际结果。无记录、缺少字段、权限受限和接口失败分别报告。
5. 报告说明页面、接口、CLI、桌面改动和 Dev 实测。9223 的网络证据用于确认接口来源，Dev 的原生读取用于确认实现。

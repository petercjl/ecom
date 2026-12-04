# Ecom Windows x64 0.1.26

正式载荷使用源码 `7ca7ddd5ebcce012b47a84bab5d46340f271cade`。在 Windows x64 实体构建机复用 Release 增量目录。更新助手自检、五个分片校验及重组、损坏分片拒绝检查通过。载荷经 SHA-256 校验传回 Mac。

同一版 ecom-cli 0.8.0 候选包在隔离目录通过 Windows 安装、配套 Skill 完整性与签名路由目录查询。跨平台共用功能的真实店铺验证见 [macOS Dev 取数验收](mac-dev-signed-data-0.1.26.md)。

公共 npm 的精确版本与 `latest` 已确认。主包及五个分片均从公开 npm 下载，SHA-512 与待发布制品一致。

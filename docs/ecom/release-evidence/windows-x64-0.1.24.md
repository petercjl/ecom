# Ecom Windows x64 0.1.24

正式载荷源码 `05d3314f94b5ce20866ee6cdd8bf461395cd7efe`。在实体 Windows x64 构建机上复用 Release 增量目录完成构建。更新助手自检、五个分片重组及损坏分片拒绝测试通过。固定哈希将主包、分片和验证清单传回 Mac。

共用功能的 Dev 验证见 [淘宝详情跳转](mac-dev-taobao-search-2026-12-03.md)。本轮交付 npm 更新载荷。Windows GUI 安装、真实更新往返和回滚实测单独记录。

公共 npm 的精确版本和 latest 已确认，主包及所有 5 个分片实际下载的 SHA-512 与固定制品相同。

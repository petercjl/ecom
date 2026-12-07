# Ecom Windows x64 0.1.28

在物理 Windows x64 构建机上，通过 `node ecom/build-windows.mjs` 从已提交的源码 `a983987b5d630c003601842cd90d87ef18661e17` 增量构建。更新器自检、五个分块的完整载荷校验和损坏分块拒绝均通过。

共享原生取数能力的实测记录见 [Mac Dev 验收](mac-dev-platform-reads-0.1.28.md)。Windows 原生安装、正式更新和回滚验证分别记录。

公共 npm 的精确版本和 `latest` 均已核对为 0.1.28。主包与五个分块均已完整下载，与固定制品逐字节一致。重新组装的更新载荷通过 SHA-256 校验，结果为 `b278d5af68f2f72a1c4cdc9193522c04eed0339c50a9dd369dc238286f76e789`。

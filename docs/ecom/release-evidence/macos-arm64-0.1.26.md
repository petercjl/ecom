# Ecom macOS arm64 0.1.26

正式载荷使用源码 `7ca7ddd5ebcce012b47a84bab5d46340f271cade`。复用 macOS Release 增量构建目录，代码签名、平台和归档校验通过。更新助手自检与本地恢复校验通过。

在普通模式以隔离 Profile 启动正式候选包，ecom-cli 0.8.0 识别为稳定版并读到签名取数协议。指定不存在的容器时得到 `CONTAINER_NOT_FOUND`，请求未执行。真实店铺与协议验收见 [macOS Dev 取数验收](mac-dev-signed-data-0.1.26.md)。

公共 npm 的精确版本与 `latest` 已确认。实际下载的归档 SHA-512 与固定制品一致。

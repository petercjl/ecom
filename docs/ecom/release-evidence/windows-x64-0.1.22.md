# Ecom Windows x64 0.1.22

2026-12-01 从 3f7b59a158fdaf5648b6c68349119c954a2a9ade 在 Windows x64 构建机增量编译，生成 `Ecom-0.1.22-windows-x64.exe`。关联 [同一桌面源码的 Mac Dev 验证](dev-desktop-0.1.21.md)。

首次安装 EXE 的原生产品版本为 0.1.22，PE 架构为 x64。EXE 为 209,149,952 字节，SHA-256 为 `43bb29f54f197cdffe52fb377d0c9b1b5584d9dfe7b1f63e339eb1113ec2e27d`，与重新组合的更新安装器一致。更新器自检、分片重组和损坏分片拒绝均通过。Windows 实机首次安装待另行验收。

本轮交付首次安装包，Windows npm 稳定渠道仍为 0.1.18。

## 官网分发

2026-12-02 上架 [0.1.22 首次安装包](https://download.lumyne.cn/files/Ecom-0.1.22-windows-x64.exe)。公开 HTTPS 的两段 206 响应覆盖全部文件，按顺序拼接后体积与 SHA-256 均与本地发行记录一致。下载日志已核对同一文件的两段响应。首页 Ecom 卡片与对应架构的推荐入口均指向 0.1.22。

# Ecom Dev 任务 iframe 验收

2026-12-05，macOS arm64。统一入口增量构建并重启 Ecom Dev，原生源码为 `faecbb852f15969ab3fd4226f3d03544fe78ec26`。运行中的实例公开 `shopTaskFramesProtocol=1`。用 [双店铺验收脚本](../../../ecom/test-shop-task-dev.mjs) 的 `--frames` 模式，从源码 ecom-cli 调用原生任务入口。回环 CDP 用于编排测试页面、触发重载和读回任务面板。

| 验收项 | 实测结果 |
| --- | --- |
| 同源与跨域 | 两个临时店铺各有一个与顶层同源的 iframe 和一个使用不同回环主机名的跨域 iframe。四个框架都通过指定 ID 取快照、填表和点击，并读回各自写入的值。 |
| 店铺和框架隔离 | 四个框架 ID 不同。用 A 的任务请求 B 的框架，返回 `TASK_FRAME_NOT_FOUND`。用 A 的一个框架的快照操作另一个框架，返回 `TASK_FRAME_TARGET_MISMATCH`。两个顶层页面的同名字段和按钮均保持原状。 |
| 重载与恢复 | A 重载跨域框架，B 重载同源框架。重载提交后，旧快照的填表均以 `TASK_FRAME_CHANGED` 拒绝，且未执行。重新列出框架并取新快照后，两店都可继续填表与点击。 |
| 卡点与面板 | 跨店框架、错用快照、受限 sandbox、禁用按钮和重载后旧快照的错误码，均与 task status 和面板对应框架的提示一致。 |

测试标签、面板和两个临时容器均已清理。133 项 CLI 回归通过。iframe 中的点击检查作用于该 iframe 自己的文档及控件。验收覆盖本机回环测试页面。

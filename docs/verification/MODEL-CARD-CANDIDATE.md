# 模型配置与 WebUI 累计候选复验

2026-11-29；Windows / Node 24.15.0 / npm 11.12.1。基于 Pakka d1112f2、WebUI f76c687 的产品输入，Pakka dev 已含 Durable 1.7。本轮不修改产品行为。默认应用 SHA-256 `10cba42562ad95400ed356b48dee858f6cbda3702374e7488f520a7533b6dda8`，manifest `60d473ac8faa80f9cf3bf83d6492cd28c15525b48a6023c8d442de921d83817f`；[配对记录](../../integrations/webui/pairings/app-10cba42562ad9540.json)标明源码摘要与服务版本。

- 两仓原始源码字节快照在独立目录以锁文件 clean install、类型检查和完整构建通过。157 项前端输入与归档时逐项相同；重建应用归档字节相同。固定 client/protocol 的 lock integrity 与归档成员已核对；与新编译结果的 4 项 JS/声明文本只差格式（Prettier 归一后相同），不将不同 tarball hash 视为同一身份。
- Pakka 两批精确影响域回归 4 + 7 文件，19 + 12 项通过，无跳过；覆盖模型参考与配置 HTTP/客户端、授权、目录、Session 创建/重开及 Runtime 配置。WebUI reader-signals 11/11 通过。用合成配置与本地确定性 fixture，不调用付费模型。
- 重打 8 个发行包与已激活 release 对应归档逐字节相同，仓外空目录安装成功。安装态导入公开服务/协议/客户端，以可信 manifest pin 读取全部 716 项资产。8854 HTTP 再取 716/716 一致，active release 为 `d187332fc647e714f5842b6ded05c7148d8c169b19ed6a19db52b9ff369ecf5e`，未重启或触碰真实配置。
- 既有真实 UI 记录局限于各自候选：个人目录、模型参考/保存、Composer 回缩、笔记短屏和恢复、Provider 新建和保存，以及最终应用的跨 taskId 7/5 分组。此次没有重新操作所有页面或运行全仓 release 测试。
- 原工作树 npm ci 因正在使用的 tsc.exe 拒绝 unlink；未终止分析进程，以标准 install 恢复原树依赖，版本与干净安装核对。另一次影响域运行因空闲内存低于 runner 门槛被阻止，未算作通过；资源可用后完整重跑 7 文件。pi-lens 历史汇总不是当前候选诊断；无法确认的 push-only clean、旧声明、CSS 风格提示不当作通过或产品错误。类型结论依据本次锁定安装后的 tsc。

本轮完整本地证据包 `2026-11-29-model-card-dev/checks.zip`，215466 字节，SHA-256 `eadc1d110140e34930394a36ceec9d1e44288f4f2224db5c6b97f233a9ff33dd`。仅本地保全；前序实屏证据分别保留各自身份。

## 首轮审查修复候选

Windows / Node 24。配对应用 `da3a9b3d4c4d0162`（输入清单 SHA-256 `670a9f9987d06f6350885a3fc6d494b5761fd2ed23d71631e5b32b4817b7e9fd`）。两仓类型与构建通过；13 个 Pakka 文件共 39 项、独立编辑器草稿 1 项、阅读投影 11 项通过。真实 Pi/SQLite 覆盖目录提交前置条件、MAS owner 与转交、固定 child 重开和旧登记。仓外八包离线安装；716 项安装字节和隔离服务 HTTP 资产通过。独立 Edge 实屏使用合成参考、真实原生配置保存与核对；完成嵌套微调、非法输入、条件撤销、390px 反馈、确认保存后读取失败与未知请求核对。未在旧实现运行竞态、未重跑全仓或全部历史页面，未部署 8854。

本轮完整本地证据 `2026-11-29-model-card-review-fix1/checks.zip`，521476 字节，SHA-256 `8df71c0c3701db9ef35555a31ff3c7593a2d9362a672ccd072684ff98f038d2d`。

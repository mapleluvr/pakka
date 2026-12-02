# 实施与验证

- [x] 固定 Pi 1.7.0 源码、补丁、构建锁、归档身份。
- [x] 三项 Durable 能力迁移；移除 Chord companion，覆盖新增 payload hook 后撤权。
- [x] 原生 17 文件 / 361 项、仓外 11 项及声明检查通过。
- [x] Pakka 观察、任务、Schema、维护终态与依赖适配；构建、全仓类型检查通过。
- [x] 首轮 7 文件回归通过；记录 npm lock 缺失及标准 lock 重建后的 ci/build 通过。
- [x] release 跑完 297 文件：首轮 936 通过、5 失败、2 跳过；四份失败文件固定产物后 18 项通过。两份为重建期间资产缺失，另两份原因未定，保留原始结果。
- [x] 实际 1.4.0-pakka.4 Session 空闲与中断队列升级，原生提交身份及 unsafe 工具不重放核对。
- [x] 流式 deferred progress 先复现缓存失效缺口，再修正并通过定向测试。
- [x] 仓外配对产品消费全流程通过，包括 headless、主 Agent/MAS/RSI、命令入口、维护升级/回退与 WebUI 工作台。
- [x] 固定本地证据包及整体 SHA-256、兼容账本和工作区交接；完整差异、格式、安装版本及归档身份已核对。

PR 交付：用户已授权将 `pakka/durable-170` 提交、推送并向 `dev` 发 PR。产品源码与已验收版本保持一致；合并及 npm 发布分别处理。

测试分类：保留现有拒绝、队列、恢复、只读历史与维护测试的独立故障检测；live-preview 追加 sleeping/waiting 读取和真实 HTTP 两段流式预览场景，沿原 heavy 分类；分离活动观察与持久回执故障。升级探针为本地版本配对证据，不固定内部文件结构到产品测试。共享 Durable/adapter 影响面选 release；exports/vendor/依赖选仓外安装消费。全程使用隔离配置和本地 HTTP provider。

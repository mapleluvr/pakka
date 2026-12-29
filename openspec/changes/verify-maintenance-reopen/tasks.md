# 原会话维护复核

- [x] 在隔离原库上复现 #57–62，并留同端点、原目录、可证明子登记与直接回退作对照。
- [x] 共享重开判据；保留独立目录、已登记子库、无权审批失败和缺失证据的区别。
- [x] 校验备份执行器与混合域；区分普通恢复、旧记录和回退，核查实际恢复物。已完成操作只读核对。
- [x] 运行中先预检，管理端按原请求发布已验证的拒绝。失联与无日志仍按未知保护。
- [x] 更新状态、操作指南、SDK 契约；登记旧端限制。
- [x] 完成固定安装、旧 CLI 交叉、主机管理中断和全量复验，记录限定条件。

## 测试分类

- `storage-maintenance` 保持 core，核对盘点不会替代指定身份。跨域审批、目录与旧登记分别由 `schema-evolution-reopen`、`personal-directories`、`mod-reopen` 在真实存储测试。
- `maintenance-release`、`maintenance-service`、CLI `maintenance` 分别覆盖取门前、恢复发布后和跨子进程的失效点。中断注入按实际暂存位置和持有记录验证，避免假定恢复 ID 与备份 ID 相等。
- 新增 `host-management-update` 用受控 CLI 响应验证错误身份、丢结果和既有日志，保留 heavy。服务端管理测试覆盖授权和再接纳；真实 TLS 服务与打包消费另验。已有 maintenance / webui 路径规则命中管理用例，Runtime 跨界按全量 release 选用，不改默认并发。

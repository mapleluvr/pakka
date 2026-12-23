# 能力缺口与目标主机管理

用户要求 GUI 的缺能力提示进入可执行的更新路径，区分实际运行发行和下次启动选择，并支持远端启停更新。原生传输 unknown 与旧节点缺 feature 分别取证。

用户已采用统一撤销：一次登录撤销、退出或过期后其派生维护授权失效，其他独立有效登录保留；Person 撤销影响全部相关通道。个人模式本人有效端等权，OS 首次接入是目标宿主边界。Runtime 停止后仍可判断/撤销；共同权威或同步机制由隔离原型裁定。当前本机回环控制与 Runtime 同生命周期，直接公开它不能满足跨停机管理；该结论已由真实后台 CLI 停止/重开原 Session 回归覆盖。

当前契约见 [本机维护](../state/local-maintenance.md)。完整形成记录、实现任务与增量规格由 [add-target-host-management](../../openspec/changes/add-target-host-management/proposal.md)、[design](../../openspec/changes/add-target-host-management/design.md)、[tasks](../../openspec/changes/add-target-host-management/tasks.md)、[target-host-management delta](../../openspec/changes/add-target-host-management/specs/target-host-management/spec.md) 承接；主规格在该 change 接纳归档时建立。原生取证工作入口是 GUI 工作树 `docs/.temp/capability-gap-plan.md`；实现进度不是交付证明。

- [x] 用户裁定统一撤销，更新当前预期。
- [x] 原生隔离旧 Runtime 接管/重开对照；此条件未复现故障，不声称定位根因。
- [x] runningRelease 启动入口观察、固定发行预览绑定及只读原升级状态实现与聚焦回归。
- [x] 本机中间 Tauri 完整升级/返回；最终同 EXE 旧/匹配发行对照完成，完整最终实屏由用户接手。
- [x] 首失败现场调查与对照：隔离条件未复现 TRANSPORT_OUTCOME_UNKNOWN，原失败调用仍未知。
- [x] 独立 authority/执行器/TLS/enrollment 与 GUI DPAPI 装配；真实中断查询收口、原 Session 重开。
- [x] 两独立登录停机撤销、native 拒绝与另一登录重开；过期、Person、旧快照防复活、竞态由聚焦回归覆盖。
- [x] Windows 三产物与自动门禁完成，隔离进程停止。
- [x] 父会话独立审查及 R1/R2/R3 修复复审完成。
- [ ] 用户执行 alpha09 最终 cu 实屏验收。

执行边界选择的证据：原 Runtime 路由停机后不可用，独立管理进程与共同 authority 在停机后仍处理当前授权；Windows 普通子进程在管理父进程被杀后退出，原结果保持未知，采用 detached 子进程后安装、冷备份、离线检查与激活继续，重开的管理进程按原 intent/Session/journal 收口。此处采用独立进程，运维者负责保活；未引入通用系统服务安装器。最终本地证据入口由 GUI 单份设计稿/接续维护。

父会话 R1 反例修复接续：离线维护原调用路径接入共同 authority；恢复登录采用撤销→业务原子回执→发布，恢复数据按原 restore ID 撤销独立域当前登录。补入真实 CLI、同 Session 重开、业务提交前后中断、原恢复重入、备份后登录撤销回归。R2 增加 `host-management.enrollment` 软件能力声明，实际未登记目标继续返回 grant 404；GUI 结合声明说明未装配，无声明时保留旧发行/未登记未知。

当前局部测试分类：maintenance-release 是文件/固定产物身份测试，保留已有文件的 heavy 分类；local-control 是真实 Runtime/SQLite/ACL/进程生命周期 heavy；gui-remote 覆盖公开 ping 与私有 RPC 授权边界。GUI native 维护适配回归关注确认后目标变化、预览变化及未知不可重放，前端回归关注原更新身份持久化与响应 Session 绑定。未添加固定文案或 DOM 形状断言。

## PR 候选验证

Windows / Node 24.15.0，从 `origin/dev` 的 `56b816a` 构建。首次用仓库默认 runner 执行时，Node 的 strip-only 模式在 `HostExecutor` 构造器参数属性处退出。改用显式属性初始化后，`npm run check`、`npm run check:boundaries`、OpenSpec strict、核心 71/71 和主机维护定向 32/32 通过。

`npm run pack:release` 生成 Runtime `0.2.0`，核对 7 份归档与清单字节均与已验证的 alpha09 配套发行相同。重编目录为 `artifacts/host-management-runtime-alpha09-pr-final/`，release ID 为 `0be6f64e245b8b775e2394e6ef8be03738ab079ff759ef56ade3d063ac90eee8`。本地证据 `alpha09-pr-runtime.zip`（37,269 字节），整体 SHA-256 `5FA0ADB04AF02B99A87DDC341682B8CF77D37C05B2E64F657C0684DFFCEED920`。

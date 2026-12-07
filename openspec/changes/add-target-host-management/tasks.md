# 实施与验证

- [x] 记录用户采用的统一撤销与独立有效登录等权。
- [x] 区分实际运行发行与下次启动选择；聚焦入口/哈希回归。
- [x] 升级预期发行绑定与原状态查询；缺失 journal 为 unknown。
- [x] GUI 本机真实预览、确认、停机、升级、原 Session 重开和返回任务；中间候选 Tauri 全闭环，最终组件同场景与同 EXE 旧/匹配发行复验。
- [x] 比较跨停机执行边界：Runtime 路由真实停机后失效；独立 authority/监听器已在真实产品装配中跨停机工作；系统服务适配尚无本树消费路径，未声称已实现。
- [x] 真实 PocketPeople/native grant 装配及停机撤销后原 Session 重开，另一份独立登录保持可用。
- [x] 远端安装/executor/TLS/GUI 原生凭据装配；真实 GUI 配对、OS 确认、DPAPI、可信更新中断、原回执收口、原 Session 重开。退出/过期/Person 撤销和旧快照防复活由真实 People/authority 聚焦回归覆盖，未声称每项都在最终 EXE 做过。
- [x] 两独立登录等权；最终原生客户端 A 撤销后 start/stop/update 均 HTTP_403，B 停机后仍可重开原 Session。撤销接纳竞态与丢响应由聚焦回归覆盖。
- [x] 同交付 EXE 旧/匹配 Runtime 对照完成，两者连接成功；旧节点 Agent Presets 缺能力、匹配发行可用分别实屏核验。原始 TRANSPORT_OUTCOME_UNKNOWN 未复现，首个失败调用仍未知，保留限制。
- [x] 父会话完成独立审查与 R1/R2/R3 复审，真实 CLI、恢复备份、未登记边界及启动失败处理回归通过。
- [x] 原计划对账及 Windows EXE/NSIS/MSI 构建。

- [x] 父会话 R1：离线 recover login / restore / rollback 接续共同 authority；聚焦真实 CLI、同 Session、中断及重入回归。
- [x] 父会话 R2：真实未登记目标的能力声明与 grant 404 组合；GUI 提供可执行 OS enroll/serve 说明，未知不冒充未登记。
- [x] 父会话 R3：隔离启动前置检查、逐进程身份登记；实际端口占用、无 GUI 假进程第二次 spawn 失败、仅检查模式验证。
- [ ] 由用户完成 alpha09 最终原生实屏，复验完整本机更新、返回原任务与窄屏等场景。

测试分类：新增 offline-login-authority 保持 heavy，纳入 maintenance/webui/release；与 maintenance-service 的 CLI 装配回归分别覆盖跨域提交中断和 OS 实际消费。gui-remote 用真实未登记目标验证声明/拒绝组合；启动脚本使用受控假进程，不冻结 DOM/文案。
原测试分类：maintenance-release 保持 heavy（固定文件/维护边界）；local-control 为真实进程/SQLite/ACL heavy；gui-remote 核验公开 ping 与私有 RPC 授权。后续 authority 纯事务模型可为 light；真实 People/Runtime/宿主装配留 heavy。局部测试通过不替代原生链路与全门禁。

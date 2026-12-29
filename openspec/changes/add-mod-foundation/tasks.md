# Tasks

- [x] 对照现有封闭声明与原生协调文档，跨进程取得只读实证。
- [x] 验证本地锁、组合、分面装配与失效隔离。
- [x] 原 Session 原子登记与重开、原请求只读、联机校对与撤权。
- [x] 托管 writer 交接、只读预检、CLI 与故障对照。
- [x] 同批七包、仓外实装、Dynamite 及主机回归、状态和交付文档、证据。

测试分类：
- `runtime-reopen-guard` 观察独占后撤权和登记替换，须真实 SQLite 与原登记；`mod-reopen` 观察同一旧持有者的批准、维护、身份与原生待核、竞争、保全与 CLI。两项 heavy，maintenance、webui、runtime/protocol 与 release 覆盖。
- `extension-mod` 将锁 / 依赖图和实际初始化、Agent 工具切换、格式降级、无效输出、双登录的校对、失权及原请求绑定放在同一真实宿主边界。复用既有 Runtime/HTTP fixture，heavy，webui、records、runtime/protocol 和 release 覆盖。避免把同一业务断言复制到 Client 与 GUI。三项均不进日常 core。
- 双入口刷新、撤权和闲置页面回收属于同一宿主边界；CAS 版本竞争必须与同请求已提交的胜者分开验证。固定分面换锁恢复、必需依赖并发和可选项不停用复用 `extension-mod`。主子库保留与常规阻断诊断用 `mod-reopen` 真正启动 CLI。复用上述选择与重型分级；多登录容量和丢包位置在仓外真实 Client 加压，不扩大日常 core。
- 首次交付（R3 / R4）：先在冻结的 R3 运行全源 release，后续因独立接续反例修正拒绝原因，限定到 WebUI 宿主、出口和单一测试文件，R4 选择受影响的 16 个文件、check、固定安装包和跨进程、旧读者及默认产品对照。旧端与实物组合用本地实验复验。此轮以 `pack:release`、身份预检、隔离 npm ci 和五个实际消费者场景核实分发；不另选 `smoke:package` 或第二次全源 release。用户桌面和真实提供商不在此验收范围。
- 试用收口：协议、Client、Runtime 版本拒绝识别与 launcher 共同变动，以 R5 全源 release、check、实物与混版对照扩大核查。R6 仅调整 WebUI 证明缓存及其回归，选 19 个文件，覆盖 Extension、登录与授权观察、接续、公共 Client 和协议，重验安装与同库行为；按输入清单及七包逐项比对确认其余范围，不重复上一轮全源运行。另对同一批输入运行 `smoke:package`，核对重新生成的归档、完整与 headless 安装、声明、升级回退和实际公开入口。
- 提交门禁：纸张规格样例按原字节入包，固定 LF，另用 Windows 暂存树普通检出核对七包与清单；此项属于打包身份复核，不增加运行时测试。
- Runtime 线自查：未通过校对与已提交响应丢失分开；只读预检与原库写打开分开；撤权中与提交后回查分开；停用外观与停用后台分开。保留身份、合成数据和证据边界，见[结果与限制](../../../docs/verification/MOD-FOUNDATION.md)。独立 GUI 与整套开发包由各自负责人验收。
# 对象与形成依据

用户决定：个人模式本人所有有效登录具有相同管理权限；一份登录不是硬件设备。目标主机 OS 首次接入与按端管理授权分开；登录退出、撤销、过期同步使其派生维护授权失效，Person 撤销影响所有通道。Runtime 停机后仍须判权/撤销。

已有能力：固定 release 清单与归档校验、冷备份、离线健康检查、原 Session、升级 journal 由维护 CLI 提供。GUI Rust supervisor 可独立于本机 Runtime 生存。真实 local-control 回归显示 Runtime 停止后其路由一起关闭，因此直接网络公开 local-control 无法实现停机管理。

局部实现：启动时核对实际入口与选择哈希后保存冻结 runningRelease，未取证返回 null；升级接受预期 releaseId 并在写入前比较；upgrade --status 只读原 journal，缺失返回 unknown。GUI 的选择确认与目标变更检查由 native 实现。

采用共同可达 authority：独立 SQLite 授权账本位于业务备份之外，首次 OS 登记绑定原 Session。PocketPeople 通过通用 `PocketLoginAuthority` 协议先准备撤销，再提交自身状态，最后发布新增授权；撤销 tombstone 不随旧快照重新开放。登录派生凭据只保存哈希，管理接纳与撤销以 `BEGIN IMMEDIATE` 事务排序。原操作接纳先持久化，执行回调只由首次接纳者获得；执行/发布失败保留 accepted 或 unknown 并阻止冲突新操作。

形成依据：Runtime 内路由在真实停止后不可达，不能承担停机管理；系统服务适配在本树无已存在消费路径；独立监听器与原 Runtime 生命周期分开可以直接组合公开能力。真实 `startPocket` 产品回归已验证两份独立登录取得 native grant，登录 A 停机、B 在停机后撤销 A、A 返回 403、B 重开原 Session，旧 A 登录不复活且模型请求数为 0。复合验证覆盖授权过期、Person 撤销、旧快照重开、接纳/撤销次序及丢响应查原回执。测试入口：`apps/server/test/{host-login-authority,host-management,pocket-login-authority}.test.ts`、`apps/webui/test/host-management-product.test.ts`。

生产安装、TLS 监听、固定 OS enrollment 与 GUI 原生 DPAPI 凭据已装配；实际执行器调用固定 CLI，最终实屏仍由用户验收。父会话发现离线维护绕过共同 authority，因此 OS recover login 接续同一 prepare/业务提交/commit 顺序；restore/rollback 在发布前按原 restore ID 单调撤销独立域所有当前登录（不只备份中的登录），中断保留拒绝，重入不重新初始化或续期。不能把 bearer 缓存或 Session DB 副本作为当前授权，authority 不可达时拒绝；已接纳效果按原操作安全收尾。

发行信任：目标 OS 管理者提供可信固定清单及归档，哈希仅验证一致性。远程客户端只能选择已批准候选，不能提供任意 shell、任意文件路径或下载 URL。

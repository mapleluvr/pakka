## Tasks

- [x] 真实宿主与连接层先复现无能力、拒绝及中断；定义有界命令和回执。
- [x] 验手动、竞争与跨工具，增补策略、计时和重开对照。
- [x] 固定可独立安装包；维护当前契约、测试分类、证据与限制。

## 测试选择

- `packages/client/test/webui-services.test.ts` 在原 light 边界核对作用域、尝试计数、操作回执和原命令相关性。此层可直接构造不匹配的结果，无需建立真实 Session。
- `apps/webui/test/generation-retry.test.ts` 用持久 Session、真实 HTTP 接口与受控模型响应，覆盖计时、竞争、授权、预算、工具已完成和跨进程恢复。`generation-retry-child.ts` 是崩溃场景的隔离写进程，随该测试执行。此组保留 heavy，按现有路径进入 webui、runtime、protocol affected 与 release；沿用现有 core 范围和选择规则。
- 长时间预算、多个 Provider 协议和跨设备原决定核对另用本地实验。跨专题回审和验证范围见[配套核验](../../../docs/verification/CONTINUOUS-OBSERVATION.md#配套候选回审)。

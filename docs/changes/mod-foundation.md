# 原工作随受信 Mod 组合重开

用户在原 Conversation 留下记录，另一进程更换组合后，仍需按原目标取回记录和提交回执。运行时代码、Session 自己的数据和来访者能实现的协议分开固定。

- 从已有 Extension manifest 和分面接入。旧解码器封闭，组合约定另行解码；每个选定实现先验固定字节与依赖，执行结果另列。
- 普通设置保存在宿主。新增状态要求随实际值进入目标 Session，和原请求回执一起提交。独立进程用公开 reader 预检后，托管打开才可在保全原登记后竞争写权。旧登记身份、存储批准、当前使用权限分别核对。
- 来访者提交明确支持的版本。同一登录允许多个 Client 独立校对；当前调用保留独立授权。确定写前竞争与丢失回包分开处理，原操作读取单列。未决结果回查不执行原动作。
- 显式恢复启动保留主库和子库原占用。普通托管接续在稳定登记上按实际阻断原因处置。固定分面启用和必需提供者停用互斥，旧初始化未确认时通过批准新锁、重开与显式恢复建立新代。

[产品范围](../state/product.md) · [WebUI](../state/webui.md) · [Runtime](../state/runtime.md) · [接入与故障边界](../reference/MOD-FOUNDATION.md) · [验证](../verification/MOD-FOUNDATION.md)

形成记录：[change](../../openspec/changes/add-mod-foundation/) · [proposal](../../openspec/changes/add-mod-foundation/proposal.md) · [design](../../openspec/changes/add-mod-foundation/design.md) · [tasks](../../openspec/changes/add-mod-foundation/tasks.md) · [新增契约](../../openspec/changes/add-mod-foundation/specs/mod-foundation/spec.md)。相关主规格：[Conversation Runtime](../../openspec/specs/conversation-runtime/spec.md) · [多 Session 恢复](../../openspec/specs/recoverable-multi-session/spec.md) · [受权应用](../../openspec/specs/authenticated-mas-apps/spec.md)。

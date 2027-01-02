# Pakka

Pakka 提供基于 Pi Durable 的受控多 Conversation Runtime、MAS 核心、公开协议/客户端和默认 WebUI 宿主；领域包与浏览器前端通过公开 SDK 和[固定产物](../product/README.md)组合。

当前预期从 [product](state/product.md) 进入，按职责查阅 [state/](state/)；操作、API 与开发规则见[文档导航](README.md)。

当前工作按所属 [OpenSpec tasks](../openspec/changes/) 接续：

- [生成失败后的恢复、计次与回执](reference/GENERATION-RETRY.md) · [形成记录](changes/generation-retry.md) · [核验](verification/GENERATION-RETRY.md)
- Runtime 与维护：[Agent 演进](../openspec/changes/evolve-agent-runtime-contracts/tasks.md)、[目标主机管理](../openspec/changes/add-target-host-management/tasks.md)、[产品装配](../openspec/changes/enable-product-runtime-and-launcher/tasks.md)、[主请求路由容量](../openspec/changes/configure-primary-route-capacity/tasks.md)、[默认上下文](../openspec/changes/adopt-default-dynamite-context/tasks.md)、[升级预检与容量治理](../openspec/changes/add-local-maintenance-and-delivery/tasks.md)、[重开与回退核对](../openspec/changes/verify-maintenance-reopen/tasks.md)、[Pi 1.12 配对](../openspec/changes/upgrade-durable-1-12-0/tasks.md)、[Pi 1.10 回退](../openspec/changes/upgrade-durable-1-10-0/tasks.md)、[Compresser](../openspec/changes/add-compressor-repair-session/tasks.md)、[辅助推理](../openspec/changes/add-auxiliary-tool-output/tasks.md)。
- WebUI：[核对原操作](reference/WEBUI-SERVICES.md#核对原操作)、[持续观察](changes/continuous-observation.md)、[观察助手正文](../openspec/changes/observe-assistant-text/tasks.md)、[历史检索与邻近记录](../openspec/changes/read-conversation-windows/tasks.md)、[受权材料交付](../openspec/changes/add-mod-materials/tasks.md)、[Mod 装配、接续与联机](../openspec/changes/add-mod-foundation/tasks.md)、[本人输入与工作核对](../openspec/changes/read-primary-work/tasks.md)、[独立前端](../openspec/changes/plan-independent-webui/tasks.md)、[Provider 配置凭据](../openspec/changes/plan-independent-webui/tasks.md#provider-配置凭据)、[插件](../openspec/changes/plan-independent-webui-plugins/tasks.md)、[模型参考](../openspec/changes/add-model-reference/tasks.md)、[导航与恢复](../openspec/changes/improve-webui-navigation-and-local-recovery/tasks.md)。历史候选的未通过项保留在各 tasks。
- 文档维护：[入口与清理任务](../openspec/changes/streamline-verification-and-patch-state/tasks.md)。本机计划位于忽略的 `docs/.temp/active-plan.md`；缺失时使用上述 tracked 入口。

```yaml
验证底座: npm run check、npm test、npm run smoke:package；文档按 development/README.md 检查
压缩键与活前提判据: 按契约边界归并；OpenSpec 保留来源，未编码约束与证伪依据留存
临时区退场边界: 核清独有改动与活前提后直删过程痕迹；固定证据包原字节保留
```

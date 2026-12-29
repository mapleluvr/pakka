# 模型配置参考

2026-11-29。用户批准将 pi-model-config 的 pi.dev 搜索与 Apply config 接到模型编辑页，并将 Pi 版本选择定位为内部兼容措施。

宿主新增只读 `model-reference` capability 和有界目录读取，使用实际 Pi 版本取得可消费参考；参考与本地模型覆盖隔离。前端可选择来源、查看每字段差异、应用草稿和撤销，配置保存仍经原版本与请求回执。详见 [state](../state/model-reference.md) 与 [服务契约](../reference/WEBUI-SERVICES.md)。

验证采用定向服务/客户端测试、真实目录读取、仓外发行包安装和隔离浏览器保存。最终候选、实际结果与证据包摘要见 [验证记录](../verification/MODEL-REFERENCE.md)。

形成记录：[proposal](../../openspec/changes/add-model-reference/proposal.md)、[design](../../openspec/changes/add-model-reference/design.md)、[tasks](../../openspec/changes/add-model-reference/tasks.md)、[delta spec](../../openspec/changes/add-model-reference/specs/model-reference/spec.md)。与已有 [WebUI 服务场景](../../openspec/changes/pakka-webui/specs/pakka-webui/spec.md) 配套，未更改原配置写入路径。

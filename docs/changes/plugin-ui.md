# 插件自主交互

用户批准插件自行设计交互，按需登记 Conversation 与工作台入口，WebUI 生成统一元信息管理页。公共 UI API 2 增加完整 metadata、可选 entries/residents 和 custom 放置；实例级发现保留对话 UI 描述，实际动作仍按原资源和当前授权执行。

Dynamite 的声明改动由独立包交付，默认产品通过固定归档消费。UI SDK、层级、驻留/释放、菜单与管理页由独立 WebUI 实现。

- [proposal](../../openspec/changes/archive/2026-12-01-plugin-ui-autonomy/proposal.md)
- [design](../../openspec/changes/archive/2026-12-01-plugin-ui-autonomy/design.md)
- [tasks](../../openspec/changes/archive/2026-12-01-plugin-ui-autonomy/tasks.md)
- [delta spec](../../openspec/changes/archive/2026-12-01-plugin-ui-autonomy/specs/webui-extensions/spec.md)
- [现有扩展场景](../../openspec/changes/pakka-webui/specs/webui-extensions/spec.md)
- [当前 state](../state/webui.md#插件自主交互)

验证按 protocol light 与 extension-facets/contract/client 影响域执行，真实浏览器使用独立消费者和隔离 Cookie 主机，不调用真实模型或编辑用户凭据。原实例暴露 Dynamite 的跨 Session 授权适配缺陷后，由独立插件包修复并更新固定归档；最终安装与 8854 复核见 [验证记录](../verification/PLUGIN-UI.md)。

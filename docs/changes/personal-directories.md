# 个人工作目录

个人模式本人可在新建 Session、创建和修改 Conversation 时选择主机任意现存可访问目录；协作模式保持按授权范围选择，文件访问隔离由 opt-in EI 独立提供。前端选择器将浏览、待选草稿和最终保存分别表达。

采用过程：先核对 WebUI 与 Runtime 的双层 cwdRoots 限制，按用户纠偏分离目录选择与文件访问。以真实 Pi/SQLite 用例复现根目录外拒绝后，增加可信 catalog 选择能力及精确 cwd 持久化。重开和原回执保持原对象身份；多 Session 的协作选择范围来自控制 Session。

- 预期：[WebUI state](../state/webui.md)、[目录契约](../development/WEBUI-DEVELOPMENT.md#独立选择模型和-conversation-工作目录)。
- 完整变更：[proposal](../../openspec/changes/archive/2026-12-01-allow-personal-host-directories/proposal.md)、[design](../../openspec/changes/archive/2026-12-01-allow-personal-host-directories/design.md)、[tasks](../../openspec/changes/archive/2026-12-01-allow-personal-host-directories/tasks.md)、[delta spec](../../openspec/changes/archive/2026-12-01-allow-personal-host-directories/specs/personal-directories/spec.md)。
- 相关主 spec：[conversation-runtime](../../openspec/specs/conversation-runtime/spec.md)；目录操作的详细契约由 state 映射至开发文档。
- 固定结果与本地证据包：[验证摘要](../verification/PERSONAL-DIRECTORIES.md)。

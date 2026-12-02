# 个人工作目录

本人在个人模式下需选择主机上任意可访问的项目目录。原先沿 profile/cwdRoots 的双层拒绝使目录浏览、Conversation 配置与新 Session 无法满足这一操作。用户明确将文件访问隔离交由 opt-in EI。

采用：个人本人可选任意现存可访问绝对目录；协作模式保持原范围；选择器提供清楚的浏览、待选与保存状态。Runtime 提供通用可信目录选择能力，WebUI 负责按人类模式授权。

影响：agent catalog 的可选装配与精确 cwd 持久化、server 目录读取与工作台准入、webui 子 Session 引导、独立前端选择器。协议形状及 services 7 保持。

见 [design](design.md)、[tasks](tasks.md)、[delta](specs/personal-directories/spec.md)；既有场景归属 [conversation-runtime](../../specs/conversation-runtime/spec.md)。

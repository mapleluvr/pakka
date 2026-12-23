# 插件自主交互交付验证

2026-11-30，Windows / Node 24.15.0 / Ego Lite。三仓累计未提交候选：Pakka 基线 88f12e1、WebUI 23b5f8b、Dynamite 1d4d27c；分支分别为 pakka/conversation-usage、pakka/conversation-usage、pakka/dynamite-webui。

UI API 2、resident-only、旧异步动作失效、入口注册、独立浮层和停用释放通过。类型检查、构建、独立 SDK 安装与打包通过。安装态检查覆盖 24 插件列表、跨页面来源保持、三点菜单功能窗口、固定入口、丢响应按原请求核对、原 Session 重开，以及桌面/390px/320px/短窗口。UI 生命周期回归 3/3。

上线原 NN 的跨 Session 读取曾因插件使用 Conversation 短 ID 授权失败；Dynamite 两个公开入口改用 people.resourceId(target)，保留原失败证据。真实 PocketPeople 回归覆盖双 Session、同号 Conversation 隔离、Owner 读写与回执、Viewer/撤权及重开。最终定向 6/6、Dynamite 全仓 424/424、仓库外安装包 1/1；修复文件主动 LSP 0 诊断。

原生升级到 release 66c6ccc7eb4fb94786b5b06474820c1276df43375c332918fddbdfb441b0b2d7，两个数据域健康，pendingTasks/queuedInputs 均为 0。8 个发行包、14,681 文件在独立消费者和运行安装均一致；716 项线上资源与 manifest 一致。8854 原登录的 NN 页面读取成功，原 Conversation/Session 和阈值 65 正确。

范围限制：驻留报告为独立消费示例，Memo/MAS/RSI 领域插件另行实施；未操作真实提供商凭据或配置，未发送付费模型请求，线上未保存 Dynamite 配置。未提交/推送/合并。

本地完整证据包：plugin-ui-evidence.tgz，1,478,423 bytes。SHA-256：c0d024cedc6dda55813b89e71ff8413efb415cb5184bdf0ef7fccd5162a32e8f。原始证据保存在工作区 .backups/2026-11-30-plugin-ui，未上传。完整接续见工作区 handoffs/2026-11/handoff-2026-11-30-plugin-ui.md。

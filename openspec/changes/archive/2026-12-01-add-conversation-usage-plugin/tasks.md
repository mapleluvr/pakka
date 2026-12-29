# 执行

- [x] 核对公开契约与 A/B 设计；隔离三仓基线。
- [x] Dynamite 设置、原请求核对、顺序应用、History Book 服务与独立 UI。
- [x] 有界调用数据、通用生命周期与配置模型推理；保持原身份和撤权检查。
- [x] Conversation 用量、范围联动、筛选和原回复定位。
- [x] 三仓构建/类型；Dynamite 全量 423/423；Pakka 定向 7 文件通过。
- [x] 仓外安装本地 provider 和浏览器首轮：6 调用、14070 tokens、缓存/费用、保存和 History Book。
- [x] 最终包重开、拒绝保存后继续编辑、320/390px 窄屏；8 包 1183 文件安装匹配。
- [x] 升级备份 schema 2 登记修复：真实子 Session 备份通过，子 Session 缺失仍拒绝。
- [x] 8854 原入口部署；716 HTTP 资源、8 包 1183 安装文件匹配。原两个 Session 健康，当前验收浏览器未登录；认证操作在隔离安装版完成，未另行签发登录。
- [x] 本地证据归档与交接。结果见 [验证摘要](../../../docs/verification/CONVERSATION-USAGE.md) 与工作区 handoff-2026-11-29-dynamite-usage.md。

验证选择：model-call-metadata 是纯投影，列入 light / webui affected / release；runtime-setup 与 strategy-configured-models 使用真实 Pi/SQLite、HTTP，保持 heavy，纳入 webui affected / release。既有 inference / configuration / extension tests 覆盖撤权、原回执和生命周期。Dynamite 的 settings/plugin 测试覆盖持久化、CAS、发布失权、顺序应用和 manifest 上限。UI 用实屏与安装路径验证，未新增永久 DOM 测试。Pakka 本轮未选全 release 回归。维护修复复用既有 heavy / maintenance affected / release 文件，新增一项覆盖 schema 2 多 Session 清单与缺失拒绝，未新增测试文件；修复前原例失败、修复后定向通过，原文件其他三项通过。

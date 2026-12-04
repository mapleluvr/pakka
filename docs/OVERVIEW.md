# Pakka

Pakka 基于 Pi Durable（当前固定补丁 `1.7.0-pakka.1`）提供受控多 Conversation Runtime、同 Session 与跨 Session MAS 协作核心、有界协议/客户端，以及默认 WebUI 产品宿主。领域能力（Dynamite、MAS DevPack、Memo、RSI）与独立浏览器前端（`pakka-webui`）在各自独立仓库维护，通过公开 SDK 与固定产物同 `pakka` 组合。

## 当前工程基线

- **核心包与应用**：`packages/{protocol,agent,mas,client}` 与 `apps/{server,webui,cli}`；固定产品装配输入位于 [`product/`](../product/README.md)，仓库外安装消费探针位于 `consumer/`。
- **边界与验证门禁**：`npm run check` 串联 Durable 补丁校验、全仓测试类型检查、`consumer/` 公开声明检查与 `scripts/check-boundaries.mjs` AST/导出边界扫描；`npm run smoke:package` 验证打包归档、headless 零 UI/零下游泄漏及受控产品流。
- **近期结构收口**：[单仓清理整备](changes/monorepo-cleanup.md)、[领域独立仓库](changes/domain-repositories.md)、[integrations 工程入口退出](changes/integrations-exit.md)、[插件自主交互 UI API 2](changes/plugin-ui.md) 与 [Pi Durable 1.7.0 升级](changes/durable-1-7-0.md)。完整历史形成记录见 [changes 索引](changes/README.md)，固定候选结果见 [verification 索引](verification/README.md)。

## 活跃接续入口（OpenSpec）

本地执行草稿使用已忽略的 `docs/.temp/active-plan.md`；缺失时直接从下列活跃 OpenSpec tasks 接续：

- **单仓清理与文档维护**：[clean-monorepo-boundaries](../openspec/changes/clean-monorepo-boundaries/tasks.md)、[extract-domain-repositories](../openspec/changes/extract-domain-repositories/tasks.md)、[streamline-verification-and-patch-state](../openspec/changes/streamline-verification-and-patch-state/tasks.md)。
- **Runtime、辅助推理与本机维护**：[add-local-host-control](../openspec/changes/add-local-host-control/tasks.md)、[enable-product-runtime-and-launcher](../openspec/changes/enable-product-runtime-and-launcher/tasks.md)、[add-local-maintenance-and-delivery](../openspec/changes/add-local-maintenance-and-delivery/tasks.md)、[add-compressor-repair-session](../openspec/changes/add-compressor-repair-session/tasks.md)、[add-auxiliary-tool-output](../openspec/changes/add-auxiliary-tool-output/tasks.md)、[adopt-default-dynamite-context](../openspec/changes/adopt-default-dynamite-context/tasks.md)。
- **WebUI 服务与独立插件生态**：[plan-independent-webui](../openspec/changes/plan-independent-webui/tasks.md)、[plan-independent-webui-plugins](../openspec/changes/plan-independent-webui-plugins/tasks.md)、[add-model-reference](../openspec/changes/add-model-reference/tasks.md)、[improve-webui-navigation-and-local-recovery](../openspec/changes/improve-webui-navigation-and-local-recovery/tasks.md)、[adopt-devin-frontend](../openspec/changes/adopt-devin-frontend/tasks.md)、[pakka-webui](../openspec/changes/pakka-webui/tasks.md)。

## 阅读导航

- [README](../README.md)：安装、启动与组件概览；[文档导航](README.md)：按使用、API、状态与规范检索。
- [state](state/README.md)：当前有效产品与跨模块预期；外部领域仓库定位见 [领域独立仓库](state/domain-repositories.md)。
- [development](development/README.md) 与 [Git 协作规范](development/GIT-WORKFLOW.md)：包边界、验证策略、分支与 PR 规则。

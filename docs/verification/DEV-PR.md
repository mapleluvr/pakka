# 累计 WebUI 交付提交核对

2026-11-30，Windows / Node 24.15.0。此次提交整理沿已安装验收候选进行，产品源码与 `plugin-ui-evidence.tgz` 中的三仓源码输入逐项一致；本次补充 A/B 方法文档、最终制品引用与开发配对记录。

提交前重新执行：Pakka `npm run check`、WebUI `npm run check`、Dynamite `npm run typecheck` 均通过；Pakka 7 个定向文件的 25 项测试全部通过，覆盖协议、调用元数据、Conversation setup、已配置模型推理、Provider HTTP/配置及扩展服务；WebUI 生命周期 3/3。既有安装验收包含 Dynamite 424/424、跨 Session 安装消费、716 页面资源及 8 包 14,681 文件核对，详见原插件验证记录。本轮未将这些历史检查记作重新执行。

主动 LSP 复查四个此前有错误记录的可检查文件均无诊断；大型 durable-adapter.ts 超出 LSP 行数限制，由全仓 TypeScript 检查覆盖。两项位于此次差异外的复杂度/调用数量提示延后；字符串 key 排序提示确认为误报。其余缓存提示包含风格、复杂度和未完成检查，本记录不声称全库 lint 清零。

23 个未跟踪中间归档及配对记录已校验后保全在工作区 `.backups/2026-11-30-webui-pr-preparation/intermediate/`。提交只新增最终前端、最终 Dynamite 插件和当前协议 vendor；已有 tracked 历史制品保持原位。前端原配对 `workingTreeInputsSha256` 仍指向构建当时输入，省略的两个未使用 protocol 归档保全在上述本地目录；可执行源码及当前依赖锁没有改动。

原安装验收证据包 SHA-256：`c0d024cedc6dda55813b89e71ff8413efb415cb5184bdf0ef7fccd5162a32e8f`。提交准备证据包：`webui-pr-evidence.tgz`；SHA-256：`30dcbad91773eb40a5f8bcb5795ed78967d39953f2c78c58fc81f0e25359ba37`。两份包均仅保存在本机，原始日志、截图和逐文件清单未上传。

当前最终制品见 [前端配对](../../integrations/webui/pairings/app-cfedf4487c22bf24.json)、[独立插件](../../integrations/extensions/default.json)及[插件安装验证](PLUGIN-UI.md)。

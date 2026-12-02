# Conversation 用量与独立 Dynamite 插件

## Why

用户需要在当前 Conversation 看到 Token、调用与上下文变化，并通过独立 Dynamite 页面配置策略、压缩模型和 History Book。已确认 A/B 设计及领域仓库边界。

## What Changes

- 有界历史提供原调用报告，WebUI 可筛选、联动范围并定位原回复。
- 通用 setupConversation 和 configured inference 支持插件在重开后恢复，使用当前已配置模型。
- Dynamite 自身提供配置服务、持久设置、Backend / React facet 与产品装配。

## Impact

protocol、agent Runtime、默认 WebUI 产品装配及独立 WebUI / Dynamite 包。保持原 Session 身份、权限和回执；普通读取无模型效果。

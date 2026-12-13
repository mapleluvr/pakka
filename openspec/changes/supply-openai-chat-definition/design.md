# 目录、连接与在线发现

`@earendil-works/pi-ai@1.7.0` 已实现 OpenAI Responses。公开 `builtinProviders()` 在 1.10.0 发布了缺失的聊天定义。采用其中的能力数据，交给原版本的公开 ModelRuntime 装配。限于已有该协议的内置 `openai`；不引入第二个运行时或改写用户的 `models.json`。来源与具体字段见 [catalog-supplement.ts](../../../apps/webui/src/catalog-supplement.ts)。

- 先检查用户文件和连接路由，再组合进私有快照。待复核连接保持停用，无效配置保持诊断，原生凭据解析、基础地址和调用实现均留给 Pi。
- 无覆盖默认值和实际加载使用同一补充定义。显式 `modelOverrides` 留给 Pi 最后应用。内置聊天目录已有同 ID 时跳过；升级 Pi 后移除已冗余的数据并保留行为检查。
- `provider-models.list` 查询与目录加载独立。在线结果不能自动引入定义、证明推理权限或触发凭据替换。公开参考目录也不写入运行配置。

早期总入口记录见 [enable-product-runtime-and-launcher](../enable-product-runtime-and-launcher/design.md)。本次增量只处理目录缺项，避免让兼容性修正依赖 Runtime 或已有 Session 的版本迁移。

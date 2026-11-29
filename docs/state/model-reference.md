# pi.dev 模型参考服务

实例的原生模型配置服务提供独立只读参考目录，供下游配置界面按字段适配。`model-reference.read` 通过 services 7 的 `model-reference` capability 显式发现。现有操作与协议版本不变。

## 读取契约

请求支持 query、provider、offset、revision 与显式 refresh；结果回显查询与 offset，最多 40 条，每条包含来源 Provider、Model ID、API 和白名单元数据。客户端检查查询相关性。仅模型管理权限可读，异步网络获取后重新检查当前身份与权限。

宿主使用实际 Pi 版本请求 `https://pi.dev/api/models?pi-version=...`，不附加本机认证、端点或搜索词，不跟随重定向；检查 `x-pi-model-catalog-minimum-version`。响应限 8 MiB，单条投影限 32 KiB，目录限 20000 模型、512 来源。chat 投影排除身份/transport/认证与自定义 payload 字段；无效行跳过，空目录拒绝。

参考缓存由当前服务实例持有，成功快照一小时内复用。失败获取节流 30 秒，显式 refresh 可重试；失败时保留原快照并标记 stale。请求指定 revision 时不可混入其他快照。关闭服务中断未完成获取并清空缓存。

## 配置消费

该服务不写 models.json、不刷新运行时模型、不调用推理。下游决定字段选择并通过既有 `model-connections.validate/write/lookup` 提交；原保存版本与回执契约继续有效。兼容目录仅说明运行时可消费，端点能力与价格仍取决于实际提供商。

# Conversation 调用数据与通用插件装配

历史 DTO 的可选 call 字段提供原响应中的 provider、model、timestamp、usage、cost 和分叉归属。沿用 resource.history 的分页、字节限制、固定原文引用和当前身份检查。调用数据属于当前 Conversation；累计 Session 用量不用于还原单次请求。旧记录的全零占位报告视为未知。

Runtime 的 setupConversation 是可信宿主生命周期端口，在新建、重开和配置重绑定后、接纳输入前执行，并在关闭时释放。初始化失败不向调用方暴露半完成的 Conversation。配置模型是推理运行时输入，不改变原 Session 的 profile 指纹。

辅助推理可使用已配置 Models，通过 Pi 公开协议实现发送；原有批次限制、发送前撤权检查和回执保留。Dynamite 策略、记史、配置持久化及 UI 在独立 package 中实现。默认产品通过固定归档及通用 assembleProduct 装配，核心不导入其领域模型。

当前调用历史没有完整的请求起止时间、价格快照和压缩应用事件。已保存的 cost 作为当时估算值；缺失值保持未知，不能用当前价格反算旧费用。压缩与记史运行记录仍由对应领域服务提供，普通 Conversation 响应列表不声称覆盖其独立内部请求。

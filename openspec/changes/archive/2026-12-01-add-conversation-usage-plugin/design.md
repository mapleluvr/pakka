# 设计

复用有界 resource.history，将原 provider 报告投影为可选 call。未知历史留空，分叉继承显式标记。当前实现不声称统计内部辅助 Conversation 或未落盘的 provider 重试。

宿主提供在接纳输入前执行的 Conversation 初始化与关闭回调；初始化失败关闭已取得资源。配置模型通过 Pi 公开发送实现，权限在凭据异步获取后再次核对。Session 的稳定配置指纹独立于模型目录。

Dynamite 通过公开 RuntimeRecords 保存版本与原回执。配置应用按 Conversation 串行进行，回执读取没有副作用，显式 reconcile 才重新应用当前已保存版本。用户的旧操作不能覆盖新设置。

默认产品消费 hash 固定的独立插件归档；领域策略、记史与页面留在 Dynamite。个人模式选配置目录模型，协作模式只有显式 policy 才增加限制。

# 设计

view 是可打开的界面；entry 是插件主动登记的位置与动作；resident 随插件作用域装载并在换页时保持。三者分别声明。UI API 2 要求用途、发布方、声明来源、交互说明与能力/数据用途。

设置列表独立滚动并保留搜索，详情分概览、能力状态和技术信息。实例级发现提供完整 UI 描述；选择 Conversation 后通过原资源解析执行登记动作。Backend action、读取权限和原回执仍使用原服务契约。

custom 根为非模态承载，插件负责外观、交互、焦点和可视边界；宿主管理归属与层级。app resident 随账户装载，conversation resident 随原对话界面作用域。独立插件页面不重复挂载 conversation resident。当前阅读目标与实例原资源分别提供。

停用/换版/退出使旧 context 失效；React effect 与 onDispose 释放订阅。控制丢响应保留 unknown，只查询原请求。原始安装和浏览器证据存本地。

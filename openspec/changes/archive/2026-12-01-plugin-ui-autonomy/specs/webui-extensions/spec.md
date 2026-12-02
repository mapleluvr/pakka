# WebUI 插件能力增量

## ADDED Requirements

### Requirement: 插件自主入口与驻留界面

UI API 2 插件 MUST 提供用途、发布方、声明来源、交互说明和能力数据用途。插件 MAY 独立声明 Conversation、工作台或管理页入口，以及随作用域装载的驻留 UI。

#### Scenario: 没有页面的驻留插件

- GIVEN 一个完整元信息且仅声明 resident 的插件
- WHEN 宿主装载并切换阅读页面
- THEN resident 保留同一实例，标准菜单保持插件实际登记的入口集合。

#### Scenario: 停用后迟到结果

- GIVEN 插件入口或 resident 正在异步读取
- WHEN 插件被停用、替换或身份结束
- THEN 旧 context 失效、组件卸载、订阅释放；迟到结果无法通过旧 context 打开 UI。

#### Scenario: 对话入口

- GIVEN 设置页发现对话级入口声明
- WHEN 用户选定原 Conversation
- THEN 宿主解析原资源并执行该入口动作，服务按当前授权检查。

#### Scenario: 控制响应丢失

- WHEN 控制请求效果未知
- THEN 页面保留原请求并仅查询原回执，重新启用不得代替原请求核对。

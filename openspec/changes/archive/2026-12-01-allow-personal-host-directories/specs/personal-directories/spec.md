# ADDED Requirements

## Requirement: Personal host directories

个人模式本人 SHALL 可在新建 Session、创建和修改 Conversation 时选择主机任意现存可访问绝对目录。服务 SHALL 在准入和发布时重新核验当前授权；协作模式 SHALL 使用获准 roots。

### Scenario: Outside-root selection and reopen

- WHEN 本人在个人模式选择原 roots 外中文或含空格目录并保存
- THEN cwd 与原请求回执持久化，重开原 Session 和获准继承继续读取该值
- AND 浏览、选择、保存和重开不产生模型调用

### Scenario: Collaboration and other catalogs

- WHEN 模式切回 collaboration 或独立默认 catalog 请求新目录
- THEN 新选择遵守原目录范围，已有配置继续可读

### Scenario: Picker draft boundary

- WHEN 用户浏览目录、输入错误路径或取消
- THEN 表单旧值保持，错误地址不可确认
- WHEN 选择此目录
- THEN 更新表单草稿，外层保存才提交配置

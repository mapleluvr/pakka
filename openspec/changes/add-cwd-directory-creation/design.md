# 目录创建契约

请求输入为 `{parent,name}`，操作创建一个直接子目录。parent 经 native realpath 解析并按当前 personal/collaboration 规则检查 roots；写入前同步重验规范路径和当前身份。名称拒绝路径分隔符、控制字符、Windows 保留名、尾随点/空格及 `.`/`..`。非递归 mkdir 确保既有文件或目录返回 `CONFLICT`，不会覆盖或自动采用。

创建表单使用现有 Session/Conversation 创建权限；既有 Conversation 使用完整 AgentRef 的配置权限。写入前和结果发布前重新核验当前授权。写入后失败保留 unknown；客户端和 GUI 不自动重试，要求刷新目录核对。目录创建立即生效，取消 cwd 选择仍保留目录。选择与保存 cwd 继续由原表单显式提交。

`directory.created` 返回规范 path 和可选 target；客户端严格区分创建表单响应与既有 Conversation 响应，并核对完整 Session/Conversation 身份。旧主机拒绝新命令时 GUI 显示升级/名称错误提示；直接输入现有 cwd 的路径继续可用。

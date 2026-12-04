# ADDED Requirements

## Requirement: 受权创建单个目录

服务 SHALL 按当前创建/配置权限和目录范围处理 parent/name，既有路径 SHALL 拒绝，效果后的失权 SHALL 保留 unknown。

### Scenario: 新建并选择工作目录

- GIVEN 有创建权限且 parent 在获准范围内
- WHEN 用户提交有效的单个 name
- THEN 主机创建一个子目录并返回规范 path，GUI 进入该目录；用户确认后回填 cwd。

### Scenario: 冲突、越界或撤权

- GIVEN 同名路径已存在、parent 越界或写入前失去权限
- WHEN 提交创建
- THEN 拒绝且不覆盖原路径、不创建替代目录。

### Scenario: 结果未知

- GIVEN 写入后失权或连接中断
- WHEN 客户端无法确认创建结果
- THEN 保留 unknown 并要求刷新核对，禁止自动重发创建。

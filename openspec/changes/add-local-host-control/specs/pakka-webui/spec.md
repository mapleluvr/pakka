## ADDED Requirements

### Requirement: 私密本机状态和停止

Pakka SHALL 在私密回环配对监听器提供本机状态和可选正常停止操作，所有控制路由使用 `X-Pakka-Pair-Control` 与既有恒时凭据比较、安全头门禁及 403 拒绝语义。公开监听器 SHALL 不提供这些操作。

#### Scenario: 可信宿主读取已就绪状态

- **WHEN** 持有当前控制文件凭据的宿主发出空正文 `GET /pakka-webui/local-status`
- **THEN** owner 文件、ready 启动记录、启动来源及维护定位全部持久化前返回 503 OPENING
- **AND** 就绪后返回 schema 1 的 `pakka.local.status`，包含真实 pid、nodeId、bootId、fingerprint、serverId、origin、endpoints、sessionId 与 ready/stopping phase

#### Scenario: 有界停止先响应再关闭

- **WHEN** 可信宿主在已装配停止回调的监听器发出空正文或最多 64 字节空 JSON 对象的 `POST /pakka-webui/local-stop`
- **THEN** 服务记录 stopping 并完成 schema 1 的 `pakka.local.stopping` 响应，含 pid 和 bootId
- **AND** 响应完成后幂等触发正常关闭；进程实际退出与 writer 释放作为单独完成条件

#### Scenario: 拒绝越界请求

- **WHEN** 请求具有浏览器、Cookie、Authorization、代理转发或 Fetch 元数据头，或 Host/本机地址/控制凭据不符
- **THEN** 返回 403，不发行配对码、不触发停止
- **WHEN** 通过认证的请求包含查询参数、未知路径/方法或未配置的停止入口
- **THEN** 返回 404
- **WHEN** 状态请求有正文、停止正文不是空 JSON 对象或正文超过 64 字节
- **THEN** 分别返回 400 或超限的 413，不触发停止

#### Scenario: 后台进程关闭与重开

- **WHEN** `pakka --no-open` 在指定 cwd 启动且 stdin 为 ignore
- **THEN** daemon 在 EOF 后继续运行；首次就绪状态意味着配对码可签发和兑换
- **WHEN** 本机宿主收到停止 200 后观察到退出 0，再以同一 PAKKA_HOME 启动
- **THEN** 原控制文件已移除，重新打开相同 sessionId，生成新的 bootId 和控制凭据

## 1. 内容归属

- [x] 核对现有方法、state、状态聚合页、任务与候选记录的关系。
- [x] 补齐当前 Durable patch 的产物声明与导航。
- [x] 将当前待办接到所属 OpenSpec tasks，移除重复状态页并修复引用。

## 2. 明确指定的清理

- [x] 删除三个根迁移跳转，并追加账本引用映射。
- [x] 忽略并取消跟踪 visual 工作区，核对本机文件身份。
- [x] 用 tracked-only 的红/绿实验分离稳定 reference 测试输入。
- [x] 将保留报告的历史视觉引用改为固定 Git 链接。

## 3. 本轮检验与评估

- [x] 检查引用、格式、active diagnostics、OpenSpec、补丁身份、账本追加性与受影响回归。
- [x] 形成通用方法和 verification 后续瘦身建议，供下一项决定使用。

## 4. 待决定的后续方案

- [x] 按 state-evo cleanup 将净缩减、权威指针、重入检查与临时痕迹直删写回现有 development 方法页；移除 state/changes 手工索引，当前入口收束到 OVERVIEW。
- [x] 本轮按用户范围保留 verification 与固定证据包；不另建同内容的 changes。

## 5. cleanup 重入核对

- `provider-accounts`、`cwd-directory-creation` 两篇仅为引用摘要：当前 state 与原 OpenSpec proposal/design/tasks/specs 完整承接，删除摘要不丢失独立前提。
- `thinking-picker`、`conversation-directory` 的展示、权限及原请求条件已进入 frontend state；固定版本结果仍在各自 verification。短记录退回 Git 历史。
- `session-budget` 保留旧协议不能解码零上限的成对升级条件；其余形成记录保留来源、未完成要求与候选限制，不以旧 checkbox 改写验收。
- 当前版本和 cohort 由 agent/root package 清单、锁与默认补丁校验维护；跨层 64 KiB 范围读取、32 MiB reader 缓存及其他系统预算继续留在 state。模型参考的局部容量/TTL 未进入默认 core 检查，保留现有声明。
- 检查：修改文件的 159 个本地链接/锚点、Prettier、diff、补丁身份校验与本 change 的 strict 验证通过。全仓扫描无新增链接问题；原归档待主 spec 建立的提示保留。仅文档，未运行产品回归或模型。
- 本机临时区：19 份源码副本均可由 Git 对象恢复，上游 checkout 无修改且对应既定 tag。过期调研通读后将未采纳问题迁到本机 active-plan；清出旧 checkout、安装探针、一次性日志与重复归档，共 21,932 文件、228,709,789 bytes。既定证据 ZIP 原 hash 不变；未合并 provider PR 的材料保留。

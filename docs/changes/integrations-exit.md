# integrations 工程入口退出

用户要求把独立领域的验证、历史调查和当前产品装配分清，并于 2026-12-01 指定在 PR #27 分支继续。当前构建读取的 frontend、SDK、Dynamite 归档集中到 product/；Memo 组合测试随 Memo 包组织；独立 Book 安装测试回归 Dynamite。MAS DevPack、Memo、RSI 拆仓另有规划，本变更完成 integrations 的退出。

旧 M0 JSONL fixture 与 runner 退出，编号、reduce、压缩限额、重开和授权由 Dynamite 的 durable.test.mjs 及 pakka 系列现行测试承担。M6 runner 的旧固定环境保留 Git 身份，原有 5 项 consumer-dynamite-product.test.mjs 与缺包拒绝接入当前 smoke:package。Pocket 原生探针属于采用调查，原始记录与源码保持可追溯；现行取消和恢复由 Agent runtime-jobs、runtime-backend-jobs、recovery 及安装消费承担。

当前标准安装拒绝了 server 的旧 `@pakka/dynamite@0.2.1` optional peer：产品与 Memo 已使用 0.5.0。将声明与锁文件对齐 0.5.0 后，标准组合安装及原 5 项 executable/CLI 产品测试通过；没有绕过 peer 校验。首轮 shell 启动曾无错误文本退出，同一安装目录的定向复验通过，原失败仍保留。

Memo 安装测试位于 packages/memo/consumer/history，属于 specialized/heavy，使用实际 SQLite、本地 HTTP 和安装包；通过 package 内 runner 显式执行，不加入核心轻型集合。Dynamite 独立 Book 同属安装边界。源码 test-selection 不变，因为本次迁移均处于独立安装入口。

完整记录：[change](../../openspec/changes/archive/2026-12-01-exit-integrations/)、[proposal](../../openspec/changes/archive/2026-12-01-exit-integrations/proposal.md)、[design](../../openspec/changes/archive/2026-12-01-exit-integrations/design.md)、[tasks](../../openspec/changes/archive/2026-12-01-exit-integrations/tasks.md)、[delta](../../openspec/changes/archive/2026-12-01-exit-integrations/specs/product-assembly/spec.md)。当前约定由 [delivery](../state/delivery.md) 与 [product](../../product/README.md)维护；此装配主题暂无独立主 spec。

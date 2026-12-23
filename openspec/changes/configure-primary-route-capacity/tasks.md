# 主请求路由容量

- [x] 默认产品装配只读本机策略，按完整路由选择；保留缺省、切换端点、策略损坏及重启的不同结果。产品边界用例并入 `product-runtime.test.ts`，沿用 heavy、WebUI affected 与 release；验证工作目录的同名文件不能声明策略，派发与尝试证据由 [Runtime 任务](../evolve-agent-runtime-contracts/tasks.md#主请求与原工作停点--2026-12-22)覆盖。
- [x] Windows、Node 24.15.0、npm 11.12.1，联合候选 B5（tree `3bfc4d596c4175d0ab8f6a98ef09a87d8958b810`）：装配测试 `product-runtime` 4/4，`product-auxiliary` 13/13，计入联合 155 项。pack:agent、check 与本项 OpenSpec strict 通过。未变更固定归档。完整本地证据同 Runtime，SHA-256 `1664cd1a6a4caa247a4b1412f57db54f73bb53f4268234fcea8e533dbf3a8a9e`。

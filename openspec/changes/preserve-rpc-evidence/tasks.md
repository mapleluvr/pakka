## 1. 实施与复核
- [x] 1.1 跨三路复现调用前取消、迟到读取与合格写回执；公开白名单诊断。
- [x] 1.2 对照原始目标换代前后、权限、错号与新写入。
- [x] 1.3 按真实尝试审计生成证据及只读副作用；验证固定安装件并记录范围和限制。

## 2. 测试分类

- `packages/client/test/pocket.test.ts` 用模拟 fetch 与既有回环测试对照三路 RPC 的取消、截止、错误证据和写回执，不打开 Runtime。保留 light；覆盖 records、webui、protocol、runtime affected 与 release。
- `apps/webui/test/webui-services.test.ts` 使用独立身份、持久 Session 和真实 HTTP，检查换代、重开、改名、拒写、撤权与原指纹，保留 heavy；覆盖 webui、protocol、runtime affected 与 release。
- 均在已有文件中，跨层验证由上述选择承接，不新增 core 常驻开销或改变 `scripts/test-selection.mjs`。本次按相关文件及独立安装消费选验，实际范围见[验证](../../../docs/verification/RPC-EVIDENCE.md)。

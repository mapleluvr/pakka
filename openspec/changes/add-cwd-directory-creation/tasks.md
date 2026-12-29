# 工作与验证

- [x] 公开协议、客户端目标关联和两条授权接线。
- [x] 共享单层目录创建；冲突、输入、范围、Junction 和撤权边界。
- [x] GUI 内联表单、创建进入、cwd 回填、未知结果人工核对及小屏滚动。
- [x] 构建/类型/边界检查与定向回归；隔离真实 Runtime 页面验收。
- [x] 固定发行部署、原生实屏复验；以两仓独立分支交付 dev PR。

实际结果见 [verification](../../../docs/verification/CWD-DIRECTORY-CREATION.md)。

测试分类：新增 directory-create.test.ts 为 light/affected/release，使用有限临时文件系统验证独立风险，不启动 Runtime。pocket-directories、session-creation 保留 heavy 的真实权限与 HTTP 接线覆盖。客户端/协议配置与 runner 为既有 light 检查。GUI 用真实浏览器复验布局与交互，避免固定 DOM/CSS 结构测试。

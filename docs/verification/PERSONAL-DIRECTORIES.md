# 个人工作目录验证

2026-11-28；Node 24.15.0 / Windows，Pakka 基线 `6a091a8c167f477ecda0f7c358d974a7b5d804dc` 加本轮改动；WebUI 基线 `c31b85689cf1f4277637bd2a199dcce7bb5b31f2` 加选择器改动。固定归档和源码输入摘要见[配对](../../docs/archive/integrations/webui/pairings/app-532aec3c8e5783d4.json)。两仓工作分支为 `pakka/personal-directories`。

两仓类型检查和构建通过；目录、配置权限/回执、继承、Session 创建和恢复的 9 文件 16 场景通过。最后调整控制 Session 的 profile 范围注入后，3 文件 4 场景复验通过。新增组合测试按真实 Pi/SQLite 列入 heavy、webui affected 和 release；不新增前端 DOM/CSS 持久测试。

仓库外安装 8 个发行包，默认前端验证通过。个人模式创建原根目录外 Session/Conversation、保存 cwd、关闭重开原身份成功；协作模式与普通 catalog 拒绝新的越范围选择。模型请求为 0。

Ego Lite 核对桌面、390px、320px、中文/含空格路径、筛选、错误地址、取消保留旧值、确认回填与外层保存。手机无横向溢出，长面包屑露出当前目录，焦点由圆角容器承接。探针的过时元素引用、动画等待及已兑换登录凭据均已纠正并复验；它们没有触发重复保存。

8854 已沿原 Session 启动，716 资产与归档一致。启动时发现已退出 PID 13080 留下两份 writer claim，原样保全后通过原生 recover writer 核对释放；未更改提供商配置或签发/撤销凭据。当前 Ego 标签页需要登录；完整表单流程在隔离安装实例完成。

LSP 主动检查中目录服务与前端无错误；4 条 backend 报告仍读取旧的生成声明，实际 dist 声明、全仓 tsc 及安装态执行均确认有效，已记录为 false positive。

完整本地证据包 `evidence.zip`：802,602 字节，SHA-256 `15409a0fe6413c5af11381b885efe2c4fb4c3fadab1603ee7872a1bbb90a192c`。原始证据仅本地保全，不提交或上传 GitHub。提交交付沿用上述固定源码输入与归档，后续组合安装单独记录。

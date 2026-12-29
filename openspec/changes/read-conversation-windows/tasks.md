## 任务

- [x] 复核原始会话身份、授权、原文跨度、时间和仅向前分页的能力缺口。
- [x] 先在真实服务和 Client 上验证装配缺口，再复用原生归档、受控投影和只读事务。以 64 KiB 跨段匹配、转义游标、邻页、追加和重开检查原文定位。
- [x] 补齐服务端、Protocol、Client；在同登录与另一登录、过期与失权、活动流与已提交内容间核对可披露范围。检索结果支持按字段续查，超预算的记录显式计为缺口。
- [x] 对照新旧端、独立安装、搜索传输和精确跳转，固化候选与[验证记录](../../../docs/verification/CONVERSATION-READING.md)。

## 测试选择

Agent 原生档案与 64 KiB 分段需真实 SQLite writer、只读 reader、跨版和容量对照，归入原 `conversation-preview` 文件。受权窗口与协议相关性经过实际 Host、HTTP 和包含未加载子库的 Session，采用原 `stored-history` 文件。两者沿用原套件与 heavy 调度，不扩大 core 默认入口。发布候选选择完整 release、check、独立 npm 安装与两代口径交叉验证；客户端页面和跨设备交互由各自消费方验证。

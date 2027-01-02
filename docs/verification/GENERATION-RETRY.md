# 主生成重试核验 · 2026-12-30

本地 Windows，基线 `b6d6f853a181b826cef9f63af0bdebcc8614a1b0` 上的 Intelligent UI 与本轮重试改动。R3 原始 616 输入集合 SHA-256 `a6ef934bd18ae8aa10004cc633c520d78f142bae642ba3e786327823a730e3dc`，七包 release.json SHA-256 `926a1582d3d9891e6b6654fe0237efb7fe49e57e443364ff51a363265f51ba52`。独立安装核对 14,910 项。相对 R2 仅 Agent 归档变化，服务协议与 Client 相同。

- 变更分类：Client 边界测试覆盖封闭解码与原命令核对；WebUI 实宿主测试覆盖身份、排程和原生持久化；独立子进程用实际终止验证崩溃，HTTP 回环核算请求次数。临时实验保留在本地，不将长等待或重复矩阵加入仓内日常用例。
- R2 完整 release（279 文件，4 workers）：1,028 过、1 失败、2 跳过。失败为 pocket-browser 的 completed click 跨重开用例在首次 snapshot 返回 authority/origin denied，未到重开。未更改该测试或放宽浏览器授权；同一用例分别在修复前和 R3 聚焦复测通过，首次失败原因未确定。R3 未重跑整套。
- R3 官方 pack、check、OpenSpec strict、6 文件聚焦回归通过（73 过，2 跳过）：重试、primary-request、webui-services、stored-history、launcher、pocket-browser。覆盖工具后仅补生成、并发唯一胜者、撤权、子 Session 默认、改口、停止、两种预算、旧回执与跨页计数。
- 已安装 R3，合成配置和原生库，三个本地响应模拟器：Chat Completions 固定 5 秒 × 20，21 次 HTTP、每次只有一条用户输入、20 次补发；Responses 指数实测间隔 2046/4045/8072 ms；Messages 两次固定补发。重开读取匹配归档。另核 TPM 暂缓与真余额拒绝、仅思考中断、停止、可见正文未决、单次 500/502/504。未连接外部模型，未推断真实计费。
- 主 Agent 自查降级：等待中杀死隔离写进程，按原 claim 核对退出并恢复后到期仅补一次；已收到第二次 HTTP 而未回包时终止，同一原库重开 R2 曾误报 running，R3 为 unknown，合计 2 次、保留补发 1、无动作、无第三次派发。进入历史仍可核对。未测真实供应商和 GUI 实机。

受限本地证据包 `pakka-generation-retry-R3-20261230.zip`（346,386 B）整体 SHA-256 `ff62d68d089563ed7fe72ada33a462528c28342c4c4ed9e444fccd066ac194fe`。

## 2027-01-02 · 已结束的空生成错误

Windows 本地，Node 24.15.0、npm 11.12.1，`edf9834614ad6f2f37e6edadbeb3d413a44c843d` 上的本地候选，617 项源输入清单 SHA-256 `31ffbbb6edd84c6ff7eec5ad2b8b65123b934bb9fdd0919a9c6dfd844b8325f6`。正式七包中仅 Agent 归档相对基线变更。独立锁定安装核对 341 个依赖条目与 14,912 个包内文件。

- 先用流内错误、无响应头、网关、仅思考及明确拒绝等五个场景复现差异。首次扩测有一个模拟服务碰到客户端禁止端口，改用现有 HTTP 监听器后两文件 13 项通过。终版 29 文件定向 180 通过、0 跳过，含旧派发未决、回执、权限、改口、工具和竞争；构建、类型、依赖边界、改动源码格式与 OpenSpec strict 通过。首次离线打包缓存不全，从本机匹配锁的内容补齐后重建通过。未跑全量 release。
- 主 Agent 自查：安装后以本机合成 Responses、Chat Completions、Messages 分别验证 200 流内空错误、断在响应头前可按策略继续；正文中断或明确余额拒绝均无补发动作。每种各 6 次模型端 HTTP。另在 Responses 用已执行的工具结果连续遇到陌生错误，5 秒 × 20 实等 101.410 秒、最短 5.036 秒，22 次模型端 HTTP、单条用户输入、工具只执行一次，耗尽后可手动继续。没有外部模型调用。

受限本地证据包 `runtime-010201.zip`（1,765,402 B）整体 SHA-256 `3e755e66bcf6d1a3c9fbe0c62c34bd423c5c8b106b24de8cf763d1a543a47846`。

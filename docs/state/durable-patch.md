# Pi Durable 下游源补丁

## 产物与组成

Pakka 维护版本固定的 Pi Durable 源补丁与可安装归档。补丁为 generation 提供明确的策略拒绝及请求级检查，为持久档案提供小元数据与连续字节范围读取，并通过独立 reader 观察现存 SQLite 的保存状态。

| 版本与角色                 | 固定输入                                                                                                                                                                                                | 归档与身份                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 可重建基线 `1.0.3-pakka.1` | [baseline](../../patches/pi-durable/1.0.3-pakka.1/baseline.json)、[source patch](../../patches/pi-durable/1.0.3-pakka.1/source.patch)、[构建锁](../../patches/pi-durable/1.0.3-pakka.1/build-lock.json) | [安装包](../../packages/agent/vendor/earendil-works-pi-durable-1.0.3-pakka.1.tgz)、[artifact](../../patches/pi-durable/1.0.3-pakka.1/artifact.json) |
| 可重建基线 `1.4.0-pakka.1` | [baseline](../../patches/pi-durable/1.4.0-pakka.1/baseline.json)、[source patch](../../patches/pi-durable/1.4.0-pakka.1/source.patch)、[构建锁](../../patches/pi-durable/1.4.0-pakka.1/build-lock.json) | [安装包](../../packages/agent/vendor/earendil-works-pi-durable-1.4.0-pakka.1.tgz)、[artifact](../../patches/pi-durable/1.4.0-pakka.1/artifact.json) |
| 可重建基线 `1.4.0-pakka.2` | [baseline](../../patches/pi-durable/1.4.0-pakka.2/baseline.json)、[source patch](../../patches/pi-durable/1.4.0-pakka.2/source.patch)、[构建锁](../../patches/pi-durable/1.4.0-pakka.2/build-lock.json) | [安装包](../../packages/agent/vendor/earendil-works-pi-durable-1.4.0-pakka.2.tgz)、[artifact](../../patches/pi-durable/1.4.0-pakka.2/artifact.json) |
| 可重建基线 `1.4.0-pakka.3` | [baseline](../../patches/pi-durable/1.4.0-pakka.3/baseline.json)、[source patch](../../patches/pi-durable/1.4.0-pakka.3/source.patch)、[构建锁](../../patches/pi-durable/1.4.0-pakka.3/build-lock.json) | [安装包](../../packages/agent/vendor/earendil-works-pi-durable-1.4.0-pakka.3.tgz)、[artifact](../../patches/pi-durable/1.4.0-pakka.3/artifact.json) |
| 可重建基线 `1.4.0-pakka.4` | [baseline](../../patches/pi-durable/1.4.0-pakka.4/baseline.json)、[source patch](../../patches/pi-durable/1.4.0-pakka.4/source.patch)、[构建锁](../../patches/pi-durable/1.4.0-pakka.4/build-lock.json) | [安装包](../../packages/agent/vendor/earendil-works-pi-durable-1.4.0-pakka.4.tgz)、[artifact](../../patches/pi-durable/1.4.0-pakka.4/artifact.json) |
| 生产依赖 `1.7.0-pakka.1`   | [baseline](../../patches/pi-durable/1.7.0-pakka.1/baseline.json)、[source patch](../../patches/pi-durable/1.7.0-pakka.1/source.patch)、[构建锁](../../patches/pi-durable/1.7.0-pakka.1/build-lock.json) | [安装包](../../packages/agent/vendor/earendil-works-pi-durable-1.7.0-pakka.1.tgz)、[artifact](../../patches/pi-durable/1.7.0-pakka.1/artifact.json) |

各 baseline 固定上游 release、commit 与下游版本；artifact 记录源补丁、构建锁和归档的 SHA-256。生产补丁的公开依赖 cohort 为 pi-ai、Chord、pi-codemode、pi-telemetry `1.7.0`。

生产选择由根及 agent 的 package.json/lock 绑定；`pack:agent` 在独立 staging 安装并捆绑所选实现，向仓库外消费者提供精确的下游依赖。生产 cohort 为 Pi AI/Chord/Telemetry 1.7.0 与 Durable 1.7.0-pakka.1；adapter 使用显式 checkpoint、持久任务 timer 和工具 output 契约，Schema 类型从公开 pi-schema 入口取得。业务 Session 与 Compresser 各自使用 SQLite、WAL/FULL；领域工作与恢复关系见[持久化声明](dynamite-persistence.md)。

## 生成拒绝与请求检查

`GenerationHooks.beforeRequest` 为当前请求返回以下两种结果之一，也可返回 `undefined`：

- `{ block: string }` 明确拒绝当前 generation。首个 block 生效，空字符串也是有效理由，后续 beforeRequest hooks 跳过执行。
- `{ messages, check? }` 提供请求消息及可选同步检查。所收集的 checks 在 hooks 完成后执行，并在 provider 的 `onPayload` 边界再次执行；既有 onPayload 回调链先完成，再执行检查。

block 或 check 拒绝通过同一事务结算本 run 已 placement 的输入：submission 为 `unanswered`、`reason: "blocked"`、`detail` 为拒绝理由，generation 以 `{ blocked: reason }` 完成。已接纳输入的提交保留，Conversation 可继续接收下一次获准工作，队列继续按原生 inbox/boundary 工作；拒绝由输入结算与 generation 终态表达，原生 `runFailure` 保留供观察和重开读取。

checks 具有请求/attempt 作用域，保存在执行中的回调链。恢复执行重新解析并运行 hooks，取得当时有效的检查；之前已提交的 partial 按原生恢复协议转换。落盘的 blocked settlement 与终结 generation 在 SQLite 重开后仍可读取。

普通扩展异常沿 Durable 的 report-and-skip 路径处理；策略拒绝由 block 或 check 表达。取消及独立的模型/存储异常沿各自契约处理。[Runtime](runtime.md)维护 Host、authority 与 unknown 的跨模块关系。

主模型由可信宿主提供的 Pi Models／目录选择 provider、模型与真实能力；显式旧配置保留原 OpenAI-completions 接缝。原生自动重试和自动压缩处于关闭状态，受控上下文策略由 [Runtime](runtime.md)及所属策略管理。辅助 inference 使用各自的 allowlist、预算及 pre-payload source guard。

## 字节档案读取

支持该能力的 Storage 提供可选 `entryArchive.header`、`scan`、`read`。header/scan 仅返回原 Entry、分叉来源、不可变提交身份和 UTF-8 编码字节数；read 按相同可见范围返回最多 64 KiB 的连续档案字节。既有完整 Entry、上下文、generation 和回执接口保持各自语义。

范围按持久 JSON 编码计量，不按解码后的文本字符计量。SQLite 的 JavaScript 编码字节缓存以 32 MiB LRU 为界，加一个串行取得的行和有界 header；更大记录继续按范围读取。后端原生临时工作仍可能依赖单条记录大小。

Pakka 在适配器内持有这项可信原生能力，在预览与详情请求中检查原资源、内容版本、来源和有效 read 权限，并在等待后重验。读取、模型执行上下文和浏览器 DOM 各自计量。详细接口、能力缺失和重建方式见[生产补丁说明](../../patches/pi-durable/1.7.0-pakka.1/README.md)与[观察声明](conversation-observation.md)。

## 原生只读历史

公开 SQLite reader 以只读连接打开现存的受支持 schema，并通过短期一致读快照提供原 Conversation、EntryArchive 与必要的已存 document。已结束快照的视图失效，close 释放其拥有的连接与读取；原 writer 继续承担初始化、迁移、提交和恢复。

reader 的返回能力只有读取。缺文件、不兼容 schema 或错误来源明确失败；读取保持原 Entry/commitSeq、分叉可见性和有限字节范围。Pakka 负责已知来源定位、原 Session 身份、当前授权及 DTO 投影。Chord 的公共只读连接、读事务和无 checkpoint 关闭负责 Reader 的数据库生命周期，Durable 负责原生存储语义。具体采用和交付工作见[只读接缝](../../openspec/changes/plan-independent-webui/readonly-history.md)与[只读契约](../../openspec/changes/plan-independent-webui/specs/durable-storage-reader/spec.md)。

## 执行环境接缝

Pakka 通过 1.7.0 的公开 `HarnessOptions.env`、`ExecutionEnv`、`NodeExecutionEnv` 和 `/tools` 接入[执行环境](execution-environment.md)。执行配置与中性 driver 由宿主提供，原生对象保留在 adapter；合作工具接收 invocation 绑定的能力。配置的环境无法取得时，adapter 返回显式 block，由本页的原生事务结算处理。普通 hook/env 异常的 report-and-continue 不作为强制门禁。

该接缝使用上述公开 API。源补丁负责 generation block/check/settlement；执行驱动、工具装配与插件承载属于宿主和 adapter 的能力。

## 升级与观察

Pakka 以 `observeCommits` 读取持久提交与回执，以 `observeDoc(LiveDoc)` 维护活动状态。活动观察可包含原生 deferred progress，回执以 stored commit 为准。冷观察只获取 LiveDoc；reload/dispose 解除旧订阅。原生 sleeping/waiting 工具在公共 DTO 中表示为 running。

升级原 Session 时，Generation、Tool、LiveDoc 按各自原生版本迁移，保留 Session 身份、输入与队列。升级前关闭 writer，保全完整数据及配套旧安装。版本回退使用对应的升级前副本；新版本已经推进的数据由新版本继续管理。

## 构建与使用

构建入口为 `npm run build:durable-patch -- <upstream-checkout> [patched-version]`，由[构建脚本](../../scripts/build-durable-patch.mjs)执行。省略版本参数时，构建与校验脚本从 `packages/agent/package.json` 的精确 vendor 依赖选择生产版本；显式参数用于选择固定补丁基线：

```powershell
npm run build:durable-patch -- /absolute/pi-checkout
node scripts/verify-durable-patch.mjs
```

1. 核对 checkout HEAD 与 baseline commit。
2. 从该 commit 导出源码，在隔离 Git 根检查并应用 source.patch。
3. 按构建锁执行 `npm ci --ignore-scripts`，使用同 cohort 的公开依赖编译并运行 baseline 所列回归。1.7.0 的 JSONC 配置由锁定 parser 解析。
4. 生产归档在独立 npm project 中以公开 exports/compiled dist 运行本地 HTTP、EntryArchive 和 Reader 消费者。
5. 将归档与身份清单写入所属版本目录。原 checkout 和已安装依赖保持各自内容。

[完整性脚本](../../scripts/verify-durable-patch.mjs)按所选版本核对归档、源补丁和构建锁。详细命令见 [1.0.3 说明](../../patches/pi-durable/1.0.3-pakka.1/README.md)、[1.4.0-pakka.2 说明](../../patches/pi-durable/1.4.0-pakka.2/README.md)与[生产补丁说明](../../patches/pi-durable/1.7.0-pakka.1/README.md)。

## 回归与记录

源补丁携带首个拒绝、hook 后撤权、payload 检查及 SQLite 恢复回归。生产 HTTP fixture 同时作为 source 与独立归档消费者，检查 receipt、idempotency、idle、后续允许请求的实际效果及普通 hook 异常。

Pakka 的[Durable 集成回归](../../packages/agent/test/durable-integration.test.ts)使用真实 Pi 与本地确定性 HTTP provider，观察生产接入的接纳回执、generation、请求和持久化结果。[工具回归](../../packages/agent/test/durable-patch-tooling.test.ts)检查版本选择与身份拒绝。

检查的选用和结论范围见[验证方法](../development/VERIFICATION.md)。本页维护当前产物、行为和输入输出；形成与调整见[1.7 升级](../changes/durable-1-7-0.md)、[补丁形成](../changes/durable-1-4-0-and-verification.md)及[独立 WebUI 接缝](../changes/independent-webui.md)，兼容性变化及构建/回归所得追加到[兼容性账本](../PI-DURABLE-COMPATIBILITY.md)。

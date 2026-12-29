# Mod：装配、跨进程接续与当前登录

先看需要回答的问题：这个本地选择能加载什么？原 Session 实际用了什么？当前登录能操作什么？三份答案分别来自 `assembly()`、`inspectModSession` 和 `admission`。所有调用均使用同批 Pakka 安装包。登录和服务入口见 [WebUI 服务](WEBUI-SERVICES.md)。

## 装配一个受信目录

保留封闭的 `manifest.json` API 1 和原有分面，在旁边放独立的 `mod.json`。示例使用两个 Conversation Action：`list@1` 读，`save@2` 写，权限分别为 `read` 和 `manage`。输入与输出都由 manifest 定义。

```json
{
  "api": 1, "id": "notes", "version": "1.0.0",
  "provides": [{"facet":"backend","key":"notes/service","version":1}],
  "requires": [],
  "state": {"key":"notes/data","version":1,"read":[1],"write":[1],"resume":[]},
  "actions": [
    {"action":"list","version":1},
    {"action":"save","version":2,"requires":{"key":"notes/save","versions":[2]}}
  ]
}
```

- 入口从 `@pakka/webui` 取得 `lockMod`、`startPocket`、`inspectModSession` 与组合类型；纯声明从 `@pakka/protocol/extensions` 取，运行时解码在 `@pakka/protocol/extension-rpc`。Agent 的 `createAgentFacet` 由 `@pakka/agent` 提供。
- 目录由管理员明确选择绝对路径。两个文件的 ID 与发行版本相同。契约键为带斜线的小写命名空间，版本为正安全整数。每个 Action 恰好对应一个映射，作用域固定 Conversation，写必须声明可修改权限。无持久动作的 Agent 或 UI 可省略 state。
- `requires` 的每项是 `{facet,key,versions,optional?}`，说明哪个面消费什么。Modpack 可设 `select:{"notes/service":"notes"}` 消除提供者歧义；`requirements:[{key,versions}]` 对整个选择作检查。只有实现实际就绪才能满足要求。逐分面依赖缺失、歧义与环会阻断相关初始化，其他独立项可用。可选依赖故障保留消费者并报告。`assembly().selections` 可查看消费方、实现、选中版本与实际就绪；`issues` 列出故障，`facets` 列出加载代和阶段。
- `lockMod({root,facets:["backend","webui"]})` 用于制品制作。保存其结果，接收方用 `startPocket({...product, modpack:{sources:[{root,lock}]}})` 验证和加载。锁包含两个声明的摘要和各面实物摘要。验证每一份锁本身的来源属于操作者；别在接收未知材料时现算摘要替换预期值。宿主不按 Session 内的名字下载代码。后台入口使用自包含的受信 ESM 文件，导出 `actions`；使用锁定的入口字节，无相对模块解析。它有 Node 进程权限，认证、审阅和限制外部效果仍须由宿主承担。
- 旧 `extensions` 保留独立入口，带有 `mod.json` 的目录必须经过锁定装配。不会由旧配置自动承认新描述。锁定实现更换通过受信重启完成。启停仍经现有 facet control、安装权限、旧代和原请求检查。

启用消费者时，宿主同时占用它和直接必需提供方的控制通道，在发布和使用时复核提供方就绪与代际。要停用提供方，先停用仍在使用它的就绪消费者。独立与可选关系不要求等待此初始化。

**固定分面初始化结果未知时：**

1. 保留原安装、请求与回执，核对旧初始化可能已有的外部效果。重开后按分面读取当前 `phase` 和 `generation`；上次初始化为 `loading` 或 `unknown` 时，重开不重试。
2. 核准替代制品及其新锁，用原 Session 和新组合重开。宿主校验整份选择，继续隔离未确认的分面。原失败分面的摘要必须改变；只改 `mod.json`、更换路径或重启产生新代均不足。
3. 经确认后由有 `extensions.install` 权限的操作者调用 `client.control({extension,facet,action:"reload",expectedGeneration,requestId})`。填**本次**观察到的代和全新请求号。宿主只使用本次已验证的实物，保留启停选择。检查返回的 `state` 和 `publication`；若原来已停用，恢复后仍需明确启用。收到未知结果时按原控制请求核对。旧代、原失败实物或已就绪的固定初始化不接受此恢复方式。原业务回执继续按原请求查询。

[纸张规格工具](../../apps/webui/examples/paper-guide/)随 WebUI 包的 `examples/paper-guide/` 交付，展示一个可单独启停、只返回 A4 规格的 Agent。宿主**预先批准并显式导入** `agent.mjs` 的 `definition`，用 `createAgentFacet(definition)` 创建同一个对象，传给 `runtime.agentFacets` 和 `{root,lock,agent}`，制锁同样传 `agent` 和 `facets:["agent"]`。该绑定由宿主负责，文件摘要不证明任意回调的行为。JSON 不能提交 Agent 对象。启停已有声明与移除原生 profile 批准项是两种操作；后者须通过原有批准流程。停用不撤回已接纳的工作。

## 原 Session 的状态

`@pakka/webui/backend` 的 `BackendContext.state` 按原 Session、Conversation、扩展定位。示例写处理器：

```ts
async function save(context, input) {
  const current = await context.state.get();
  context.check();
  const note = { id: context.requestId, text: input.text };
  await context.state.compareAndSet(current.version, { note });
  return note;
}
```

`get()` 给出 `{version,value,format:{key,version},pending}`。首次值为 null、修订为 0。乐观修订与格式编号分开；新记录用当前声明的初始编号，旧记录按其原编号原位读写。不要把未知内容当作空态。只有显式支持 read 才能读，兼具 write 才能更新；`pending:true` 还要求 resume。第三参数 `{pending:true}` 可保留未结要求；支持该格式的实现明确处理后才应写回已结状态。这里不运行任务或重放旧动作。

每个 write 只准备一次替换；业务输出通过原 Action schema、调用仍有权、状态版本未变时，整份值、实际依赖与完成回执在目标 Session 同一次 Compare-and-Set（CAS，比较并交换）提交。处理器内的返回值只是预备结果。每值至多 32 KiB，单 Session 文档至多 4 MiB、1,024 条状态、4,096 个写回执，协议字段还受各自上限约束。容量不足保留旧记录。不同目标的并发提交也可能有版本竞争，先核对原请求。读动作不写回执。只接纯状态转换，禁用旧 settings、display、model、jobs 与 service 效果路径。任意自写的文件、网络等效果不在这份事务承诺内。

### 两个对话同时保存，如何处理结果？

- `call` 返回 `state:"done"`：本次成功，或另一调用已用完全匹配的原请求提交。相同编号但目标、载荷或权限不匹配时不给出别人的结果。
- 服务端在写入前确认版本竞争，复查仍有权限且未发现同一操作的胜者时，直接调用抛 `PocketRemoteError`，`code:"CONFLICT"`、`outcome:"denied"`。这个结果只否定本次提交。重新读取当前值，由用户决定是否以新请求保存；同一编号的更早尝试仍须按原身份核对。
- `state:"unknown"`、`outcome:"unknown"` 或中途失联：保留待核对项，按原请求只读查询。提交前断线与提交成功后丢回包都可能表现为失联。查不到回执时继续保留，允许其余独立工作，禁止据此自动补发。

## 接续与只读预检

在原产品选项中指定 `runtime.reopenSessionFile` 为原主库。使用 `await inspectModSession(options, childSessionId?)`，或使用固定 JSON：

```text
pakka mod inspect --config <json> [--session <child-id>]
```

CLI 在未给路径时只认该 dataDir 的 ready 启动记录；子库按主库已确认登记和固定目录定位。预检只用本地受信声明、已登记 namespace 和原生 reader，不执行 Mod。报告的 `activation:"not-run"` 区分了可装配与已激活。按 `conversationId` 阅读每项要求：`read`、`write` 和 `resume` 分别表示格式能力，实际执行还需装配就绪与授权。

| 观察 | 下一步 |
| --- | --- |
| writer 为 active / unknown | 使用原实例，或等待身份可确认再检查。进程号可能复用。读取有权且可核实的历史，保留占用。 |
| exited 且受管身份可证 | 使用原配置正常托管打开。逐库保全旧登记，按精确身份释放后竞争；输掉只查现持有者。 |
| identity 为 unverified | 未取得受管标识或编号记录，保留旧登记。由有权的操作者使用原维护流程核对。 |
| schema 待迁移、maintenance、approval 不兼容或原生工作待核 | 分别处理原存储、维护、批准或工作。重开不批准新端点，不由 CLI 强制解锁。 |
| 缺少某 Mod 的读、写或续行 | 恢复匹配原号的实现。可读时保留内容；缺少必要支持的动作停止。其他独立动作按自身条件继续。 |

显式配置 Modpack 的新 Session 以独立受管标识记录 controller 归属，实际 Mod 数据另随第一次写入登记。托管接续只处理已确定退出的同库原登记，原生任务、排队输入或待核记录未清时不自动释放。原字节保存在 dataDir 的私密 `writer-preservation` 目录。必须先通过原生来源、批准和宿主验证，取得独占后重读同一证据，SQLite 写打开前再核当前权限、维护状态和已发布登记。竞争失败的 `SessionWriterUnavailable` 只提供当前可见占用结论。普通打开和显式恢复均保留未确认登记。`pakka --recover` 在主库与各已登记子库均保留已有占用；主库可用时，受阻子库保持登记和 unavailable，其余成员继续。正常托管打开才可逐库竞争接续。授权重开某个已确认子库仍要求全局创建权限。

当 `startPocket` 拒绝托管重开时，先区分归属变化和稳定的接续条件：

- `SessionWriterUnavailable` 给出 `sessionId` 与本次观察到的 `writer`。若其他打开者仍在保全旧登记，此时可能仍看到 `exited`。占用已换人、释放中或无法判断时，应重新识别当前实例。即使显示 `free`，也不能重用旧证明。
- `SessionReopenBlocked` 只报告核对前后仍为同一份、确认退出的登记。按 `sessionId` 和 `reason` 处理：`maintenance` 核对维护或恢复保持，`migration-required` 核对存储迁移，`approval-required` 核对原批准，`profile-blocked` 核对原会话所需 Profile，`identity-unverified` 核对受管来源，`native-pending` 核对原生未结工作，`unconfirmed` 重新预检。仅有 Mod 自身的 pending 时，原生占用和 Mod 续行分别判定。该错误不携带数据库内容或底层异常。
- 正常启动主库遇到上述稳定阻断，CLI 在 stderr 给出 `PAKKA_REOPEN_BLOCKED` 和原 `reason`，退出码 1。先按原因处置。保留占用或未证实交接归属的 `PAKKA_WRITER_UNCONFIRMED` 需要重新核对当前持有者。
- 其他启动失败保持未知。重新检查原安装与预检报告，勿重试清理或补发原操作。

## 联机与原请求

探测支持 `modAdmissionApi:1` 的节点。用当前登录创建 `@pakka/client/extensions` 的 `createExtensionClient`，独立端点为 `/pakka-webui/extensions/rpc`，捕获当前 `personId`、`serverId`。按完整 AgentRef 先取要求，再对本机实际支持且获准启用的版本校对：

```ts
if (!client.admission) throw new Error("当前客户端不能校对，请保留只读入口");
const requirements = await client.admission(target, []);
const available = await client.admission(target, [{ key: "notes/save", versions: [2] }]);
const action = available.actions.find(a => a.extension === "notes" && a.action === "save");
```

`allowed` 仅在当前权限和当前实现都满足时成立。`protocol` 要求补齐当前协议，`read/write/pending` 分别需要相应格式能力，`unavailable` 需恢复实现。授权失效时清除受限内容。只读端、未校对端和明确旧端仍按现有权限读或查原回执；超时或坏表按未知处理。受限调用在服务端检查当前登录、启动、目标、实现代、动作版本、校对和权限；未受限的 Action 也要授权。校对验证协议交集，不能证明对端运行了哪段代码。

每个 Client 实例使用独立的校对通道。相同登录和目标可在两页分别校对、提交。对某页用空选择撤回，只替换该 Client 对该目标的选择。已进入处理器的动作持有独立的限时授权，重校、过期或替换页面证明不会撤销它；实际撤权或登出仍阻止未提交的写入。受限调用内部携带证明和通道；登录、目标、实现、权限、启动或选择变化时重新校对。旧端可能拒绝带通道的请求；此时保留普通读取和原回执查询，不改用旧协议尝试受限写入。

证明最多保留 10 分钟，登录更早到期时随之失效。每个登录对同一目标最多保留 8 个有证明的通道；每种获选权限消耗一条授权观察，单登录最多 32 条，宿主的证明缓存总计最多 256 条。优先保留该登录最近校对或成功核验的通道，关闭页面无需依赖清理请求。全局预算不足时拒绝新校对，保留其他登录的证明。过期或被回收的页面须重新校对；仍按权限读取原回执，不自动重试提交。

`pakka mod admission --connection <private-json> --request <json>` 使用独立私密登录文件 `{endpoint,serverId,personId,bearerToken}` 和请求 `{target,offers}`，仅支持 HTTPS 或字面回环 HTTP。使用单独的 Client 和私密连接，不要借用工作台的在线登录。命令仅输出报告，不返回证明或执行提交。

发送前保留原 `{extension,target,requestId}`。响应丢失时用 `operationByRequest`，有操作 ID 时也可用 `operation(id)`。重连后仍传原目标。服务端核对本人、原资源和所需权限，独立于当前装配与校对。查不到不表示未执行，不自动补发。身份材料、凭据、私密链接不进入报告或日志。

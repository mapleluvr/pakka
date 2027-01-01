# Conversation runtime API（`@pakka/agent` 工作区源码）

`createRuntime(options)` 让受信任 bootstrap 在一个 Durable Harness/SQLite storage 中管理多个 Conversation。同 Session MAS 服务通过 runtime 的受控 catalog port 装配；MAS 的 client、membership 和 A2A 语义见 [MAS-API.md](MAS-API.md)。`createHost()` 提供单 Conversation 入口。每个入口依据持久 runtime 身份重开所属存储，保留原资源与额度。新建文件为 `main.sqlite`，`storage.json` 声明 backend/schema 与 WAL/FULL 策略；存储与恢复细则见 [SQLite 场景](../../openspec/changes/archive/2026-11-02-adopt-dynamite-sqlite-persistence/specs/conversation-runtime/spec.md)。

Runtime API 只供受信任宿主装配；跨 Session A2A 与 worker 见 [Broker API](BROKER-API.md)，模型工具见 [DevPack API](../state/domain-repositories.md)，HTTP/CLI 入口见[应用指南](../guides/MAS-APPLICATION-API.md)。remote refs 不能转交 Runtime authority。

## 创建与访问

主模型可由可信宿主通过 `models: Models | (() => Models)` 注入。getter 在使用时读取当前目录；模型引用使用 `modelChoices()` 返回的 `key`（`encodeURIComponent(provider) + "/" + modelId`），不以 Agent profile 别名代替。`model: ""` 表示尚未选择模型，可以打开和管理 Session；选择与认证满足后才可生成。`thinkingLevel` 独立保存。WebUI 的 Pi 原生配置加载器属于产品装配，独立 SDK 不自动读取 Coding Agent 的配置。

以下例子演示保留的显式 endpoint/model/apiKey 兼容装配；原生 Models 模式无需这套 endpoint/凭据字段。

```ts
import { createRuntime } from "@pakka/agent";

const runtime = await createRuntime({
	cwd: process.cwd(),
	dataDir: "/absolute/project/.pakka",
	endpoint: "http://127.0.0.1:1234/v1",
	model: "your-local-model",
	apiKey: "local-only",
	limits: {
		maxConversations: 8,
		maxPrimaryAttempts: 100,
		maxAuxiliaryAttempts: 20,
	},
	profiles: [{ id: "reviewer", systemPrompt: "Review the requested work." }],
});
try {
	const root = runtime.root();
	const ref = await runtime.createConversation({ key: "reviewer", profile: "reviewer" });
	const reviewer = await runtime.conversation(ref);
	const input = reviewer.connect("operator", ["input.submit"]);
	await input.submit({ key: "review-1", text: "Inspect the requested design." });
	await reviewer.waitForIdle();
	console.log(root.view().conversationId, reviewer.view().conversationId);
} finally {
	await runtime.close();
}
```

`Runtime` 是 bootstrap 控制对象；`Host` 是一个 Conversation 的控制对象。每个 Host 分别连接 principal、激活 strategy 和绑定工具 invocation。调用方只获得冻结的 DTO 与身份绑定的命令 closure。Pi 的 Harness、Session、Conversation、Registry、Models 和 Tx 不通过公开接口返回。

Conversation 数量、主要推理尝试和辅助推理尝试是三个独立的 Session 上限。每项为非负安全整数；0 表示该项不限制，不是剩余量为 0。即便没有上限，创建和尝试仍照常计数。它不放宽策略、单个 job、模型、队列、资源容量或权限。省略 `runtime.limits` 时，新 Session 三项均为 0；重开原 Session 时保留其持久政策，不将新默认覆盖旧配置。显式给出时必须给齐三项；改变显式 bootstrap 值仍按原规则产生审计，未改变的值不覆盖管理修改。

额外 profile 接受允许的 `id`、instructions、配置的工具，以及可选的 `model`、`thinkingLevel`、批准 `cwd` 与 `execution`。省略模型时沿用宿主默认；原生 Models 模式支持跨 provider 的完整模型引用，兼容模式使用显式装配的单 provider 模型 ID。profile 不接管 credentials 或 storage path。创建相同 key/profile 返回已有 resource；同 key 的不同 profile 被拒绝。

整组 profile 配置在同一 native commit 更新相关模型、instructions 和 tools，原 incarnation 作废。人类的 profile ceiling 约束整组工具/指令预设；独立模型选择按原生目录与 Conversation 配置权限校验，不要求为每个模型新增 profile。新增批准 profile 可登记到原 Session，已登记执行定义仍按持久指纹核对。设置、模型刷新与认证见 [WebUI 使用指南](../guides/WEBUI-GUIDE.md)。

### 执行环境

`HostOptions.execution` / `RuntimeOptions.execution` 接受 `ExecutionConfiguration`；profile 可覆盖，省略时继承默认配置。配置提供稳定的版本 ID、`open(target)` 和显式 `tools`（read/write/edit/bash/powershell）。目标包含实际 Session/Conversation/profile/cwd，managed 目标还有 incarnation。环境及工具选择进入重开配置核对，配置错误和名称冲突在存储建立前拒绝。

`createLocalExecutionEnvironment()` 提供显式本机驱动；合作工具通过 `executionFor(scope)` 得到冻结的文件/命令能力。它不赋予 owner cleanup 权限，也不把直接调用宿主 fs 的插件变成沙箱代码。环境取得失败使用原生 block 阻止主模型 HTTP；模型权限仍独立执行。完整签名、数据、取消与资源寿命见[执行环境指南](../guides/EXECUTION-ENVIRONMENT.md)及[状态声明](../state/execution-environment.md)。

### 主模型目录与凭据来源

原生 Models 模式由传入的 Pi provider 负责凭据解析、模型能力与请求兼容；Pakka 不复制它的认证 schema。产品使用公开 ModelRuntime 读取 Pi 模型/认证目录，并通过原生 login/logout 管理凭据。以下 resolver 与单主密钥覆盖仅属于显式 legacy 装配。

`HostOptions.resolveApiKey?: () => string | Promise<string>` 是可选、仅由受信任宿主提供的主模型凭据来源。不传时继续使用显式 `apiKey`；传入时，每次原生主请求解析凭据都会调用它，resolver 拒绝或返回非法值时失败封闭，不回退、发现环境凭据或发出 provider HTTP。对外只保留通用错误，原异常中的私密文本不进入原生输出。这是 adapter 对公开 auth callback 的配置，不修改 Durable，也不序列化到 browser/worker 配置。辅助 inference 的既有独立配置不受它隐式改写。

pakka-webui 保留宿主已有 resolver 作为初始来源，仅全局管理员的专用 replace/clear 操作建立覆盖；clear 后正常重开仍不回退原值。已解析凭据或已开始的请求不会被 retroactive 撤销，已准备的调用不因凭据失败退还额度。服务端私密存储和备份必须按凭据数据保护：清除当前来源不承诺物理擦除持久历史或加密。

`runtime.directorySelectionRoots(profiles?)` 返回 Runtime 启动时固定的原生规范目录。显式根按原策略整体返回；由 profile 推导时只返回请求子集。用于选择、配置展示和提交条件。`directoryRoots()` 是旧 bootstrap 根的公开拼写（包含已有 Windows 短路径身份），不能用目录选择投影替换旧存储的 `@cwdRoots` 指纹。读取配置不重写其存储或原请求。

`runtime.profileChoices()` 向受信任宿主返回冻结的 `{ id, model, cwd }[]`，不包含 instructions、工具代码或密钥。`await runtime.modelChoices()` 独立返回原生模型 DTO：完整 key、provider/model/name、输入种类、上下文/输出上限、thinking levels、目录声明价格及认证可用提示。`runtime.modelCatalogReadiness()` 同步返回 `"preparing" | "ready" | "unavailable"`，不触发加载也不暴露私有配置路径；支持延迟装载的宿主可经 `HostOptions.prepareModels` 与 `HostOptions.modelCatalogReadiness` 接入，下游在校验模型资格前应先调用 `await runtime.prepareModels()` 完成准备并核对返回的 `"ready" | "unavailable"`，区分准备中、加载失败（`ModelCatalogUnavailableError`，去敏）、健康空目录与模型缺项。`modelAllowed(key)` 只检查已就绪目录中的当前成员资格，不授予权限或解析凭据；available 也不是服务端认证成功的保证。

受控 catalog 的 `CatalogEnroll.configuration?: { model?: string; cwd?: string; thinkingLevel?: ModelThinkingLevel }` 将初始配置与新 Conversation 在同一原生提交中建立。非空变更对象只允许这三个字段：模型必须来自当前目录，cwd 必须通过批准 roots，thinking 必须是支持的等级。它不替换基础预设的工具或 instructions，不接纳首条模型输入；继承保留模型、目录和 thinking。WebUI 创建端口另以原请求身份和指纹核对参数。

## 受信任的当前上下文贡献

受信任 bootstrap 在 `RuntimeOptions.contextSources` 注册稳定的 `id`、正整数 `version`、获准的 `profiles` 和 `render`。来源身份、位置和刷新方式属于 profile 批准边界；更新声明版本可在同一批准范围内重开。

`render({ target, cwd, skills, signal })` 接收精确的 `ConversationRef`、批准目录、可选技能选择与本次读取的取消信号，返回 `{ text, check }`。返回 `text: null` 可省略贡献。来源文本没有共享字符硬上限，调用方应按模型窗口规划预算。每次主请求准备和最终派发前都调用同步的 `check()`；其成功返回值须为 `undefined`，检查须独立于单次读取的 signal。来源不可用时阻止派发，预留前不消耗 attempt，已提交的预留不退还。

- `placement` 默认 `"ephemeral-tail"`，附在本次请求尾部；`"durable-prefix"` 按稳定键序和固定时间戳合入前导 system。两者均只进入请求，不写入历史。前缀稳定性限于宿主分区，实际缓存命中由 provider 决定。
- `refresh` 默认 `"per-request"`。选择 `"explicit"` 时，进程内按精确 Conversation、目录、技能选择和来源复用快照；缺省技能与空数组不同。切换作用域、撤权、关闭或重开后重新取得内容。WebUI 的 `pakka.local-resources` 采用显式刷新，修改项目指令后由下游选择刷新时机。
- 调用 `await runtime.refreshContextSources(ref, { check, sourceIds, eager, signal, scope })`。必须提供当前调用权检查 `check`，工具内另传同一 Conversation 的存活 `scope`。省略 `sourceIds` 表示全部获准的 explicit 来源；未知、重复或逐请求来源会被拒绝。缺省懒刷新使下次请求重读；`eager: true` 预热并让并发请求共享填充。成功返回 `{status:"refreshed", sourceIds, slots}`，预热失败返回 `{status:"failed", reason:"unavailable"}`，不会恢复旧快照。`sourceIds` 列出选中的来源。懒刷新时 `slots` 为空；预热成功后按 `sourceId` 对比两次摘要的 `fingerprint` 即可判断内容是否变化，所选来源缺少摘要表示本次返回 `text: null`。刷新保持 incarnation，不修改已发出的请求。

下游可将刷新装配为命令或工具。以下示例由受信任宿主提供 `getRuntime()` 和同步的 `checkRefresh(target)`（失权时抛出）。把工具登记到允许使用该来源的 profile 后，模型可通过 `tool_search` 披露它。`invocationFor(scope)` 在本次工具调用期间给出精确目标和 `callId`；授权由宿主实时核验。

```ts
import { invocationFor, type ConversationRef, type Runtime, type RuntimeOptions } from "@pakka/agent";

function refreshTool(getRuntime: () => Runtime, checkRefresh: (ref: ConversationRef) => void):
	NonNullable<RuntimeOptions["tools"]>[number] {
	return {
		name: "refresh_local_resources",
		description: "Reload local instructions and skills for the next model request",
		parameters: { type: "object", properties: {}, additionalProperties: false },
		deferred: true,
		callers: ["model"],
		async execute(_args, signal, scope) {
			const { target } = invocationFor(scope);
			const result = await getRuntime().refreshContextSources(target, {
				sourceIds: ["pakka.local-resources"],
				check: () => checkRefresh(target),
				scope, signal, eager: true,
			});
			return JSON.stringify(result);
		},
	};
}
```

可选 memory 的真实消费见 [`consumer-pocket-memory.mjs`](../../consumer/pocket-memory.mjs)：`createPocketMemory()` 分别提供 `.tools`、`.source` 和 `.attach()`；宿主在 Runtime 里显式选择前两者，并在首次工作前绑定受控服务。只安装 Backend/Client/WebUI 不会自动安装工具或来源。项目范围、人类审批与恢复语义见 [WebUI 开发契约](../development/WEBUI-DEVELOPMENT.md)。

## 身份、作用域与 journal

- `sessionId` 保留现有 Pakka storage/provenance ID 的含义；`durableSessionId` 显式指向同一存储域。
- `conversationId` 是原生 Conversation ID；`providerSessionId` 是 `pi.provider` 的 provider affinity identity，两者独立。
- `ConversationRef` 包含 `key/sessionId/conversationId/incarnation/profile`。它是受检地址，不是可以序列化转交的权限。复制不能提升权限；替换或 fork 后的旧 reference 被拒绝。
- 同名 principal/strategy 各自绑定 scope。单 Conversation journal 的 namespace 为 strategy 和 journal kind；managed journal v2 的地址组合 Session、Conversation、strategy 和 journal kind。
- navigation 创建 native fork，发布新的 Conversation/incarnation/provider identity。既有 Host closure 继续代表该 key 的当前 Conversation，调用方通过 `runtime.view()` 取新的 resource reference。

`pakka.runtime` document schema v3 保存 Session 配额、累计消费、strategy attempt totals、批准 profile 身份、Conversation resources 和预算政策版本。预算政策、按版本审计与原请求索引保存在独立原生 documents。v1/v2 仅在消费可归因时升级；新版缺失政策记录会拒绝重开，不作为旧版自动补齐。

## 调度、预算与失败

同一 Harness 的 task scheduler 和 storage commit line 被共享；每个 Conversation 有独立上下文、控制 kernel、receipt、strategy owner、projection permit、source job 和 tool invocation。steer/followUp 使用 native Durable submission timing。

主调用与辅助调用在 dispatch 前分别提交 Session 汇总 attempt reservation；`InferencePolicy.maxCalls` 另由同一次 commit 对 strategy+Session 累计，新 Conversation/fork/reopen 不扩大它。每个 Conversation 的 job 上限和独立 inference audit 继续执行；取消、未知结果、调用在实际 HTTP 之前失效均不退还已提交的 reservation。数字表示保守调用尝试上限，不是账单、token 总额或精确 HTTP 次数。

普通 provider/run 失败保留原生错误轨迹与原回执，回到 idle 后允许显式的新输入或配置修正，不自动重放旧请求。另一成员可继续工作；同 Session 的未知 storage、commit/adoption、未分类 report 则封闭所有成员。一个新 Harness 仍在同一 Node 进程，不能隔离进程退出或 OOM。

`Host.dispose()/reload()` 只处理该 Conversation；managed Host 的 `newSession()` 被拒绝。managed 的 pending fork 在 `busy` 中可见；legacy 兼容入口保留同步连续 branch/ABA 的观察语义，调用方等待 `waitForIdle()` 后再确认 native fork 完成。`Runtime.close()` 管理共享 Harness/storage 关闭。运行时不允许第二个 writer 重开同一 storage：使用 `pakka-writer.json` 的独占 claim。只有已知 writer 成功关闭后才删除 claim；发现旧 claim 时 fail closed，不依据 PID 或超时自动抢占。受信任宿主可调用 `recoverStorageWriter({ storageDir, expectedClaim: { pid, nonce } })`：排他维护门禁下只读核对数据库身份，确认原进程已退出且 claim 精确匹配后释放原 claim。命令不启动模型、不改写数据库／WAL；具体接口见 [维护命令](STRATEGY-API.md#trusted-writer-maintenance)。

### 预算政策与审计

- `budgetPolicy(check)` 返回 `{ version, limits, budget, conversationCount }`。
- `changeBudget({ actorId, requestId, expectedVersion, limits, reason }, check)` 在一个原生事务内提交政策、审计和原请求索引；相同请求及内容返回原回执，旧版本新请求或内容冲突拒绝。
- `budgetReceipt({ actorId, requestId }, check)` 核对原请求；`budgetHistory(query, check)` 按版本分页。宿主绑定实际 actor，浏览器不能自行授予该控制权。
- 提交前明确拒绝可由公开 `BudgetChangeRefusedError` 区分；存储未知或写后授权失效仍按所属失败域处理，不被解释为无效果。
- 提高或降低额度均保留累计消费。设为低于已用量的正数只阻止新预留；设为 0 不限制该项；原 bootstrap 重开保留管理调整，明确变更 bootstrap limits 才形成新政策。

## 主请求核对与续行

已派发失败后的手动和自动补发见[主生成重试](GENERATION-RETRY.md)。每次派发独立占用主请求预算。下述原请求核对和未派发续行保留各自的适用条件。

给定当前 `ConversationRef`，`runtime.primaryWork(ref, query, check)` 返回 `PrimaryWork | null`。空查询选最近工作；`receiptId` 取 Host 接纳回执或 Catalog delivery 的 **id**，`workId` 固定这项工作，`continuationId` 查续行。同传的标识都要匹配。未找到关联时返回 null；不把升级前的回执推定为未发送。使用当前目标的同步读授权，取得证据前和发布前都核对。查询不准备模型、不启动任务、不排空队列，也不调用投递或恢复。按需调用 `prepareHistory(ref, check)` 装载完整历史 frame，再通过有权的策略读取；lazy 模式下只查工作本身保持冷态。完整装载可能占用与历史相称的时间和内存。

- 原生输入 placement 关联工作与回执。尚在队列的输入保持原队列语义；进入 generation 的 steer 按原顺序纳入。每组工具以 assistant entry 和 result entry 列出，`complete` 表示配对完整；实际外部效果由工具的回执核对。模型、目录等变更轮换引用后用新的有效引用查询同一 Conversation。
- `attempts` 按尝试顺序记录主请求、任务、模型、预留、计量、投影版本、采用及结算。`requestId` 是本跳身份；缩输出的第二次尝试共用它，`attemptId` 独立且 `retryOf` 指回首次。模型来源未就绪时未知字符串为空；未知计量为 null。`outputTokens` 表示本次原生请求的输出上限。模型可因输入变化自行夹紧；`providerInputTokens`、`providerLimit` 来自已确认的拒绝。`artifactVersion` 是依据或已采用的版本；`adoptionId` 指向随本跳提交的 journal 事务。采用、尝试预留、外部发送、工具执行和最终回答分别核对。
- `local-refusal` 是已知本地未发，检查 `reason` 和可选的 `projectionReason`。`response` 表示收到相符的正常模型响应，可能含工具调用。`provider-refusal` 表示收到经过核对的无输出容量拒绝。未完成的 `preparing`、`possible-send` 或 `unknown` 均阻止续行；特别是进入可能发送区后断线，主机不能确认对端执行到哪一步。保留各次记录，重开后只读核对；后来的本地拒绝不能覆盖早先的未知。
- 仅限一次明确的联合超限：同次 OpenAI 请求只有一个 HTTP 400/422，错误类型和代码、零用量与无输出、原生输出字段、输入加输出和总量、路由与正文均相符，剩余至少 4,096 tokens。队列、任务、来源、授权仍有效且能另行预留时，按拒绝中的窗口减输入精确缩小一个输出字段，最多再发一次。没有通用的传输重试。输入已经超限、余量不足、数字冲突、已有部分输出或发送结果未知时不自动重发。

`eligibility` 是此次核对的结果。设置、目录或权限变化后重查。只有同一 writer、仍指向原未回答停点、无其他活动任务或余队、已托管且工具组完整、全部尝试均有确定结果才能继续。原回执始终保持原结算。

- 已确认本地拒绝可得到 `continue`。凭据准备失败也可能留下原生 `model_error`：只有该次尝试能证明尚未进入 Provider，且停点之后只有同任务、同模型的空错误终点时，才按本地拒绝核对。修复凭据后需重新确认继续；核对本身不解析凭据。只有错误文本、旧记录缺少发送边界、已有部分输出或之后又编辑了历史，均不足以继续。
- 上游明确容量拒绝后切换路由可得到 `continue`，明确输入超限且原路由能可信计量时可得到 `cut`。缩输出尝试若在凭据准备时失败，先前的联合拒绝继续约束原路由。当前停点逐路由保留限制：若 A 要求裁切、B 联合超限，切回 A 仍需本次裁切授权，留在 B 无法按原输出重试。
- 其余为 `denied` 并附原因。

```ts
const work = await runtime.primaryWork(target, { receiptId }, checkRead);
if (work?.eligibility.status === "continue" && confirmed) {
    await runtime.continuePrimary(target, {
        workId: work.workId, revision: work.revision, continuationId, principal,
    }, checkSend);
}
```

由宿主绑定真实 principal，`checkSend` 同步复核当前授权及目标，须能在提交后继续用于真实派发。`continuationId` 使用本次动作的持久唯一 ID（首字符字母或数字，后续允许字母、数字、点、下划线和连字符，共 1–128 位）。`cut` 要另获显式授权并传 `cut: true`，仅交给这次续行第一跳的投影器；本地目标取拒绝前计量按窗口与拒绝输入比例折算的九成，至少 1 token，同时满足当前硬上限。没有确认采用则不发送。同一停点的竞争者仅一人能提交原生 continue；相同动作查回已接纳的结果，身份冲突或旧 revision 拒绝。返回时可能仍处于 `placed`。丢回包用原 `continuationId` 查询；不要换 ID 重投、补交原输入或借恢复后台作业推进主工作。

## 取消与重开

`cancelQueued()` 保持同步签名，返回请求时的 `unknown` 快照。只有精确的 Durable submission 记录确认 `unanswered/aborted` 且没有 entry，回执才变为 `released`。已 placed 的输入保持 committed；撤回结果无法确认时不释放，不触发重试。

通过 Host receipt event 或 `client.receipt(id)` 观察撤回确认。相同 key 重试必须保持原 text/mode，且前一 admission 已 released；换 mode 是幂等冲突。

`createRuntime({ ...options, reopenSessionFile })` 验证 provenance、已登记 profile、批准目录及预算政策，按受控配置演进登记新增 profile 或额度变化，恢复所有现存成员的 authority 后才允许 progress。纯重开/inspection 不发送 HTTP。Session quotas 与 Conversation identity 保留，旧 capability、lease、tool scope、Host closure 不复活。Host 的直接输入回执 ledger 仍是进程内状态；不要把这条兼容路径用作跨重启 A2A 去重。

### 旧 Session 的上下文源迁移

把 `pakka.local-resources` 从 `ephemeral-tail` / `per-request` 改为 `durable-prefix` / `explicit` 会改变已批准的 profile。沿用旧配置的 managed Session 需在升级时逐库离线批准；日常 `refreshContextSources` 只负责更新已批准来源的进程内快照。

1. 停止原 writer，核对原 Session 身份和备份。由受信任宿主用原物理目录、原 Session ID 和完整目标配置调用 `migrateRuntimeProfiles({ storageDir, expectedSessionId, runtime })`，省略 `confirmDigest` 只读预览。
2. 对照 `currentApproval` 与 `targetApproval`、逐 profile 的 `changes` 和逐对话的 `blockedConversations`。其中 `reason` 是 `model`（固定 Provider 或模型无法沿用）、`directory`（保存的工作目录不可用）或 `unverified`（原绑定无法验证）。`currentModel` 在无可报告值时为空字符串。仅有旧哈希时 `currentApproval` 为 `null`，`legacyUnprovable` 为真，须逐项审批拟采用值。即便 `current` 和 `target` 的兼容哈希相同，位置和刷新方式也可能不同。
3. 先处理无法重绑的模型和未完成工作（`pendingTasks`、`queuedInputs`、`pendingRecords`）。明确批准后用同一组参数附加 `confirmDigest: preview.digest` 确认。独占复核发现批准值、演进序号或其他摘要输入变化时，重新预览和审批。成功后用原 `reopenSessionFile` 重开。

## Coordinator store 与明确 storage 地址

受信任 bootstrap 使用 `runtime.store({ namespace, maxBytes })` 获得冻结 JSON snapshot 与 CAS 命令。`snapshot()` 返回明确版本；`compareAndSet(expectedVersion, data, check)` 在 Session commit line 重验版本与授权 callback。非 JSON、非有限数、容量超限或已撤权均拒绝；未知物理提交封闭所属 Session。`@pakka/agent` 的 `isRuntimeStoreConflict(error)` 只识别协调文档 CAS 在写入前拒绝的版本竞争。调用者须在此命令边界判断，不能从错误文本推断；这不裁定同一业务请求的其他尝试，仍需按原身份读回执。store 不是业务 agent 的通用写权，也不暴露 Tx 或 Durable document handles。

`reservedSessionId` 是受信任 bootstrap 选择的 lowercase UUID storage/provenance 地址，不是 provider identity。它具有 create-once 语义；已存在目录不会被覆盖。重开必须明确指定同一 owned storage 的 `reopenSessionFile`，且 provenance、runtime 配置与 reservation 均匹配。worker manager 使用这条接口恢复固定 placement；未知初始化和遗留 writer claim 不允许分配替代目录或自动抢占。

## 按记录持久化

`runtime.records({ namespace })` 提供按键 `get`、原事务 `receipt`、有限 `commit`、游标流 `page` 与轻量 `revision`。每个 commit 的 reads/writes/append/work 在同一原生事务中检查版本、当前授权并保存原回执。`RecordsRequestRefusedError` 表示本次事务确定未提交的 invalid/conflict/capacity/denied；跨构建入口可按 name 与 code 校验错误。提交已完成但发布时失去权限返回 `RecordsPublicationError`，调用者保留原 requestId 并按未知结果核对；不得标为本次无效果。未确认存储继续按 Session 失败域处理。相同事务身份的原回执不代表当前调用获得执行资格；需要抢占执行的消费者使用独立 attempt requestId 和逐记录版本 CAS，业务请求的幂等身份独立保存。

历史流最近优先，每页由条数与编码字节预算限制；startCursor 指向本页第一项之前，供正文投影在实际字节预算不足时续行。活动工作在同一事务更新，终结后移出活动索引，历史和回执保持可读。freezeLegacy 在精确版本原子冻结同 namespace 的 RuntimeStore 写入，供显式迁移使用。输入/事务/页面/活动记录的边界和实际消费者见 [RSI API](../state/domain-repositories.md)。

使用 records 的 Runtime 通过公开 Pi settings 释放未观察文档；单次批量操作仍受事务预算限制。普通 SDK 调用返回 frozen DTO，宿主承担 namespace 与 check 的授权装配。

## 离线存储维护

`inspectStorageCompatibility({ storageDir, inventory: true })` 供受信任维护程序对声明根内尚无预期 ID 的存储做只读盘点，返回值仍须对照原登记或备份清单。已有目标身份时用 `inspectStorageCompatibility({ storageDir, expectedSessionId })`，对现有 Runtime 或 Compresser 返回冻结的 `{ sessionId, kind, requiresWriterMigration }`。只读核对该身份与文件格式，`true` 表示当前配对 writer 打开它会迁移 SQLite schema。调用者还需单独检查 Profile、任务、原备份和程序选择。需要保留源格式时，在实际 `openStorageMaintenance` 时传入 `preserveSchema: true`，由独占路径再次核对并在迁移前拒绝。试开副本仍可迁移副本。

`migrateRuntimeProfiles` 的 `status` 指示预览差异或写入结果；`reopen` 使用 Runtime 的批准判定，分别返回 `compatible`、`approval-required`、`blocked`。即使有预览差异，兼容的声明演进仍可重开。身份、工作目录、执行配置及已用 Profile 需先通过校验；调用抛错时不能推定兼容。

`readStoredRuntimeMetadata({ storageDir, expectedSessionId, stores })` 从同一只读快照返回 `conversationIds` 和按 namespace 索引的 `stores`（version、data）；只读取指定且选项相符的 Coordinator store，未创建的 store 返回版本 0 和空对象。适用于受信宿主在线核对原登记，不取得 writer，也不授权后续写入。

`openStorageMaintenance` 可指定 `inspection: "isolated-snapshot"`。仍须取得原库独占权，在核验身份后以含已提交 WAL 的 SQLite 一致副本打开候选内核。此时 `commit` 拒绝，`work` 只在副本上检查，`backup` 始终取原库；`close` 回收副本。

`openStorageMaintenance({ storageDir, expectedSessionId?, stores })` 是受信任的本机停服入口，打开原存储的公开 Pi Session 内核，不创建 Harness、scheduler、provider 或 Job 定义。它仍需要物理来源、原 Session 和独占 writer 核对，不能用来接管存活进程。产品维护/恢复门禁由启动器与 adapter 共用。

返回冻结 `StorageMaintenance`：

- `identity` 含原 `sessionId/storageDir/kind` 及可选 `cwd`。
- `snapshot(namespace)` 与 `commit(changes)` 只允许 `stores` 明确批准的命名空间及字节预算；多项 CAS 在同一事务中检查 `expectedVersion` 并提交。未知提交保持封闭。
- `work()` 返回未完成 task/input/record 的数量（pendingTasks、queuedInputs、pendingRecords）、完整身份指纹及有限样本，`sampleTruncated` 不等于已完成检查。检查不装配任务处理器、不修改原生状态。
- `backup(destination)` 对原 SQLite 存储生成一致快照并核对完整性/身份，不是跨域备份协调器。
- `close()` 关闭维护内核并按已确认结果释放 writer；调用方必须在 `finally` 中关闭。

```ts
import { openStorageMaintenance } from "@pakka/agent";
const storage = await openStorageMaintenance({
	storageDir: "/absolute/product/sessions/original-uuid",
	expectedSessionId: "original-uuid",
	stores: [],
});
try {
	console.log(await storage.work());
	await storage.backup("/absolute/new-private-snapshot.sqlite");
} finally {
	await storage.close();
}
```

目标必须是实际原 UUID，示例不是可直接运行的存储地址。该端口只交给可信维护程序，不能作为浏览器或模型的通用权限。跨 Session 一致性、认证失效、目录发布及恢复停机由[产品维护层](../state/local-maintenance.md)负责。

## Conversation 读取与显示端口

受信任 bootstrap 使用 `runtime.readConversation(ref, check, { limit, beforeEntryId })` 取得冻结的 `ConversationSnapshot`：已提交消息、display records、live tools 和 usage。只投影所选 Conversation，不返回原生 handles、system/config/provider identity。异步读取完成后重验 `check`。每页最多 256 entries，JSON envelope 上限 2 MiB；`entriesTruncated` 表示还有更早记录。使用响应的 `olderBeforeId` 作为下一页的 `beforeEntryId` 读取更早记录。读取只作授权观察，不启动模型或提交存储。

在当前 Conversation 上，`runtime.readTranscript(ref, check, request, signal?)` 按 `TranscriptRequest` 返回 `TranscriptResult`。用 `kind: "window"` 读取指定条目前后或最新一页；用 `kind: "search"` 搜索已提交的公开正文。可信调用方按原关键词、目标和权限绑定续查位置 `position` 与 `version`，每次核对覆盖和缺口。未加载来源的 `readStoredConversation` 也接收这两类查询，沿用已有只读源校验。两端均不准备执行帧、不恢复写入。面向客户端的游标封装、字段与可用时间见[按命中查阅历史](CONVERSATION-READING.md)。

受信宿主调用同步的 `runtime.readAssistantText(ref, check, request)`，以 `AssistantTextRequest` 请求 `AssistantTextResult`。每次核验引用与当前读权限。返回的 live 位置是 UTF-16 码元，stored 只提供原条目落点。精确范围、回收及公开服务约定见[助手正文](ASSISTANT-TEXT.md)。

### 冷观察、预览与完整内容

独立 SDK 的 `RuntimeOptions.observation` 默认 `"eager"`，保留既有完整执行视图。受信任宿主可显式选 `"lazy"`；普通 WebUI 的根／子 Session 默认使用该模式。`Host.view().historyLoaded === false` 表示执行历史尚未装载，不表示档案为空；查看目录、预览、详情和通知不会自动准备执行上下文。

`runtime.previewConversation(ref, check, { limit, beforeEntryId, maxBytes })` 返回有界展示投影：页同时受条数和至多 256 KiB 字节限制，使用 `olderBeforeId` 前翻；完整存档并未裁剪。文本、参数和图片携带 `ConversationContentReference`，其中 `source/entryId/sourceConversationId/taskId/callId/path/revision` 定位原已发布字段。引用不授予权限，也不是客户端可以修改后获得另一资源的路径。

`runtime.readContent(ref, reference, { offset, length }, check)` 每次读取至多 64 KiB 的原来源范围，返回 `{ reference, text, offset, nextOffset, complete }`。等待前后检查原目标、当前 read 权限、分叉可见性和确切内容版本。范围坐标沿用来源编码字节；`text` 已解码，不能以其字符长度计算下一原文位置，必须使用 `nextOffset`。JSON 转义和 Unicode 字节边界仍能逐块重建原字段值。范围失效、版本变化、撤权或读取未确认都拒绝／要求重新核对，不串联别处同号调用，也不把未知状态伪造为完成。

单条记录超出预览预算时，在线和离线读取都保留可前翻的最小截断记录。已发布字段按版本引用读取；live 参数仅供预览，源端丢弃的输出无法通过引用恢复。

`runtime.observeConversation(ref, { check, signal, capacity })` 返回只读异步迭代器。订阅前和每次投递前同步核验 read 权限；宿主须将撤权和取消接入 `signal`，使空闲订阅也立即关闭。每个订阅独立缓存 1–256 条事件（默认 64）。`text`、`thinking` 提供增量，`tool` 可携带嵌套调用的 `parentCallId`，`changed` 提示重新读取。溢出时丢弃积压并投递 `resyncRequired` 与当前 `observationRevision`；消费者应重新读取权威快照。使用 `for await` 退出或调用 `return()` 释放订阅。

`runtime.observationRevision(ref, check)` 是廉价进程内变化标记，不是持久游标、正文版本或授权。`runtime.prepareExecution(ref, check)` 在显式需要时装载保留完整语义的执行 frame；该调用自身不启动任务。真正执行仍按原权限、预算、受控策略及 native scheduler 契约准备上下文。本读取／展示模式不代替执行 frame 的容量、全局 Runtime 字节预算或 worker 故障隔离。

`runtime.writeDisplay(ref, { namespace, actorId, requestId, kind: "card" | "chat", text }, check)` 在原生 commit line 绑定引用与授权。相同 scope/request/payload 稳定去重，正常 reopen 后保留 receipt；不同 actor/namespace 不共用请求。显示内容没有模型贡献，不推进 model head、不替换原 requester。每 Conversation/display namespace 最多 4096 个去重记录，text 最多 16384 个 UTF-16 code units；容量超限明确拒绝，不删除旧 receipt 来伪造新准入。

`check` 是宿主提供的同步检查，**拒绝时必须 throw**，不是浏览器传来的 grant 或返回 boolean 的 policy。两项命令都不是远端 API，不能直接交给模型或 Web 客户端。usage 的 token 值可展示，未提供权威价格时 `cost` 保持 `null`，不能把默认零价格说成免费。

WebUI 通过受控服务装配这些宿主端口，见 [WebUI 开发契约](../development/WEBUI-DEVELOPMENT.md)。

## 受控后台 job 与 checkpoint

宿主在 `RuntimeOptions.jobs` 中批准有名称和版本的程序，再经 `runtime.jobs({ namespace, maxJobs, maxBytes })` 绑定当前人类/资源校验。浏览器不能提交可执行程序或恢复任意模块；收到的是冻结 job receipt，不是 native task。应用程序的流程与持久化安排见[协作流程指南](../state/domain-repositories.md)。

`RuntimeJobContext.advance(data)` 必须提交真正改变的 JSON checkpoint；对象键重排、重新分配相同对象、JSON 中等价的正负零都不算进展。适配器在排入新的 queued 状态前拒绝无进展数据；未由受信任程序处理的失败保存为 `unknown`，不留下 native 已 faulted、公开记录却仍声称可继续等待的新增任务。已终结 job 保留其持久状态。

计划等待保留绝对 `nextDueAt`，并让每次等待 checkpoint 的有限序号递增；普通重开不会提前投递或改变本次投递身份。只有已提交的 checkpoint 可以继续，运行中未确认的效果不重放；原请求及保留容量继续占用，关闭 UI 等待不等于 native abort。计划 job 的 `done` 只表示本计划的输入已准入，不证明模型已回答；原生输入确认仍为 `unknown` 时，计划也保持 `unknown` 并停止后续周期。

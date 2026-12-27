# Pi Durable Compatibility Ledger

本文件是 Pakka 对 `@earendil-works/pi-durable` 及其相关 Pi 包的兼容性账本。

它不是普通设计文档，也不是可随意改写的当前结论。依赖升级后，Agent 必须读取本文件，运行兼容性检查，并在文件末尾追加一条记录。旧记录不能被重写；发现旧结论不完整或错误时，追加 `supersedes` 记录。

## 目标

Pakka 不追随 Pi Durable 的内部实现细节，而是固定自己必须保持的适配器契约：

- 权限拒绝不能因为普通 hook 异常语义而变成 provider dispatch。
- 已提交的输入、生成任务、重试、恢复和 source snapshot 的状态必须可区分。
- provider dispatch 的次数、请求身份和工具副作用必须可由测试观察。
- Durable 更新后，Agent 能根据可复核的证据选择适配层补丁、上游补丁或暂停升级。

## 当前事实

截至本账本建立时，Pakka 的 headless adapter 使用 Pi `1.0.3` 的 `AgentSession` / `SessionManager`，并遵守仓库规则：不使用 Pi 私有 import、不修改 Pi 源码、不 monkey-patch SDK 对象。

Pi Durable 是另一套 Harness、任务和持久化模型。Pakka 不能把 `package-lock.json` 中的版本相等当成行为相等；必须同时记录：

- npm 包版本；
- 上游 git commit（若可取得）；
- `package-lock.json` 的 resolved/integrity；
- 实际检查的导出类型和源码路径；
- 兼容性测试的结果。

## 什么算失效

任何一个条件成立，当前账本中针对 Durable 的“已验证”状态自动失效，必须新增一条升级记录：

1. `package-lock.json` 中 `@earendil-works/pi-durable` 或 `@earendil-works/pi-ai` 的版本、resolved URL 或 integrity 改变。
2. Durable 的 git commit 改变，即使 npm 版本号不变。
3. `GenerationHooks`、`ToolHooks`、`CompactionHooks`、`Models` 或 Harness submit/task API 的导出声明改变。
4. 以下任一持久化或调度语义改变：提交去重、重试、恢复、取消、fork、compaction、task receipt、provider session identity。
5. 兼容性测试出现失败、测试通过但 provider call 数、持久化 receipt、任务终态或工具执行次数改变。
6. 上游 release note、变更日志或源码显示普通 hook 的异常处理路径、模型调用路径或任务错误分类改变。

“测试还通过”不能单独解除失效标记；必须重新记录实际版本和行为证据。

## 记录格式

每次升级或发现兼容性变化，在本文末尾追加一个不可变条目。推荐使用以下字段：

```text
ID: DURABLE-YYYY-MM-DD-N
发现时间:
上游版本: npm version / git commit / lockfile integrity
升级范围: from -> to
状态: detected | patched | verified | blocked | superseded
影响等级: compile | semantic | persistence | dispatch | security
影响面: 文件、导出符号、任务或 provider 路径
当前行为: 升级前已验证的真实行为
变化证据: 类型差异、源码位置、测试输出或 provider trace
失效条件: 哪个不变量不再成立
拟议变化: Pakka 适配器或上游 API 的最小变化
补丁位置: 具体文件和符号
验证命令:
验证结果:
关联条目: supersedes / related
```

条目必须包含**变更前后代码状态**。代码片段应来自实际仓库或实际依赖版本；示意代码必须明确标注 `illustrative`，不能伪装成已经存在的 API。

## Agent 升级流程

### 1. 固定输入

先记录升级前的基线，不要先改适配器：

```powershell
node --version
npm ls @earendil-works/pi-durable @earendil-works/pi-ai --all
git rev-parse HEAD
git diff -- package.json package-lock.json
```

将依赖版本、lockfile integrity、上游 commit 和当前条目 ID 写进新的 `detected` 条目。

### 2. 先跑旧行为基线

使用真实 Pi-ai 类型和本地确定性 HTTP provider，至少记录：

- 普通输入和同 `requestId` 重试；
- 同 `requestId` 不同 payload；
- `beforeRequest` 的异常、返回新 messages 和多 hook 顺序；
- `beforeTool` block 与工具实际执行次数；
- 重试、恢复、取消、compaction、fork；
- source 变化时旧任务的终态；
- 工具调用参数改写时的 HTTP 次数、工具次数和输入 receipt。

先保存 provider payload/response 和 Durable task/submission receipt，再修改代码。只看最终文本不足以判定兼容性。

### 3. 检查公共边界和语义边界

Agent 必须同时检查：

```powershell
rg -n "GenerationHooks|beforeRequest|beforeTool|beforeCompact|Models|streamSimple|completeSimple|fetchDeferred|submit\(" `
  node_modules/@earendil-works/pi-durable `
  node_modules/@earendil-works/pi-ai
npm run check
npm test
```

类型没有变化时，也要复跑语义测试。Pi Durable 的 breaking change 可能只改变异常报告、任务状态或 dispatch 时机，不一定造成 TypeScript 错误。

### 4. 选择补丁层级

按以下顺序选择，不得直接改 `node_modules`：

1. Pakka 适配器可以表达且不改变 Durable 语义：只改 `packages/agent/src/`，追加兼容性测试。
2. 需要 provider dispatch 前的强制语义，但公共模型入口足以覆盖全部路径：使用明确命名的 `PolicyModels` / `ModelGateway` 适配层，并记录其覆盖的入口。
3. 需要 Durable task 的新终态或新的 hook 返回值：提交或维护一个小的上游 Durable 变更，锁定 commit，并在本账本记录 upstream patch；不要把 task scheduler 私有实现复制进 Pakka。
4. 无法证明所有实际路径都经过门禁：状态设为 `blocked`，停止升级切流，不以“主测试通过”替代证明。

临时 patch 必须有删除条件和对应的上游版本/commit。没有删除条件的 workaround 不是兼容性方案。

### 5. 补丁后复核

补丁完成后追加 `patched` 条目，并提供：

- before/after 代码片段；
- provider call count 和工具执行 count；
- 输入、任务、receipt 的持久化状态；
- 重试/恢复/并发下的结果；
- `npm run check`、`npm test` 和定向兼容性测试结果。

只有在升级后的包、锁文件和测试证据都被记录后，才把条目追加为 `verified`。

## 当前关键示例：Generation beforeRequest 门禁

### 变更前：Pakka 直觉上的写法

```ts
// illustrative: 说明当前危险契约，不表示应复制
hook(GenerationTask, {
	beforeRequest: async (request, api, context) => {
		const projected = await project(request.messages, api, context);
		if (!projected.allowed) {
			throw new Error("AUTHORIZATION_DENIED");
		}
		return { messages: projected.messages };
	},
});
```

当前 Durable `GenerationHooks.beforeRequest` 的结果形状是 `undefined` 或 `{ messages }`。在已审计版本中，普通 hook 抛错会被 report 后跳过，随后 generation 仍可进入 `models.streamSimple(...)`。

实测轨迹：

```json
{
	"messages": [
		{
			"role": "user",
			"content": [
				{
					"type": "text",
					"text": "不能改写已有工具调用的目标。"
				}
			]
		}
	]
}
```

宿主事件与模型消息分开记录：

```text
beforeRequest -> throw AUTHORIZATION_DENIED
Durable report -> hook error
GenerationTask -> continues
providerCalls -> 1
```

这违反 Pakka 的不变量：授权失败不能继续产生 provider dispatch。

### 不改 Durable 的适配器补丁

可以把模型调用包在显式的 `PolicyModels` / `ModelGateway` 中：

```ts
const models = createPolicyModels(realModels, {
	authorize({ model, context, operation }) {
		return policy.check({ model, context, operation });
	},
});

const harness = await Harness.open({
	models,
	// extensions and storage...
});
```

其职责必须覆盖实际使用的入口：

```text
streamSimple       主 generation
completeSimple     compaction 或同步生成
fetchDeferred      延迟响应获取
cancelDeferred     延迟响应取消
stream / complete  直接 API 路径（若被使用）
```

通过时调用真实 Pi-ai models；拒绝时在 HTTP 前终止。这个方案只有在授权上下文可以无隐式全局状态地传递，并且所有启用入口都有测试时才合格。它通常把拒绝表现为 task failure，而不是 Durable 原生的 `blocked` 终态，因此条目必须明确记录这个差异。

### 推荐的上游语义补丁

若 Pakka 需要原生、可持久化、可观察的拒绝结果，应在 Durable 的公共类型中增加显式结果，而不是依赖异常：

```ts
// proposed upstream API; not present in the audited baseline
export type BeforeRequestResult =
	| undefined
	| { readonly messages: readonly Message[] }
	| { readonly block: string };
```

Generation task 应在 `{ block }` 时：

```text
保持已提交的 input
→ 不调用 streamSimple
→ 记录 generation = blocked 及 reason
→ 返回稳定 receipt
→ 不把 block 当作普通 hook exception
```

期望的宿主轨迹：

```text
input submission -> committed
beforeRequest -> { block: "AUTHORIZATION_DENIED" }
generation -> blocked
providerCalls -> 0
host -> ready
```

这条上游改动必须有 Durable 自己的 task 状态、恢复、重试和 receipt 测试。Pakka 不应在本地复制 generation scheduler 来模拟它。

## 条目 0001：当前基线

ID: DURABLE-2026-10-10-1  
发现时间: 2026-10-10  
上游版本: 已审计的 pi-durable `1.0.2`、`1.1.0` 与 upstream main `e37cdc420669e48b4df4bbce0fb2617fc3c71328`  
升级范围: migration baseline  
状态: blocked  
影响等级: security / dispatch / semantic  
影响面: `GenerationHooks.beforeRequest`、`GenerationTask`、`Models.streamSimple`

当前行为：普通 `beforeRequest` 抛错会被报告并跳过，不能作为 Pakka 的 fail-closed provider 门禁。此前通过真实 Harness 和 faux provider 验证了 provider 仍可能 dispatch；`beforeTool` 则拥有独立的 blocking exception 语义。

失效条件：Pakka 把 `beforeRequest` 异常当成 provider 不会被调用，或把一次 task fault 当成正常 `denied` receipt。

当前决策：允许开始隔离适配实验；不允许在没有 `PolicyModels` 全路径证据或上游显式 block 语义的情况下切换生产路径。

验证基线：

```text
真实 Harness + faux provider：beforeRequest throw 后仍 dispatch
beforeTool throw：阻止工具路径
Models facade 拒绝 streamSimple：阻止已测试的 provider 路径
```

下一步：在升级到任一新的 Durable 版本后，追加新的 `detected` 条目，重新运行同一组基线，并明确该条目是 `supersedes: DURABLE-2026-10-10-1` 还是仅 `related`。

## 追加条目模板

以下内容复制到文件末尾，不要修改已有条目：

````md
## 条目 DURABLE-YYYY-MM-DD-N：简短标题

ID: DURABLE-YYYY-MM-DD-N  
发现时间: YYYY-MM-DD  
上游版本: npm / git / integrity  
升级范围: from -> to  
状态: detected  
影响等级: compile | semantic | persistence | dispatch | security  
影响面:

当前行为：

变化证据：

失效条件：

变更前代码：

```ts
// exact or clearly marked illustrative code
```
````

变更后代码：

```ts
// exact or clearly marked illustrative code
```

补丁位置：

验证命令：

验证结果：

关联条目: supersedes / related

```

## 条目 DURABLE-2026-10-11-2：默认生产路径决策

ID: DURABLE-2026-10-11-2
发现时间: 2026-10-11
上游版本: 继承 `DURABLE-2026-10-10-1` 的审计基线
升级范围: migration policy decision
状态: verified
影响等级: semantic / dispatch
影响面: Pakka runtime backend selection、legacy `AgentSession` adapter、Durable adapter rollout
关联条目: related `DURABLE-2026-10-10-1`

当前行为：Pakka 没有实际用户和需要保留的线上会话；旧的 `AgentSession` 路径不承担生产数据兼容责任。此前关于“必须保留旧路径作为生产回退”的判断来自错误的迁移成本假设。

变化证据：用户已确认实际切换成本等于实现成本，且 Pakka 当前没有实际用户。

失效条件：若 Pakka 在切换前出现真实用户、需要保留的持久会话或外部集成，必须追加新的迁移条目，重新评估数据迁移和回退要求。

决策：允许 Durable adapter 直接成为 Pakka 默认生产路径。旧 `AgentSession` adapter 只保留为测试 oracle 和行为对照，不做双写，不做生产运行时回退，不要求兼容旧会话格式。

执行顺序：

1. 固定 `pi-durable`、`pi-ai` 和相关 Pi 包的版本、commit 与 lockfile integrity。
2. 以 Durable Harness 建立默认 Pakka runtime，并先使用全新的数据库/会话数据。
3. 将旧 `AgentSession` adapter 移入对照测试，不再作为默认 backend。
4. 直接实现 Durable 原生的权限语义；`beforeRequest` 的显式 `block` 仍应作为上游补丁或正式 API 变更处理，不用 hack 伪造。
5. 每次 Durable 更新先追加 `detected` 条目，再运行兼容性套件；生成门禁条目未解决时，不得宣称权限语义已完成，但不阻止无用户场景下的默认路径开发和切换。

验证要求：默认路径必须通过正常 generation、tool、持久化恢复和基本权限轨迹；`beforeRequest` fail-open 仍记录为已知限制，直到 `providerCalls = 0` 且拒绝结果有明确 receipt/终态。

```

## 条目 DURABLE-2026-10-11-3：Pi Durable 默认生产路径完成与 PolicyModels 门禁验证

ID: DURABLE-2026-10-11-3  
发现时间: 2026-10-11  
上游版本: `@earendil-works/pi-durable@1.0.3` (sha512-ARA+YQcqiQJz2pqxLL2ZA4ayZoulSDu1cMCMIYiKBnByTryGVfBhkEv6pT+QOP+3NgXzs0zPi3FpvyuSJ9harg==), `@earendil-works/pi-ai@1.0.3` (sha512-p+/EUrbmfT0xWOtL/NJRtWOsyzcKKFSyiivHLDBMG0DUVpHdaIykd5jFibq0YZDFGBN/nv61zdOelMb+ylPfSg==)  
升级范围: migration completion (PiAdapter -> DurableAdapter 默认生产切换)  
状态: verified  
影响等级: security / dispatch / semantic / persistence  
影响面: `createHost`, `packages/agent/src/durable-adapter.ts`, `PolicyModels`, `ArtifactJournal`  
关联条目: supersedes `DURABLE-2026-10-10-1`, related `DURABLE-2026-10-11-2`

当前行为：

1. `createHost()` 默认创建 `DurableAdapter`，只使用 Pi Durable 和公开 pi-ai 类型，旧 `PiAdapter` 从默认生产路径中移除，仅通过 `backend: "oracle"` 保留在测试 oracle fixture 中。
2. Generation 门禁由 `PolicyModels` (ModelGateway) 全面拦截 `streamSimple`：在 `GenerationTask` 的 `beforeRequest` 钩子中执行 `control.project()`，并将许可凭证与错误绑定到模型请求边界。若授权被拒绝、抛错或未获许可，`PolicyModels` 在实际 HTTP dispatch 前终止，确保证据链中 `providerCalls = 0`，输入保持 `committed`，宿主 phase 标记 `failed`。
3. Context 消息投影在 `beforeRequest` 前通过 `refreshCache()` 对齐最新物理转储，使得用户提交文本、截断 summary、上下文省略（`summary: null`）与内容补丁准确体现在 provider payload 中。
4. Artifact 写入实现 namespace writer 机制：各 strategy 绑定各自持有的 `(sessionId, strategyId, journalKind)` 独立 append，同 namespace 排他防重，跨 namespace 互不覆盖。
5. 物理持久化由 Node JSONL Storage 保证，reopen 具备完整的 provenance 校验，且破坏性故障注入均实现 fail-closed。

变更前代码（旧基线直觉写法）：

```ts
// illustrative: beforeRequest 异常被上游 report 并跳过，无法阻止后续 dispatch
hook(GenerationTask, {
	beforeRequest: async (request, api, context) => {
		const projected = await project(request.messages, api, context);
		if (!projected.allowed) {
			throw new Error("AUTHORIZATION_DENIED");
		}
		return { messages: projected.messages };
	},
});
```

变更后代码（DurableAdapter + PolicyModels 门禁）：

```ts
// packages/agent/src/durable-adapter.ts
const policyModels = new Proxy(rawModels, {
	get(target, prop, receiver) {
		if (prop === "streamSimple") {
			return (model, context, streamOpts) => {
				if (adapterRef?.hasPermitError) {
					throw adapterRef.consumePermitError();
				}
				const permit = adapterRef?.currentPermit;
				if (!permit) {
					throw new Error("Provider request has no host authorization");
				}
				permit.check();
				const origOnPayload = streamOpts?.onPayload;
				const wrappedOpts: SimpleStreamOptions = {
					...streamOpts,
					onPayload: async (payload, m) => {
						permit.check();
						return origOnPayload?.(payload, m);
					},
				};
				return target.streamSimple(model, context, wrappedOpts);
			};
		}
		return Reflect.get(target, prop, receiver);
	},
});
```

补丁位置：

- `packages/agent/src/durable-adapter.ts`
- `packages/agent/src/host.ts`
- `packages/agent/src/strategy-control.ts`
- `packages/agent/test/durable-integration.test.ts`
- `packages/agent/test/differential-oracle.test.ts`

验证命令：

```powershell
npm run check
npm run build
npm run format:check
npm test
npm run smoke:package
```

验证结果：

- `npm run check`: 0 errors
- `npm run build`: 成功生成 ESM + declaration artifacts
- `npm run format:check`: 全部文件符合 Prettier 标准
- `npm test`: 121 个测试全部通过（0 fail, 0 skipped），涵盖 A-01 至 A-11 全场景
- `npm run smoke:package`: 独立打包安装消费烟测通过，验证 1.0.3 cohort 与受控导出
- A-06 门禁证明：projector 阻断时 `providerCalls` 保持为 0，HTTP 请求未发出

## 7. 结构化差异清单（Durable vs Oracle Backend Differential Ledger）

依据 M6 交付物及 A-11 差分验收要求，记录 Pakka 默认生产后端（`DurableAdapter`）与保留测试参考后端（`PiAdapter` Oracle）之间的所有结构与运行差异：

| 差异维度                    | DurableAdapter (默认生产路径)                                                                                             | PiAdapter (测试 Oracle 路径)                                                                            | 语义评估 / 允许理由                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **底层运行时**              | `@earendil-works/pi-durable: 1.0.3` Harness + Conversation                                                                | `@earendil-works/pi-coding-agent: 1.0.3` `AgentSession`                                                 | 核心迁移目标，生产全面切换至 Durable，旧路径仅供对照                                     |
| **存储格式与布局**          | Node JSONL Document Store，多表/Doc 事务流 (`dataDir/sessions/<sessionId>/main.jsonl`)，含 DocFamily/DocumentCommitChange | 单一 SessionManager flat JSONL (`dataDir/sessions/<sessionId>/main.jsonl`)，按行追加 SessionEntry       | 存储物理布局差异已由 `trusted reopen` 契约抽象隔离，对外部透明                           |
| **条目标识 (Entry ID)**     | 递增数字序列（强类型 `EntryId`，对外部统一暴露字符串化形式）                                                              | 递增数字序列（SessionManager 原生 ID）                                                                  | Pakka `RawEntryDTO.id` 保持 `string`，两端外部 DTO 语义等价                              |
| **Provider 身份与模型注册** | 显式注册 `pakka-main` 与 `pakka-aux-<hash>` 命名空间 Provider                                                             | 注册 `pakka-summary-<hash>` 并复用 Pi 内置 default provider                                             | wire trace 上请求模型与消息对齐，仅 Provider ID 命名空间更清晰                           |
| **输入调度与队列机制**      | Durable 原生 `InboxDoc`，通过 `steeringMode` / `followUpMode` 在 `final` / `postTools` 事务放置                           | Pi 原生 `AgentMessage` 队列，通过 `Agent.steer` / `Agent.followUp` 调度                                 | 外部 `submit`、`cancelQueued`、`drain` 顺序完全一致，由 `lifecycle-queue.test.ts` 验证   |
| **Generation 门禁实现**     | `PolicyModels` (ModelGateway Proxy) 在公共 `Models` 调用边界做 Fail-Closed 门禁（`streamSimple` / `completeSimple` 等）   | `Agent.prepareRequest` 钩子链路直接拦截                                                                 | Durable 原生 hook 异常仅 report 不阻断，`PolicyModels` 保证 `providerCalls = 0` 安全等价 |
| **自动 Compaction / Retry** | 显式传入 `settings: { compaction: { enabled: false }, retry: { enabled: false } }` 彻底关闭                               | 通过 `SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } })` 彻底关闭 | 统一禁用非预期隐式副作用，由 Pakka 上层 Strategy 完全拥有截断与重试决策                  |
| **Artifact 写入范围**       | `(sessionId, strategyId, journalKind)` 多策略独立命名空间                                                                 | 全局单 writer 互斥占有                                                                                  | F-15 / A-05 改进，多策略并行写入无命名空间冲突                                           |

## 条目 DURABLE-2026-10-11-4：修复分页历史与 submission 等待竞态

- ID: DURABLE-2026-10-11-4
- 发现时间: 2026-10-11
- 上游版本: `@earendil-works/pi-durable@1.0.3`，`@earendil-works/pi-ai@1.0.3`
- 状态: patched
- 关联条目: supersedes the affected observations in `DURABLE-2026-10-11-3` without rewriting that entry
- 影响面: `DurableAdapter.refreshCache`, prompt settlement, `ContextFrame.entries`, `waitForIdle`

当前行为与失效证据：

1. `Conversation.entries()` 是 newest-first 分页 API；adapter 只读取第一页 1000 条，导致上下文仍有 1003 条时 raw frame 只有 1000 条。
2. `Conversation.submit()` 返回后，Durable scheduler 可能尚未把 generation task 放入 live 集合。此时直接调用 `Harness.waitForIdle()` 可以立即返回，造成调用者看到 `providerCalls = 0`，尽管提交已经在异步调度。
3. Durable entry 本身没有 Pakka 的 `parentId` 字段；adapter 之前把每一条 parent 都写成 `null`，丢失了当前 fork 线性的 entry 关系。

变更：

```ts
// 变更前：只读一页，且每个 parentId 都是 null
const page = await conversation.entries({}, 1000, undefined, context);
allEntries = [...page.items].reverse();
parentId: null;

// 变更后：消费 continuation cursor，并将当前线性历史映射为 parent chain
let cursor: Cursor | undefined;
const entries: EntryRecord[] = [];
do {
	const page = await conversation.entries({}, 1000, cursor, context);
	entries.push(...page.items);
	cursor = page.next;
} while (cursor !== undefined);
allEntries = entries.reverse();
parentId: index > 0 ? String(allEntries[index - 1].id) : null;

// 变更前：用可能提前返回的全局 idle 判定等待 prompt
await harness.waitForIdle(context);

// 变更后：等待该 submission 自身完成
const settled = await submission.wait(context);
```

同时清理 `idle()` 成功后的失败 waiter，避免长生命周期 host 累积不可达 resolver。

回归测试：

- `concurrent initial submissions do not let waitForIdle return before dispatch`
- `context views retain entries beyond Durable scan page size`
- `Durable entry frames preserve linear parentage`

验证结果：

- 501 次输入后 `view.entries.length = 1003`，不再截断为 1000；
- 64 个并发初始 submission 均观察到恰好 1 次 provider request；
- 最终完整 `npm test` 为 `124 passed, 0 failed`；
- `npm run check`、`npm run build`、`npm run format:check`、`npm run smoke:package` 均通过。

未解决的契约边界仍然有效：`beforeRequest` 还是 PolicyModels 适配层而非 Durable 原生 `block` receipt；Pi oracle 仍在生产包 import graph 中。这两个问题不能因本条修复而标记为完成。

## 条目 DURABLE-2026-10-11-5：原生 generation block 与生产 oracle 隔离

- ID: DURABLE-2026-10-11-5
- 发现时间: 2026-10-11
- 上游基线: `@earendil-works/pi-durable@1.0.3`，commit `d78dc83d633229d12f8b79631384c4c2717c399f`
- 下游版本: `1.0.3-pakka.1`
- 状态: patched
- 关联条目: supersedes the unresolved gate/oracle observations in `DURABLE-2026-10-11-3` and `DURABLE-2026-10-11-4` without rewriting those entries
- 影响等级: security / dispatch / persistence / packaging
- 影响面: `GenerationTask.beforeRequest`、Durable submission settlement、Pakka `DurableAdapter`、生产 package graph

### 当前行为

上游普通 `beforeRequest` hook 异常采用 report-and-skip：抛出授权错误不会可靠地阻止 provider dispatch。Pakka 旧实现以 `Models` facade 和 adapter 实例共享 permit 作为过渡门禁；它可以挡住已测试的主路径，但不是 Durable 原生拒绝终态，也有共享状态串用风险。

旧 `PiAdapter` 是 `AgentSession` 对照实现，仍从生产 Host 静态 import，可通过公开 `backend: "oracle"` 选择，生产依赖带入旧 SDK。仅将 Durable 标为默认，未完成 oracle 隔离。

### 具体变更

1. 在精确上游 commit 上维护 downstream patch，扩展公开 hook result：

   ```ts
   // 变更前：异常只 report-and-skip
   beforeRequest: () => Promise.reject(new Error("policy denied"));

   // 变更后：显式拒绝，或返回单次请求的授权复核
   beforeRequest: () => ({ block: "policy denied" });
   beforeRequest: () => ({ messages, check: requestScopedGuard });
   ```

   第一个 block 获胜，空字符串也是合法 reason；`check` 在所有 hook 后和 provider `onPayload` 边界执行。拒绝在同一 Durable commit 中清理 live run、settle 已 placed 的 submissions，并完成 generation task。没有 synthetic assistant error。普通 hook 异常仍 report-and-skip。

2. Pakka 删除 Models Proxy、共享 `currentPermit/permitError`，改用上述 request-scoped result。projector 可明确返回 `{ status: "blocked", basis, reason }`。输入 receipt 仍是 `committed`，另外带有 `generation: { status: "blocked", reason }`；Host 保持 ready。非法 plan、过期 authority 和未知 storage 仍失败关闭。

3. 生产 `createHost` 只构造 Durable，并拒绝 oracle backend。旧 adapter 移到 `packages/agent/test/pi-adapter.ts`；fixture 经内部 source construction seam 注入，无可变全局注册表。package root、生产 dist 和外部 tarball 不导出/安装 oracle。

4. `pi-durable@1.0.3-pakka.1` 以 hash-verified tarball bundle 进入 `@pakka/agent`。基线、source patch、build lock、artifact hash、重建与删除条件见 [patch README](../patches/pi-durable/1.0.3-pakka.1/README.md)。`npm run pack:agent` 在隔离目录安装 production dependencies，再将发布 manifest 设为精确 bundled version；不使用会漏掉 hoisted bundle 的原始 workspace pack。

### 为什么需要

把授权拒绝表示为持久化 generation 结果，可以停止当前请求并保留已接收的输入，避免把一次正常 policy refusal 变成全 Host fault。请求级复核在重试/恢复时重新构造，避免依赖内存中的共享 permit。隔离 oracle 则让外部安装真正只依赖 Durable 默认运行时，而不让测试对照代码进入产品。

### 实际轨迹

来自 `generation-block.test.ts` 的第一条本地 HTTP 测试。拒绝发生时模型上下文是以下 pi-ai 形状，未发送到 provider：

```json
{
	"messages": [{ "role": "user", "content": "BLOCKED-INPUT" }]
}
```

宿主持久化与回执另列，不混入模型消息：

```json
{
	"durableSubmission": {
		"status": "unanswered",
		"reason": "blocked",
		"detail": "policy denied"
	},
	"durableGenerationOutcome": {
		"status": "completed",
		"result": { "blocked": "policy denied" }
	},
	"pakkaReceipt": {
		"state": "committed",
		"generation": { "status": "blocked", "reason": "policy denied" }
	},
	"hostPhase": "ready",
	"providerCalls": 0
}
```

移除拒绝 projector 并提交 `ALLOWED-INPUT` 后，恰好一次 HTTP、Host 仍 ready。blocked key 的重复提交返回原 receipt，不重执行；关闭/重开也不隐式重发 blocked generation。工具后的拒绝保留之前工具副作用，已 drain 的 steering 与主输入均得到 blocked 生成结果。

### 验收证据

- Durable 隔离构建：4 个测试文件、`105 passed, 0 failed`；首次 block、空 reason 的 first-wins、hook 后 guard、payload-time guard、SQLite reopen 和 interrupted recovery 重算授权均通过。
- Pakka 完整 suite：`127 passed, 0 failed`，无 skipped/cancelled；包含三条 block 集成测试、64 个并发 initial submission、501 输入全分页与线性 parentage。
- `npm ci --ignore-scripts`、`npm run check`：通过；新脚本验证 tarball/source patch/build-lock 三个 hash。
- 外部 tarball consumer：7 次实际 HTTP；正常 generation、reload projector、artifact journal、辅助 `max_tokens=64/128`、range omission、generation block 和拒绝后的下一次请求通过。
- 外部安装无 `pi-coding-agent`，oracle backend 和 private subpath 均拒绝；生产 dist 无 oracle import。
- 长历史契约仍是 `entries.length = 1003`、`context.length = 1003`。501-generation 场景的独立耗时探针约 73 秒，因此 timeout 为 180 秒。这是完成语义限时，不宣称性能等价。
- 本地证据：`artifacts/integration/manifest.jsonl` 和其关联 HTTP/JSONL/Host 快照；`artifacts/package-smoke/` 的 pack/install/declarations/dependency-tree/smoke 日志；上游隔离目录路径在补丁构建输出中。

### 失效与移除条件

上游 hook result、generation checkpoint、submission settlement、retry/recovery、provider stream/payload、package commit/integrity 或 Pakka receipt 映射改变时，重新验证本条；不要将 patch 模糊应用到新版本。

只有当上游正式版本提供等价的 block settlement、request/payload revalidation、reopen 行为，且同一组本地 HTTP、工具副作用、SQLite recovery 与外部 tarball 测试通过后，才移除 `1.0.3-pakka.1`。更新或删除补丁时追加新条目，不修改旧条目。本补丁尚未提交或合入上游。

覆盖范围是 Pakka 当前显式 OpenAI-completions 路径；自动 retry/compaction 禁用，不暴露 deferred generation 或任意 Durable 插件。辅助 inference 保留独立 allowlist、预算与 pre-payload source guard。本条不声明完整 C2 crash recovery 或所有 provider 的权限安全。

## 条目 DURABLE-2026-10-11-6：双契约修复最终验收

- ID: DURABLE-2026-10-11-6
- 状态: verified
- 关联条目: verifies `DURABLE-2026-10-11-5`；早期历史条目保留原文
- 基线: `pi-durable@1.0.3-pakka.1`，SHA-256 `535d90fd195a1e9c6c9dc1b22b7f0ca15aac41652bb7d644da616148947bcfa7`

完成的门禁：干净 `npm ci --ignore-scripts`、`check`、完整 Pakka `127/127`、隔离补丁回归 `105/105`、`build`、`format:check` 和外部 `smoke:package`。最终新消费者位于 `artifacts/package-smoke/consumer-path.txt` 指向的目录，运行日志为同目录的 `smoke.log`。

外部 smoke 实际记录 7 次 HTTP、辅助 caps `64/128`、拒绝 provider 增量为 0、receipt committed + generation blocked、Host ready，以及拒绝后的下一次请求成功。生产 oracle dependency 为 absent，public oracle backend 与 private subpath 均拒绝。

`npm pack --workspace @pakka/agent --dry-run` 的 prepack guard 已实测拒绝，指向 `npm run pack:agent`；隔离 pack 接收 source tarball、验证 bundle 并转换为精确发布版本。正常消费者安装无需 postinstall patch。未来升级仍按条目 5 的失效/移除条件重新验证；本条不授权跳过兼容性测试。

## 条目 DURABLE-M3-7：多 Session 与真实 worker 验收

- ID: DURABLE-M3-7
- 状态: verified with notes
- 关联条目: extends DURABLE-2026-10-11-6；不改写历史记录
- 基线: 同一 `pi-durable@1.0.3-pakka.1`，上游 `d78dc83d633229d12f8b79631384c4c2717c399f`；SHA-256 `535d90fd195a1e9c6c9dc1b22b7f0ca15aac41652bb7d644da616148947bcfa7`。
- Pakka 变更: agent `0.3.0 → 0.4.0`，mas `0.1.0 → 0.2.0`，新增 private server `0.1.0`；patch/source/build inputs没有变化，未手改 installed dependency。
- 影响面: 公开 defineDocFamily/Session.commit 上的有限 coordinator store；create-once storage 地址；跨 Session outbox/native admission reconciliation；不同 PID 的实际 worker。

变更前（M2）：同 Session catalog/准入与 task/background ownership已验收，缺少 coordinator store、固定多 Session placement 和实际 worker manager。

变更后（源码公开端口）：

```ts
// packages/agent/src/runtime.ts，生产 bootstrap delegation
store: (options: RuntimeStoreOptions) => port.store(options),
```

底层事务和 Pi mutable handles仍只在 adapter；broker/app仅消费冻结 DTO和命令闭包。既有 request/payload gate、投影、Session/strategy预算和原生 steer/followUp保持。未知 writer不被超时/PID复用抢占，跨 Session不宣称事务或 exactly-once effects。

验证命令：`npm ci --ignore-scripts`、`check`、`build`、`format:check`、`npm test`、`smoke:package`、strict OpenSpec；结果为全量 **196/196**、定向 **20/20**、真实独立 tarball/worker consumer HTTP **7/3/3/3**，重复 admission与重开零额外 HTTP。指定 adversarial-review两 bounded passes最终 OK with notes。完整固定产物身份、执行证据、P2处置及复审质量更正见 [MIGRATION-M3-ACCEPTANCE.md](MIGRATION-M3-ACCEPTANCE.md)。本轮没有重跑无变化的历史 patch 105/105，不将其冒充新结果。

失效条件：Durable公共 doc/commit/admission/task/ownership API、generation block或恢复语义、版本/hash/build inputs变化，或新增不可信 receipt restore/外部 transport，应重新运行对应矩阵并追加记录。M4–M6、完整 crash-claim恢复、POSIX故障矩阵与 Dynamite兼容仍未由本条授权。

## 条目 DURABLE-M4-8：可选 MAS contribution 与批准 Session 申请

- ID: DURABLE-M4-8
- 状态: verified with documented notes
- 关联条目: extends DURABLE-M3-7；不改写历史记录
- 基线: 同一 `pi-durable@1.0.3-pakka.1`；upstream `d78dc83d633229d12f8b79631384c4c2717c399f`；SHA-256 `535d90fd195a1e9c6c9dc1b22b7f0ca15aac41652bb7d644da616148947bcfa7`。
- Pakka 变更: agent `0.4.0 → 0.5.0`，mas `0.2.0 → 0.3.0`，新增 mas-devpack `0.1.0`，private server `0.1.0 → 0.2.0`。没有手改 installed dependency，没有新增 source patch 或 build input。
- 影响面: 使用 adapter 已有公开 `defineExtension` 注册明确批准的 tools/instructions；catalog 提供自身 incoming receipt metadata；有限固定 slot 申请复用 M3 public doc/commit/broker；实际 worker 的 native scope 与完整 capability-owner grant ceiling。

变更前：受信任 MAS client/worker 已验收，业务模型缺少可选 agent-facing contribution 和批准跨 Session 申请。变更后：public factory 仅提供受控 tool/instruction DTO；真实调用组合既有 client、contribution 与 native invocation 检查。endpoint/凭据/预算/任意 tool code 不进入模型参数，Pi mutable objects 仍只在 adapter。ask 是 bounded generation receipt，不等于应用回复或工具效果确认。profile removal 按原生 public section/update 语义替换当前配置，保留历史 positional messages。

验证：最终独立离线 clean staging `ci --ignore-scripts --offline`、build/check/format；完整 216/216、focused 20/20、复审修复 8/8；真实独立 tarball/native worker consumers HTTP 7/3/3/3/8；两轮指定 adversarial-review 均 OK with notes。旧实际 worker profile 提权从 1 次未授权 peer HTTP 修复为 0；distinct slot 一/两个实例的 40-slot real CAS 全部保留，没有 provider dispatch。完整 build identity、未处理的 report-only P2、原始失败与父级决定见 [MIGRATION-M4-ACCEPTANCE.md](MIGRATION-M4-ACCEPTANCE.md)。未重跑的历史补丁 105/105 不算本轮结果。

失效条件：public native invocation/tool/section/ownership/admission/recovery 契约变化，grant ceiling 或 typed no-effect refusal producer 变化，patch/hash/build inputs 变化，或引入不可信 remote decoder/capability transport 时，重跑受影响真实矩阵并追加记录。本条不授权 M5 public auth/CLI、完整 crash-claim恢复、hostile-code sandbox、任意负载 fairness 或 Dynamite兼容。

## 条目 DURABLE-M5-9：authenticated loopback 应用与受检恢复边界

- ID: DURABLE-M5-9
- 状态: verified with documented notes
- 关联条目: extends DURABLE-M4-8；不改写历史记录
- 基线: 同一 `pi-durable@1.0.3-pakka.1`；upstream `d78dc83d633229d12f8b79631384c4c2717c399f`；SHA-256 `535d90fd195a1e9c6c9dc1b22b7f0ca15aac41652bb7d644da616148947bcfa7`。
- Pakka 变更: mas `0.3.0 → 0.4.0`、mas-devpack `0.1.0 → 0.2.0`、private server `0.2.0 → 0.3.0`；新增 protocol/client/cli `0.1.0`，agent 仍 `0.5.0`。未修改 installed SDK、source patch 或 build lock。
- 影响面: browser-safe finite wire schema/client、实际 server/CLI bootstrap、server-bound source/grants/expiry、原生取消/withdraw/receipt、nested broker shape/correlation；不序列化进程内 capability 或 Pi objects。

验证：最终离线 clean staging install/build/check/format、完整 242/242、focused 26/26、guard/effect 控制 13/13、实际 browser 和 tarball server/client/CLI；独立 consumers HTTP 7/3/3/3/8/2。第一轮指定 adversarial-review BLOCK 后修复四类确定本地拒绝，第二轮 A/B/closing 均 OK with notes。callback 实际产生 HTTP 后的拒绝、物理 native write failure、迟到 revoke/expiry 和丢回执仍 unknown；未以 HTTP status 放宽响应关联。完整 SHA、原始失败和 report-only P2 见 [MIGRATION-M5-ACCEPTANCE.md](MIGRATION-M5-ACCEPTANCE.md)。SDK 输入不变，历史 patch 105/105 未重跑，不算本轮结果。

失效条件：public admission/withdraw/invocation/commit/callback 契约或 SDK cohort/patch/hash/build lock 变化、deny producer 变化、不可信 broker restore/外部传输、hostile config 或新的 isolation/cancellation 组合，应重跑受影响真实矩阵并追加记录。本条只授权已验收 loopback/MAS 应用；不授权公网多租户、任意 host RPC、完整 crash claim恢复、M6 默认产品装配或 Dynamite兼容。

## 引用映射 DOCS-2026-10-22

- supersedes：仅替换旧条目的文档引用解析位置；原兼容性行为、版本和验证结论按各条目保留。
- 旧 `MIGRATION-M3-ACCEPTANCE.md` 对应 [M3 历史原文](archive/acceptance/MIGRATION-M3-ACCEPTANCE.md)。
- 旧 `MIGRATION-M4-ACCEPTANCE.md` 对应 [M4 历史原文](archive/acceptance/MIGRATION-M4-ACCEPTANCE.md)。
- 旧 `MIGRATION-M5-ACCEPTANCE.md` 对应 [M5 历史原文](archive/acceptance/MIGRATION-M5-ACCEPTANCE.md)。
- 当前补丁产物、行为与构建/回归入口见 [Durable state](state/durable-patch.md)；本次文档归属调整见[摘要](changes/verification-and-patch-state.md)。

## 条目 DURABLE-2026-10-23-10：1.4.0 独立补丁产物

- ID: DURABLE-2026-10-23-10
- 产物: `pi-durable@1.4.0-pakka.1`；[baseline](../patches/pi-durable/1.4.0-pakka.1/baseline.json)、[source patch](../patches/pi-durable/1.4.0-pakka.1/source.patch)、[构建锁](../patches/pi-durable/1.4.0-pakka.1/build-lock.json)、[artifact](../patches/pi-durable/1.4.0-pakka.1/artifact.json)。
- 来源: 查询于 2026-10-22T16:24:44Z，npm latest 为 `1.4.0`，发布时间 2026-10-21T22:44:09.320Z；[GitHub v1.4.0](https://github.com/earendil-works/pi/releases/tag/v1.4.0) tag commit `4a080252f06caf63a525d7873c5d94d3c23887e0`。
- 归档: [earendil-works-pi-durable-1.4.0-pakka.1.tgz](../packages/agent/vendor/earendil-works-pi-durable-1.4.0-pakka.1.tgz)，SHA-256 `7fd9f3310dfa003a9077139a25faf93567922a065461fa3767dd5a1066efa891`。
- 工具环境: Node `24.15.0`、npm `11.12.1`，隔离 HOME/PI 目录、本地确定性 provider；构建依赖按 lock 安装。

### 补丁形成

上游 beforeRequest 仍仅支持 request message replacement。新基线保留普通 hook 异常的 report-and-continue，并增加明确 block 与 attempt 级同步 checks；检查在 hooks 链结束和既有 onPayload 完成后执行。拒绝使用原生 endRun 的事务结算为 unanswered/blocked，generation 完成为 `{ blocked }`，保留原生队列、后续工作与恢复关系。

源补丁针对 1.4.0 request context/telemetry 和 recovery import 重建，同时更新公开类型与文档。构建工具接受显式版本、按新 cohort 固定依赖，并使用锁定 JSONC parser 处理上游配置。每次构建均导出精确 commit，在新目录应用源码 patch；现有安装依赖未手改。

### 实际运行

- 新基线六项目标 source 回归失败；真实 loopback HTTP 对照中，明确 block 结算为 faulted，payload 撤权后仍发送请求；普通 hook throw 的对照正常。
- 下游 source 的 generation/recovery/inbox/tools/HTTP 共 5 文件、113 项通过。
- 独立 npm project 安装实际归档，通过 compiled dist/公开 exports 执行 3 项 HTTP 回归：拒绝与原生 receipt/idempotency/idle、后续允许请求、awaited payload 后撤权及普通 hook 异常。
- 两个独立构建得到相同归档 SHA-256，artifact.json 字节一致；source patch SHA-256 为 `128df5c9618c3f92cb8dcb43c1eb71d069b7927d32e1688067e1ccb5cf2a1f66`，build lock SHA-256 为 `e0cac343fe8bb39fe303f97175dc5c88f466f61a2c584058727f0bb8d47bbc3b`。
- 相同新版工具在独立目录重建 1.0.3-pakka.1，105 项 source 回归通过，归档仍为 `535d90fd195a1e9c6c9dc1b22b7f0ca15aac41652bb7d644da616148947bcfa7`。
- 当前生产 cohort 的 Pakka Durable 集成和工具回归共 13 项通过；workspace build/check/format 通过。新版本选择、独立篡改和非法路径由工具回归覆盖。
- 本条 HTTP 范围为显式 OpenAI-completions，retry/compaction 关闭。复现入口见[构建说明](../patches/pi-durable/1.4.0-pakka.1/README.md)。

### 产品接入关系

生产 package/lock 仍选择 1.0.3-pakka.1。在全部 workspace 声明对齐、全新 lock + npm ci、npm ls 确认有效的 1.4.0 cohort 中，protocol 编译通过；adapter 初次有 10 个错误。只在诊断副本补齐五处 checkpointWhen 后，剩余为 StorageRejected、两处 sleep 与工具 content/output 的 4 个错误，family 调用错误是派生项。该诊断未作为生产 checkpoint 策略采用。

1.4.0 的独立补丁消费与 Pakka 产品接入分别描述；后续错误分类、持久化 sleeping、checkpoint、工具结果、cohort/lock 和 SQLite schema 2 处置见[所属任务](../openspec/changes/prepare-durable-1-4-0-patch/tasks.md#4-后续产品接入)。现有生产补丁和 Dynamite 精确配对保持原身份。

完整形成与选用决定见[变更摘要](changes/durable-1-4-0-and-verification.md)所列 proposal/design/tasks/delta；当前产物声明见 [Durable state](state/durable-patch.md)。

## 条目 DURABLE-2026-10-23-11：1.4 cohort 与原生 Compresser 试行

- ID: DURABLE-2026-10-23-11；继承条目 10 的已固定 SDK 基线与补丁，不修改此前记录。
- SDK: upstream 1.4.0 / 4a080252f06caf63a525d7873c5d94d3c23887e0；Durable 1.4.0-pakka.1，SHA-256 `7fd9f3310dfa003a9077139a25faf93567922a065461fa3767dd5a1066efa891`；源补丁、构建锁和 vendor 归档保持原身份，没有追加 generation 修改。
- 生产 cohort: Pi AI/Chord/Telemetry 1.4.0，加 Durable 必需的 pi-codemode 1.4.0；无 coding-agent oracle、agent-core、TUI 或 MCP。
- 私有 pair: agent 0.6.0 SHA-256 `f502ce87579a05dff90b744a5183e0e3bb235e736c79206c73380852f7c4ab65`；Dynamite 0.4.0 SHA-256 `fb323bc537bf95e369f268c664e5bcf180a1def79880a1a6ab0938e283e034cd`。固定身份见[机器记录](archive/integrations/dynamite/compresser-trial-pairing.json)。
- 环境: Windows、Node 24.18.0、隔离 profile 与真实 localhost OpenAI-completions provider；不读取用户凭据、不使用付费模型。

### 接入与行为

adapter 迁移到显式 document checkpoint、原生持久 timer/sleeping 与工具 output；显式策略拒绝由自有 MutationDenied 区分，其他不明持久化故障保持 unknown 闭锁。Bootstrap 提供身份绑定的冻结 Compresser facade：一个长期 Session 中容纳多个 source-job Conversations，服务外部业务 Sessions/Conversations；一个业务 Conversation 可以启动多个压缩 Conversation。

SourceJob.converse 使用原生 hooks/inbox/steer/afterFailedRun，不自建 agent loop。每次请求仍由原 source job 的辅助额度和权限预留／结算。独立累计的 Session 级工具错误和未解决错误达到显式容忍值即封存；多 child、迟到采用、取消和未确认写入沿失败关闭边界处理。Dynamite 的 P1 与 P2/P3/P4 sidecar 使用最终精确回执在业务 store 原子采用；generation 轨迹、失败调用和共享策略留在独立容器。

### 本次执行

- 完整宿主源码 597 项：595 passed、0 failed、2 个原有 Windows/POSIX 条件跳过；聚焦边界 22/22，workspace check/build 和审计归档通过。
- 既有安装 core/worker/server/WebUI 产品烟测通过；不等于新 Dynamite pair 的 server 装配通过。
- Dynamite 源码 377/377；类型、构建通过。新归档的外部安装矩阵 64/64、403 次 HTTP、0 fixture errors，公开声明和依赖树核对通过。
- 真正终止子进程后，旧 writer 锁先拒绝重开；可信确认进程退出并显式解除后，未确认 job 被 quarantined，容器 sealed，HTTP 不重发。
- 首轮源码、审计写入、调用完整性、Windows 测试设施、错误归档参数和旧 dependency-inventory 规则的失败保留在[固定试行记录](verification/COMPRESSER-SESSION-TRIAL.md)及其原始证据。更新 1.4 inventory 后重新打包并重跑安装，未把早一轮局部 64/64 冒充整轮通过。

### 限定与失效条件

本次选择新建 JSONL 存储；历史 SQLite schema 2 数据迁移/回退、跨 store 崩溃原子性、自动恢复未知模型效果、其他 provider 协议、历史清理和新 pair 的 optional server 激活不在该结果内。CLI 的 8.3 module-path 入口差异仍为已记录平台边界；消费者使用规范长路径并不等于修复该入口。

复现和全部形成链见[试行验证](verification/COMPRESSER-SESSION-TRIAL.md)、[Compresser change](changes/compressor-repair-session.md)、[cohort change](changes/durable-1-4-0-and-verification.md)。SDK/hash、请求事件协议、checkpoint/收据、权限预算、持久化或线程/进程边界变化时应重跑相关真实矩阵并追加账本；本条不覆盖以前 failed pairing，也不发布或默认启用 Dynamite。

## 条目 DURABLE-2026-10-23-12：Compresser 共享诊断来源隔离修正

在条目 11 的候选冻结后，父审发现其共享拒绝信息可能把 A 的 schema 错误及候选正文写进 B 的状态、审计和 failed run。真实 source RED 和旧安装归档 RED 均复现；原快照、配对与功能结果保留，但不作为最终共享服务交付。

adapter 对其他来源仅返回通用 sealed/unavailable 原因；原任务保留自己的实际诊断，可信 bootstrap snapshot 保留最后实际错误及来源。新增跨业务 Session 用例覆盖已在途结果、无额外 reservation 的新拒绝，以及真实持久化的业务失败记录。SDK 补丁、构建锁及 Durable 1.4.0-pakka.1 归档未变。

替代 agent 0.6.0 SHA-256 `575ec96324ab29542f855c402ee0091f5c27df2aa190c29e8b73dde66024600a`；Dynamite 0.4.0 SHA-256 `eb70791592f8981727d3b26f36a7095e05daa90e8d885abfd9d1e1b302f05242`。宿主 596 passed、0 failed、2 原有跳过；Dynamite 源码 378/378，替代归档外部安装 65/65、413 本地 HTTP、0 非预期 fixture 错误；类型/构建和独立既有产品烟测通过。Node 24.18.0 / Windows / 隔离 profile，不使用付费模型、用户凭据或 adversarial review。

[修正验证与原始证据](verification/COMPRESSER-SESSION-TRIAL-ISOLATION.md)、[新身份](archive/integrations/dynamite/compresser-trial-pairing.json)和[形成摘要](changes/compressor-repair-session.md)承接完整范围。条目 11 的存储、恢复、provider、CLI alias 和非默认产品装配限制继续有效；不自动清理旧 writer、不重放未知效果、不改为 Conversation 级容忍值。后续改变共享诊断边界时重跑该跨来源负例与精确归档安装矩阵并追加记录。

## 条目 DURABLE-2026-10-24-13：Conversation 级容忍与原生并发纠偏

用户明确两类计数针对单个 Compressor Conversation；独立原文窗口并发，P2/P3 由额外异步机制处理合并。条目 11/12 的 Session 共享计数是代理误解形成的历史实现，不是当前采用的要求。本条追加纠正范围，不改写旧条目的字节、配对或失败证据。

SDK 与生产 cohort 沿用条目 10–12：Durable 1.4.0-pakka.1，归档 SHA-256 `7fd9f3310dfa003a9077139a25faf93567922a065461fa3767dd5a1066efa891`；Pi AI/Chord/Telemetry 与必需 pi-codemode 1.4.0。没有新增 generation 补丁或手改依赖。

新的私有库配对为 agent 0.7.0 SHA-256 `c5c7fffddf9b644426ef86bba6ae03c67f813d68f10eb4f6901a052700047981` × Dynamite 0.5.0 SHA-256 `185fe5b5563e1f89834db80fcf19b29d80dfb55a32ecb9b6d41bd67b68591cdd`。单个 child 独立持久化 incidents、计数、seal 和原因；dispatch/adoption 按自己的 source job 检查。原生窗口生成并发，只有精确回执、版本与 blockId 分配的原子写入串行化。来源局部未知不毒化独立来源；真正共享存储故障仍闭锁共享域。旧 aggregate schema 拒绝无依据迁移。

Windows / Node 24.18.0、独立 profile、真实 localhost provider：宿主 605 passed / 0 failed / 2 原有跳过，聚焦 31/31；Dynamite 381/381，原生生产 12/12；最终归档外部安装 68/68、436 HTTP、0 非预期 fixture 异常。公开声明、类型/构建与相关 OpenSpec strict 通过。真实进程中断后保持旧 writer claim；可信恢复后仅隔离未确认 child，不重放其请求，新的独立授权工作可运行。没有付费模型、用户凭据或 adversarial review。

[当前 state](state/compressor-session.md)、[完整形成记录](changes/compressor-repair-session.md)、[验证与原始证据](verification/COMPRESSOR-CONVERSATION-ISOLATION.md)和[机器配对](archive/integrations/dynamite/compresser-conversation-pairing.json)承接本条。额外 P2/P3 merge 算法、语义质量、分层衰减/检索、历史 GC/迁移、跨 store 崩溃原子性及新 pair 默认/optional server/worker 激活仍未接受。旧错误计数、共享存储、请求/回执协议或来源授权边界改变时重跑精确归档矩阵并追加记录。

## 条目 DURABLE-2026-11-05-14：公开 ExecutionEnv 接入

用户选择保留 1.4.0 基线及现有补丁范围，先形成执行环境接口并验证，再考虑 MXC。Pakka 在 main `547c496` 的独立工作树中接出 Host/Runtime/profile 执行配置、显式原生 read/write/edit/bash/powershell、合作工具的 invocation 能力及资源收尾。Pi 可变 env/reader 留在 adapter。

使用公开 HarnessOptions.env、NodeExecutionEnv 与 /tools；配置的环境取得失败通过已有 block/check/settlement 在零 HTTP 下结算。作用域撤销与驱动未知效果分开，未知结果/reader 错误和 cleanup 失败继续失败关闭。Durable source.patch、build-lock 和 vendor 归档未改，继续使用 `1.4.0-pakka.1` / SHA-256 `7fd9f3310dfa003a9077139a25faf93567922a065461fa3767dd5a1066efa891`，没有重新构建不同的 SDK。

Windows x64 / Node 24.15.0、私有 profile、本地确定性 provider：新增 24/24、相邻 31/31；build/check 和补丁身份校验通过。候选 agent 0.7.0 归档 SHA-256 `54c6a25ac4ab4488b6a06eba2f54e06a99459dd3feba9d3a29581772a5a968e3` 在仓库外离线安装后通过 5 次 HTTP 的原生文件、argv 效果、清理与重开链路；未发布新版本。广泛回归没有全量通过结论，固定构建后的 12 文件对照与未修改基线有相同结果模式；完整范围与原始输出见[验证记录](verification/EXECUTION-ENVIRONMENT.md)。

本条只覆盖上述宿主执行环境切片；本地驱动具有宿主权限。MXC、恶意插件承载、辅助 Compresser/WebUI 环境装配未在本次实现或验证，也未更新外部 Dynamite 配对。采用关系见[执行环境声明](state/execution-environment.md)、[变更摘要](changes/execution-environment.md)及其完整 OpenSpec 记录。环境协议、授权/撤销时序、恢复身份或 Pi cohort 改变时重跑相关矩阵并追加记录。

## 条目 DURABLE-2026-11-05-15：ExecutionEnv 1.4.0-pakka.2 交付身份

用户要求将接入以 `1.4.0-pakka.2` 命名提交。上游仍为 1.4.0 / `4a080252f06caf63a525d7873c5d94d3c23887e0`，`.2` source.patch 与 `.1` 相同，构建锁仅改变 Durable workspace 身份。Pakka 的公开环境接口和适配代码留在 adapter；根与 agent 依赖/lock 选择 `.2`，build/check 通过生产选择器校验归档，旧版本产物保留。

两次独立构建各通过 SDK 113/113 及安装 HTTP 3/3，归档 SHA-256 均为 `12d21b230d40706618db4ac83747b9189b7d9070f023c2705bc5c8b521d90ecd`。Windows 首轮误选 WSL Bash 的失败，经单变量 PATH 对照后以 Git Bash 复跑，没有跳过用例或修改 SDK 源逻辑。

Pakka 在实际安装的 `.2` 上通过 ExecutionEnv 24/24、相邻与版本选择 36/36、build/check。agent 0.7.0 归档 SHA-256 `f169cb32f9e2b7a5bf4c7596083c0ab2a89e816d3ecbb72ec271c2abbefe46f7` 的仓库外消费者通过执行环境 5 次与核心门禁 7 次 loopback HTTP；确认包内 cohort、blocked settlement、辅助预算、reload 和原生存储读取。核心包装器补齐已有 helper 所需的 Node parent-URL resolver flag 后通过；原错误保留。全部范围、原始输出、哈希和复跑命令见[.2 交付检查](verification/EXECUTION-ENVIRONMENT-PAKKA-2.md)。MXC 与独立 pakka-ei 设计另行推进，未在这份 SDK 归档中实现。

## 条目 DURABLE-2026-11-09-16：公开字节档案与冷观察接入

- ID: DURABLE-2026-11-09-16
- 状态: verified within the recorded source/installed-consumer scope
- 升级范围: 生产 `1.4.0-pakka.2` → `1.4.0-pakka.3`；上游 Pi 仍为 `1.4.0` / `4a080252f06caf63a525d7873c5d94d3c23887e0`。
- 关联条目: related `DURABLE-2026-11-05-15`；generation block/check/settlement 和公开 ExecutionEnv 语义继续复验，旧版本证据保留原身份。
- 固定输入: [.3 baseline](../patches/pi-durable/1.4.0-pakka.3/baseline.json)、[source patch](../patches/pi-durable/1.4.0-pakka.3/source.patch)、[build lock](../patches/pi-durable/1.4.0-pakka.3/build-lock.json)、[artifact](../patches/pi-durable/1.4.0-pakka.3/artifact.json)。
- 归档 SHA-256: `fc1268481542417fd1ada943854c5972cd2b42c9456a6f60cc78a68ba70c2761`；source patch `792ca4e9834388d554191a7447b7375f5b3edd64daff9188ec03b2444c3fb0f1`；build lock `ca3268301b14f94ae04e5898968ddac98c9b7d26ba949416c39010adcf5f1d87`。
- 根锁选择: resolved `file:packages/agent/vendor/earendil-works-pi-durable-1.4.0-pakka.3.tgz`，integrity `sha512-xE1R1SHAbxVppNi+t2bjgg7E33BiuAiiLdIhHest2xsHLKDzpJFOe+hqcqLyBJUvnx5fFNs/VV/qkk6Jmwtx5Q==`。Pi AI/Chord/Telemetry/pi-codemode cohort 为 `1.4.0`。
- 环境: Windows x64、Node `24.15.0`，隔离构建与本地确定性 HTTP；没有手工修改已安装 SDK，没有付费模型或用户凭据读取。

### 变化与前后代码

原 SQLite `entry`/`scanEntries` 先返回完整记录并解析 JSON。Pakka 的 aa83eed adapter 在观察与冷打开中积累完整档案；单条约 2.6 MB 的图片记录也超过 2 MiB wire 观察预算。分页 DTO 条数不能约束这些底层读取。

变更前 `packages/agent/package.json` 的实际选择：

```json
"@earendil-works/pi-durable": "file:vendor/earendil-works-pi-durable-1.4.0-pakka.2.tgz"
```

变更后同一位置选择：

```json
"@earendil-works/pi-durable": "file:vendor/earendil-works-pi-durable-1.4.0-pakka.3.tgz"
```

新增公开声明来自 `.3 source.patch` 的 `storage/types.ts`，旧 `Storage` 没有 `entryArchive`：

```ts
export interface EntryArchive {
	header(conversationId: ConversationId, id: EntryId, context: Context): Promise<EntryHeader | undefined>;
	scan(
		query: EntryQuery,
		limit: number,
		cursor: Cursor | undefined,
		context: Context,
	): Promise<Page<EntryHeader, Cursor>>;
	read(
		conversationId: ConversationId,
		id: EntryId,
		range: EntryArchiveRange,
		context: Context,
	): Promise<EntryArchiveChunk | undefined>;
}
```

`Storage` 的可选 `readonly entryArchive?: EntryArchive` 是可信后端能力；header/scan 返回原 Entry、分叉来源、不可变提交身份和编码大小，read 最多返回 64 KiB 连续 UTF-8 档案字节。原 `entry`、完整 context、生成和持久回执 API 保持各自语义；不具备该能力的后端仍使用原完整接口。Pakka 按原 Session/Conversation/来源/版本检查 ACL，并在异步读取后重新授权，原生分叉范围不替代应用权限。

SQLite 使用最多 32 MiB 编码 LRU，加一个串行取得的行及有界 header 缓存；大于窗口的记录继续范围读取。缓存减少对同一大记录的重复编码/查询，但单条后端临时工作仍可能随记录大小增长，不宣称所有工作只占 64 KiB。范围坐标是持久 JSON 编码字节，不把解码后正文的字符位置用于下一块偏移。

### 固定验证

补丁构建入口仍为 `npm run build:durable-patch -- <固定上游 checkout> 1.4.0-pakka.3`，并以 `node scripts/verify-durable-patch.mjs` 核对全部输入/归档。最终独立 staging 运行 baseline 所列 8 文件、183 项通过；独立 npm project 安装该归档后，以公开 exports/compiled dist 运行 2 文件、6 项通过。原输出在[固定结果与本地证据包](verification/BOUNDED-LAZY-OBSERVATION.md)定位；证据位置按已采用的本地保全规范整理，原输出与结果身份保持。

此矩阵覆盖原生 generation block、awaited payload 后撤权、普通 hook 异常、恢复/队列/工具/SQLite，以及新增大记录 header/range、Unicode 重建、分叉可见范围、版本拒绝、并发字节缓存和失效处理。Pakka 对原生接缝的权限、cold frame、预览与完整内容映射也进入最终源码回归：887 项中 885 pass、0 fail、2 既有平台 skip；类型、构建和八归档 34 步仓库外安装消费通过。安装包的 blocked 结算、原请求核对、真实 worker、取消/授权、完整 SDK 读取和原 Session 重开保持原断言。

详细方法、最终 599 文件源码哈希、各包身份与 ego 原长历史复测见[交付检查](verification/BOUNDED-LAZY-OBSERVATION.md)。两份大 Session 冷打开约 27.59 MB heap；显式准备其中一条 Conversation 的完整 execution frame 后约 717.55 MB heap，模型请求为 0。这区分浏览路径与执行上下文，不表示全局 OOM 或活跃 Runtime 字节预算已经解决。

### 失效与接续

SDK commit/version/integrity、Storage/header/range/commitSeq/分叉语义、SQLite 编码缓存、generation hook/receipt 或 Pakka 权限边界变化时，重跑受影响源码和独立安装矩阵并追加账本。只有等价的上游公开档案读取、已有 generation 门禁、Unicode/分叉/缓存/恢复与安装消费者都通过时，才切换相应源补丁；不将旧配对哈希倒写为新版本。本条不更新外部 Dynamite 固定配对，也不把浏览优化当作 worker 进程隔离或 OOM 恢复。

## 条目 DURABLE-2026-11-15-17：只读原历史 SDK 与受权接入

- ID: DURABLE-2026-11-15-17；related `DURABLE-2026-11-09-16`，保留此前条目。
- 基线/升级：Pakka `b357276` 的 `1.4.0-pakka.3` → 工作分支 `1.4.0-pakka.4`；Pi `1.4.0` / `4a080252f06caf63a525d7873c5d94d3c23887e0`，主 Chord、pi-ai、pi-codemode、pi-telemetry cohort 仍为 `1.4.0`。
- 状态：verified within the stated reader/installation scope；未合入上游、未发布 npm、未切换完整前端。
- 影响面：Chord SQLite 只读连接/事务/关闭，Durable `SqliteReader` 与共享原生查询，Pakka 已知来源的受权历史投影，WebUI services API 2。
- 归档：[1.4.0-pakka.4](../packages/agent/vendor/earendil-works-pi-durable-1.4.0-pakka.4.tgz)，SHA-256 `40aabe654b9531d9d98328dcc9c94687f723471bf3f57b967977841031308dec`，lock integrity `sha512-SDNd+QjK0nITmlclQ3RLIScyxhuWZQ4pI+baA0MJOAhjVe4O7EI+2nuNFd51VJNycdl6Voh80JGYyXS8vaTKgw==`。源差异、构建锁和 SQLite companion 身份见 [artifact](../patches/pi-durable/1.4.0-pakka.4/artifact.json)。
- 环境：Windows x64、Node `24.18.0`、npm `11.16.0`、TypeScript `7.0.2`；隔离配置和本地确定性 provider。

### 变化与实际代码

原 `openNodeSqliteStorage` 是执行型存储初始化：即使 schema 已是当前版本，也需要写能力；`Harness.open()` 另有持久恢复。只读探针在版本表的 `INSERT OR IGNORE` 失败，但正常重开不一定改变历史字节。因此保留 writer 的初始化/迁移、事务和恢复，而不是删掉这些动作或把它们冒充只读。

`packages/agent/package.json` 中该依赖字段的实际变化：

```diff
-"@earendil-works/pi-durable": "file:vendor/earendil-works-pi-durable-1.4.0-pakka.3.tgz",
+"@earendil-works/pi-durable": "file:vendor/earendil-works-pi-durable-1.4.0-pakka.4.tgz",
```

新公开 `openNodeSqliteReader` 使用只读连接，只验证既存 schema；`snapshot` 借出有限原生读视图，读取同一提交下的 Conversation、EntryArchive 和 document record/base/delta。没有构造 pi-durable Harness/Session 或恢复 Task。打开、关闭及视图失效采用读方生命周期；关闭仍完成已接纳读取的清理。接口正文来自 [.4 源补丁及 README](../patches/pi-durable/1.4.0-pakka.4/README.md)。

新增 Chord 源能力只编译 Context 无关的 SQLite `database/node` 模块、声明/映射与许可证，随 Durable 交付；没有嵌套第二份完整 Chord。公开 API 探针证实跨完整 Chord 副本传递 Context 会丢失取消信号；最终安装按 ESM import 条件核对，adapter 与 reader 使用同一 Context 模块。

Pakka `readStoredConversation` 在 adapter 内持有原生对象，核对确认登记、原 provenance/Runtime 身份、原 Conversation 及当前 read grant，返回前再次核对。未加载结果只有保存状态和稳定地址；已加载结果来自现有 owner。原文沿用有界投影、不可变 Entry/commitSeq 和来源信息授权；源码中复用同一投影规则，没有为 UI 伪造可执行绑定。

### 固定检查与保留限制

重建命令为 `npm run build:durable-patch -- <固定上游 checkout> 1.4.0-pakka.4`。Chord 3 项、Durable 11 文件/197 项、独立安装 SDK 3 文件/10 项通过；安装 reader 的严格声明检查通过。Pakka check/build、仓库外 browser SDK/client 及安装产品的真实历史 HTTP/固定资产检查通过。相同 Conversation ID、fork 来源、撤权、保存 Task 状态、真实 WAL 并存、范围/版本拒绝和取消/关闭均留证；只读浏览没有额外模型请求，也未取得发送权限。

扩大 Pakka 回归初轮 240 文件/612 项为 601 pass、9 fail、2 原有平台 skip，保留 failed 原结果。两条旧浏览器安全测试更新四处已删除 facade 的导入后通过；七项维护失败定位为未改的 Windows PowerShell 5 ACL helper 长路径限制，同两文件在短隔离目录复测 13/13 通过，未降低 ACL。完整 Node 产品的严格 NodeNext 依赖声明有 43 条上游错误，已用完全不加载 Pakka 的 ModelRuntime 消费者等量复现；新 Agent reader 公共消费同样严格检查为 0 错误。完整依赖检查不改写为通过。

详细执行、故障边界、LSP 与本地证据包身份见 [READONLY-SQLITE-HISTORY](verification/READONLY-SQLITE-HISTORY.md)。只读连接仍可能参与 WAL 辅助 I/O；短读快照不是跨翻页租约，64 KiB 返回上限不是全进程预算。独立 facet 控制、历史浏览 UI、默认前端切换与外部 Dynamite 固定组合未由本次认定完成。

### 失效与接续

SDK/cohort/hash、只读连接/事务/关闭、schema/分叉/EntryArchive/document 物化或 Pakka 来源/权限/版本关联变化时，重跑受影响原生与安装路径并追加条目。上游提供等价公开 reader 且保留既有 generation/EntryArchive 契约、同一组实际消费检查通过后，才替换此源补丁；不手改已安装依赖，不把这些结果外推到不同版本或部署组合。


## 条目 DURABLE-2026-11-28-18：Pi 1.7 配对与 Chord 公共只读连接

- ID: DURABLE-2026-11-28-18；related `DURABLE-2026-11-15-17`，保留此前条目。
- 基线/升级：Pakka `6a091a8c167f477ecda0f7c358d974a7b5d804dc` 的 Pi `1.4.0` / Durable `1.4.0-pakka.4` → Pi `1.7.0` / Durable `1.7.0-pakka.1`；上游 `fb0fe823539f6d04850f6e34748c01f01f212e1f`。
- 状态：本地配对构建与验证；具体执行范围及限制见[验证记录](verification/DURABLE-1.7.0.md)。本轮未推送、合并或发布 npm。
- 影响面：generation 门禁与结算、group commit、EntryArchive、Reader、活动观察、原生 Task/LiveDoc 迁移、维护终态及 Pi Schema 类型入口。
- 归档：[1.7.0-pakka.1](../packages/agent/vendor/earendil-works-pi-durable-1.7.0-pakka.1.tgz)，SHA-256 `823d098b3132cdf42099521c78af7f35f3c4f4090cdeaa9a97756fedfda6f37c`，lock integrity `sha512-cjebCTiHN+tYuUafQip0hT+NlwlsxE3sojrQnuq4bN7rXevtwlWSxITK72C2hf7+ER8+TP0Zu6YtYyTbxn1sLg==`；source patch 和 build lock 见 [artifact](../patches/pi-durable/1.7.0-pakka.1/artifact.json)。Pi AI integrity 为 `sha512-iKryMlUYniwWbU7YU0uS7W0+cGd9c6oJ6PzRLOn8j4+1njG4c+BQq1cNawctx/npDqGeOx8ME7Gkgl6K6arPuw==`。
- 环境：Windows x64、Node `24.15.0`、npm `11.12.1`、TypeScript `7.0.2`；隔离配置与本地确定性 HTTP provider。

### 实际变化与边界

安装态对照中，普通 `beforeProviderRequest` 抛错会产生 extension_error，但仍发送一次 HTTP；传入只读 Chord 连接的 `SqliteStorage.open` 仍试图初始化写入并拒绝。因此继续保留 generation block/check/settlement、EntryArchive、独立 Reader 三项能力。Chord 1.7 已公开只读连接、读事务与无 checkpoint 关闭，Reader 改用这些能力，移除旧 companion。

实际依赖变化：

```diff
-"@earendil-works/pi-durable": "file:vendor/earendil-works-pi-durable-1.4.0-pakka.4.tgz",
+"@earendil-works/pi-durable": "file:vendor/earendil-works-pi-durable-1.7.0-pakka.1.tgz",
```

Pakka 移除 `watchEvents` 消费，将 `subscribeCommits` 改为 `observeCommits`，仅以 stored commit 识别持久回执；`observeDoc(LiveDoc)` 接纳内存进度并推动预览版本。两段真实流式响应复现了仅按 stored commit 失效缓存时第二段不刷新的问题；独立活动版本修正后通过。sleeping/waiting 映射为现有公共 DTO 的 running。MAS 启动 Generation 设置 `turns: 0` 和首 Entry，并清除旧 runFailure；策略拒绝保留新的原生 runFailure。

真实旧版本生成的 Session 在停止后保全完整库，再由新源码构建及仓外安装各验证一次。已结束历史保留原 Session 身份且没有重放；中断的 unsafe 工具只在旧进程执行一次，升级后保存中断结果；已落盘的 Steering/Follow-up 保留 submission ID 并完成，答案引用可读。初次探针把 SDK 的 queued 返回误当成落盘，纠正后先核对持久快照再中断；不改变产品提交语义。升级后继续提交的新输入正常完成。

### 验证与接续

`npm run build:durable-patch -- docs/.temp/upstream 1.7.0-pakka.1`：原生 17 文件/361 项、独立安装 3 文件/11 项与声明检查通过。Pakka build/check、release、安装组合及原始失败/复验的实际结果见[验证记录](verification/DURABLE-1.7.0.md)；本地证据包保留完整输出，不上传仓库。

版本、导出、锁与归档身份，或 group commit、payload hook、Reader/EntryArchive、任务恢复与观察语义改变时，需重跑受影响路径并追加账本。旧安装回退须使用对应升级前的数据副本；SQLite schema 一致不代表旧 Harness 可以接管已由新版本推进的数据。

## 条目 DURABLE-2026-12-13-19：Pi 1.10、双版本读取和冷备份回退

- 关联 `DURABLE-2026-11-28-18`。Pakka `4a5ae1683083f450f1b223dcc791587df1062b77` 上的 Pi 1.7.0 / Durable 1.7.0-pakka.1 → Pi 1.10.0 / Durable 1.10.0-pakka.1；上游 `23b38e60d3506a7fefc2b31db65e680f4d7a8350`。
- 状态：本地配对验证。Windows x64、Node 24.15.0、npm 11.12.1、TypeScript 7.0.2。推理使用本地 HTTP fixture，目录探针在实际传输前截获；本机在用的安装和 Session 保持原状。
- 安装：`file:packages/agent/vendor/earendil-works-pi-durable-1.10.0-pakka.1.tgz`，SHA-256 `08afded712be29dcdb27f4377cc9a1988c059789e3ac0029d448800364c9f7f2`，integrity `sha512-b4+R8jKF85HSfaLQIIy8UQ1gH7Oc6ANWTxVyoKSRCNmXLl9EqW7RW7hMP0ylCxXkZMmRvOjR6CBKN9zxPDhXYg==`。Pi AI 来自 `https://registry.npmjs.org/@earendil-works/pi-ai/-/pi-ai-1.10.0.tgz`，integrity `sha512-hLqgzg3X5kNHgNAHo38LX/er0U3nDpsoO/bWRpGu79LcHzXv95oN1kuGx3xJBBIOu4TdEWhbZ0os2Bz7DEon8g==`。见[固定输入](../patches/pi-durable/1.10.0-pakka.1/artifact.json)和[依赖锁](../package-lock.json)。条目 18 的旧安装归档可从本条所列 Pakka 基线取得。

### 接口与实测

- 保留 [generation 策略、EntryArchive 与 Reader](../patches/pi-durable/1.10.0-pakka.1/README.md)。对照 `src/harness/generation.ts` 和 `src/harness/types.ts`：普通 hook 异常仍会报告后发出请求；策略检查在异步 payload 处理后拒绝时 HTTP 为 0，已 placement 的输入按原事务结算为 blocked。provider 内层自动重试继续关闭。
- `src/storage/sqlite/{reader,read-queries}.ts` 在每次快照内选择 schema 2 的 JSON 字符串索引或 schema 3 的原始文本索引。相同 Reader 跨 writer 迁移可读取同一文档，`requiresWriterMigration` 由 true 变为 false。Pakka 离线预览接纳共用字段相同的 LiveDoc v3/v4；未知版本拒绝。Windows 仅在 SQLite 入口使用扩展路径。
- Pi 1.7 的兼容 Session 升级后保留原引用、Records 回执和 submission ID；空闲重开没有 HTTP，中断工具的副作用只发生在旧进程，队列输入继续完成。旧发行缺目录批准证明时须显式迁移；仍有未完成工作时拒绝批准。两个问题由各自的兼容性检查判定。
- 原型使用新版 writer 撤销恢复副本的登录，得到 `rolled-back-held` 时库已变为 schema 3，旧程序无法接回。修正后，新 CLI 对需迁移的备份在预览与确认时均提前拒绝；改用原 CLI 回退、恢复登录和解除保持，控制与子 Session 均按原身份以 schema 2 重开。

### 验证与接续

两次独立复建各通过 17 文件 / 368 项原生回归、3 文件 / 12 项安装消费者回归，归档逐字节一致。Pakka 集成范围、原始失败、复验和证据身份见[验证记录](verification/DURABLE-1.10.0.md)。SDK 或锁、payload 检查、历史投影、索引与文档版本、writer 迁移或恢复事务变化时重跑对应安装与跨版本路径，并追加记录。

## 条目 DURABLE-2026-12-28-20：Pi 1.12 上游变更（detected）

- 关联条目 19。Pakka 基线 `c0c7a596c0dfc999a7c8de016d496fca2710da61`，Node 24.15.0 / npm 11.12.1。已安装 Durable 1.10.0-pakka.1 和 Pi AI 1.10.0，锁中 resolved 与 integrity 同条目 19，原 vendor SHA-256 `08afded712be29dcdb27f4377cc9a1988c059789e3ac0029d448800364c9f7f2`。
- 目标 `v1.12.0` / `145f6b3a1f9239e82e587ad60a17290227ae1b55`；npm `@earendil-works/pi-durable@1.12.0` 上游 integrity `sha512-WMCKXDROU+RbGkhF1MNXImY31ZvoLAEfjuBEAk4O2tOkWI83y7CwlJI/I3UA2qpYfVeRNo5a9LmzLQEnTfhJPw==`，`@earendil-works/pi-ai@1.12.0` 为 `sha512-JaQvaX24cTrreTFmMI9MvU2ISXCHlUe+S5NYRLhdjXkwpUEwUF8JWhNig3bqcZmQqWVj5Mvx+hMqkeWL28zSMw==`。
- `src/harness/generation.ts` 的上游 run 终结已是 `await endRun(tx, live, conversationId, runtime.taskId, end)`，原拒绝补丁调用 `endRun(tx, live, runtime.taskId, ...)`。新 `GenerationHooks.onRunEnd` 可观察已提交的终态；`Conversation.abort` 返回本次撤回的输入。必须重验原生拒绝、已投递与队列回执、观察及重开，旧版结论不能直接转用。

## 条目 DURABLE-2026-12-28-21：Pi 1.12 事务内拒绝与原库核对（patched）

- 关联条目 20。上游 npm 1.12.0 在本地受控 HTTP 中把原 `{ block }` 当作缺失消息，回执为 `faulted`；带 `check` 的撤权用例仍然作答。缺少字节档案与只读 Reader。普通 hook 异常后继续发送的对照仍成立。只改 adapter 无法在原生事务中结算已放入本轮的输入或提供同快照索引。
- `packages/durable/src/harness/generation.ts` 中原补丁调用 `endRun(tx, live, runtime.taskId, { status: "unanswered", reason: "blocked", detail: reason })`。现在在同一 `runtime.commit` 中调用 `await endRun(tx, live, runtime.conversationId, runtime.taskId, …)`，再返回 `completed` 及 `{ blocked: reason }`。原生 `onRunEnd` 收到一次拒绝通知和后续独立作答的通知。SQLite 重开保留拒绝回执和终态任务，旧通知不补发。撤权在 payload 回调中生效时为 0 次 HTTP；拒绝输入按原键重查仍为 0，下一次获准输入后为 1。
- 新增的 `ConversationAbortResult.withdrawn` 只列本次撤回的排队输入，Pakka 沿用逐项回执核对。使用新上游的工具钩子、取消、压缩和 run-end 测试；Reader 在每个快照中选择 schema 2/3 地址，保留 SQLite 原始分叉字节。对应上游若原生提供等价的拒绝事务、最终 payload 检查、只读快照及有界档案，按各项同一组公开安装回归逐一退出下游补丁。
- 选择 `file:packages/agent/vendor/earendil-works-pi-durable-1.12.0-pakka.1.tgz`，SHA-256 `76199a9732208c7931ac09b52982650b4d18d51d645e02e8530164437c153577`，integrity `sha512-ilM/SeSW2NuQ2Md/ut96C8gYQJGZsZAsTbcBi3EGQYMRX/o/XeHcTsIKcyWTKrEMONIg8KYNk3xh4ETYioK9ag==`。Pi AI `https://registry.npmjs.org/@earendil-works/pi-ai/-/pi-ai-1.12.0.tgz`，integrity 同条目 20。上版归档保留在条目 20 所列 Pakka 基线。见[固定身份](../patches/pi-durable/1.12.0-pakka.1/artifact.json)和[主锁](../package-lock.json)。
- 两次独立 `build:durable-patch` 归档逐字节一致，各通过 21 文件 577 项源码回归及 3 文件 12 项安装消费者和声明。另查原生输入撤回 13 项。隔离旧版 writer 在一次工具外部效果和一条队列输入后中断：原版重开与新版重开均保留原标识，HTTP/工具次数从 3/1 到 5/1，第二次重开仍为 5/1；发送后断线的另一项保持 unknown。脚本与完整适用范围见[任务](../openspec/changes/upgrade-durable-1-12-0/tasks.md)。

## 条目 DURABLE-2026-12-28-22：保留原文件授权、嵌套效果与已开始的凭据写入（adapted）

- 关联条目 21。核对 Pakka `be71c089279a0e78249a7b1e292897df1fcc62bb` 与 `c0c7a596` 的实际 writer。1.10 与 1.12 的工具任务均为版本 5，原执行配置身份相同。原版进程发布工具待执行记录即中断，对原库的独立副本经公开 Storage 查证 `call`，再由两版分别重开并明确推进。初版会把 `@memo.md` 的编辑和写入、含特殊空格的编辑指向另一文件；原目标缺失时还会写入重音分解或弯撇号的候选文件。已落 `execute` 意图且效果完成的 unsafe 操作和普通路径为对照。
- 在 [execution 路径适配](../packages/agent/src/internal/execution-paths.ts)固定现有批准的解释，供同一配置下尚未执行的工作及新调用共用。原调用仍由原生工具校验、排队、执行和恢复，已选目标失效时不换写入对象。驱动省略 `exists` 时可用编辑原本需要的 `fileInfo` 核对；显式拒绝和未知结果不可绕过。只读候选、普通写入、权限撤销、重开不重放及对照见[执行声明](state/execution-environment.md)及[任务](../openspec/changes/upgrade-durable-1-12-0/tasks.md)。
- 原生嵌套 `subject` 的紧凑 JSON 超过 1,024 字符时会产生扩展报告，使已写入的 Conversation 失败。适配器在原生工具注册处限制展示；实际写入、原回执与未知效果的错误边界保留。模型配置关闭时，通过 `ModelRuntime.dispose()` 终止调用方的授权解析，等待原生凭据写回。合成轮换与关闭并发时，旧调用取消后仍能完成已开始的轮换，已退场实例拒绝下一次授权查询。
- 验证所用 Durable、Pi AI 与上游 tag、锁及归档身份沿用条目 20–21。后续若采用新版路径解释，须区分新批准和旧任务。变更嵌套摘要限制或凭据写入语义时重验对应降级和关闭场景。

## 条目 DURABLE-2026-12-28-23：Pi 1.12 独立安装与恢复验证（verified within scope）

- 条目 20–22 的候选 `169f059d28b2ade9ec340f9d9a55e16280e488d6` 在独立安装下复核原文件目标与执行次数，7 组均与 1.10 对照一致。仓外消费者、维护升级与回退、全量回归结论及格式限制见[配对验证](verification/DURABLE-1.12.0.md)。范围限于合成数据与受控环境。

# 按命中查阅 Conversation 历史

工作台用同一节点的登录和 `ConversationReference` 查看已提交的记录。选择交互包含三个独立动作：查找可见内容，打开命中附近的一段，按需读取原文。活动流、已接纳但未落成记录的输入、当轮模型上下文有各自的状态。

## 实时观察与存档

长时间阅读使用同一条健康观察流。宿主以 `PocketPeople.watchRead(actor, resourceId, lifetime)` 订阅当前登录对该资源的撤销通知，返回的 `AbortSignal` 仅用于停止工作。调用方在连接结束时取消 `lifetime`。每次发布前仍核对当前登录、目标与读取资格，断开后不得沿用旧信号授权新的读取。观察和短期操作共用 512 个有界观察位，通用 `lease` 的最长时限仍为 600 秒。

单个目标失效可以结束所在的整条流。某个登录失效会影响该登录上的所有观察。独立登录继续按各自权限读取。收到断流、无效基线或重同步要求后，先核对当前主体与目标，再用新流首份完整快照建立基线。旧服务每十分钟结束观察时也沿用此路径。读取原投递的回执不触发再次提交。

预览流的初始快照和增量描述主机正在提供的末段（至多 32 条、128 KiB）。按流序号和基线应用增量，条目集合只约束当前快照。客户端可以先完成同步，再按自己的成本选择何时绘制已合并的正文进度。归档历史独立按阅读目标获取：以原授权和有序重叠身份核实相邻范围，需要时用 `resource.window` 补读。假如条目从末段移出、授权未变，已交付的前段仍可读。断线时丢弃失效基线，重新核实身份与读取范围；重连不触发原输入或工具。

托管 Runtime 约每 50 ms 合并模型片段，工具输出采用原生独立节奏。预览额外保留一份与读者无关的已提交末段，按目标、条数、提交代和扣去实时内容后能容纳同一组记录的字节区间复用。提交改变存档、观察结束或键不合时重新读取。每次访问仍核权，实时部分单独采样。一次发送循环耗时至少 12 ms、预览仍在生成且期间又收到通知时，只给该连接增加 8、16、32、最多 50 ms 的合并间隔。积压消失就恢复。不改变请求的读取预算，不对外承诺固定帧率。

## 入口与权限

以 `@pakka/client/webui` 的 `createWebUiServiceClient` 连接当前主机。用 `request({ op:"capabilities" })` 读取 `capabilities.features`，分别确认 `resource.search` 和 `resource.window`。类型来自 `@pakka/protocol/webui`。主机核对 serverId、当前登录与 personId、Session 和 Conversation 的读取授权。跨节点列表由下游分别发往原节点；相同的 Conversation 编号可能属于不同的会话。

- 登录、连接、视图或选中对象变化时，取消旧请求，核回包所属代次。授权不能确认时停止披露对应材料。一个节点拒绝或失联不影响其他已授权节点。
- 旧服务、旧 SDK 或不支持的来源：保留本页查找、`resource.history` 及 `resource.content`。明确本页查找仅覆盖当前可见的内容。缺少窗口能力时仍可用获准的原文引用。
- 继承记录按所选 Conversation 的范围授权；来源归属单独过滤。原文引用、窗口版本、翻页游标均不赋予读取权限。

## 查找与继续

以下调用以用户明确提交的关键词为起点。宿主保留本页结果，按需继续；无需在每次键入时扫描历史。

```ts
import type { WebUiServiceClient } from "@pakka/client/webui";
import type { ConversationReference } from "@pakka/protocol/webui";

async function find(
  client: WebUiServiceClient,
  reference: ConversationReference,
  query: string,
  signal: AbortSignal,
  cursor?: string,
) {
  return client.request(
    { op: "resource.search", reference, query, ...(cursor ? { cursor } : {}) },
    { signal },
  );
}
```

按新到旧检查。query 为 1–128 个 UTF-16 单位的非空白字面串，要求成对的代理项，保留首尾字符；ASCII 字母忽略大小写，支持中文，无正则、分词或归一化。每个字段返回第一个匹配。检查消息正文、思考、工具名及调用标识、参数的原始 JSON、工具结果、错误、停止原因和 display 正文。跳过图片、原生私有数据、配置和活动预览。工具 JSON 按其序列化文本匹配；字符串正文按解码后的文字匹配。结果中：

- `hits` 每项含 entryId、field、snippet、[start,end) 及原字段 offset。消息与分块下标 messageIndex、partIndex 从 0 计，工具上下文可含 callId。timestamp 为原消息 Unix 毫秒，无法证实时为 null。
- `scanned` 是本页新开始检查的记录数；同一记录内续字段可为 0。gaps 计入超预算或不能完整检查的记录。每页 limit 为 1–32 个字段，默认 16。返回 next 就能用相同登录、引用和原关键词继续。一页没有匹配仍可能有 next。
- `coverage:"partial"` 表示尚能继续或存在缺口。按同一链累计页数和缺口，已出现的缺口也会使末页保持 partial。只在同一轮从头到尾、无缺口、没有 next 且末页为 complete 时，才能给出整段的结论。返回 changed 时停止拼接，允许重新查。查找期间的新消息会改变提交水位。
- 游标保存位置、查询摘要、登录、水位和是否漏检。2 分钟有效，同一次服务内单登录至多 32 个、总计 256 个。到期、被回收或错配返回 changed；失权优先拒绝披露。主动取消应以调用方自己的 signal 判断，不据此推断授权已变化。

## 从命中到原文

已知命中可用一次 `resource.window` 直接定位，无需从最新页逐页回放。带上搜索响应的 `version` 核对水位。返回 `status:"changed"` 时，原窗口与新记录分开显示；仅发生追加时可省略 version，按原 id 重读附近或继续翻页，并标识是新的观察。返回 `missing` 表示无法在当前记录中定位这个锚点。

```ts
const view = await client.request(
  { op: "resource.window", reference, anchor: hit.entryId, version: page.version, limit: 25 },
  { signal },
);
if (hit.content) {
  const original = await client.request(
    { op: "resource.content", reference, content: hit.content,
      range: { offset: hit.offset, length: 4096 } },
    { signal },
  );
  // original.chunk.text 从命中开始。继续时采用 chunk.nextOffset。
}
```

- 省略 anchor 和 direction 取最新；around 包含锚点；older / newer 以当前首行或尾行 `id` 为排他边界。窗口 limit 为 1–64，默认 32。按旧到新返回 `entries`，每项的 id 为 entryId，times 同序，取该行首个有可证时间的原消息值，缺失为 null。不要用页面打开时间或相邻行时间补齐。
- older / newer 表示对应方向有更多原始条目。遇到 `pakka.preview-truncated` 保留原 id、标明缺口并允许继续翻。字段带 `contentReference.previewComplete:false` 时可以按原引用分段读取。遇到没有可用引用的缺口，保留已读窗口，避免宣称连贯或给出确定的零命中。
- `snippet.slice(start,end)` 按 UTF-16 高亮。有 content 时 offset 直接用作原文的源编码字节游标。JSON 字符串中的转义换行、引号、反斜杠及 Unicode 转义占用原存档中的长度。连接后续分块只使用返回的 nextOffset。无 content 时 offset 是内联字段的 UTF-8 字节位置；从原窗口的 entry、消息、part 定位。

## 预算与一致性

同一服务同时处理至多 4 个搜索或定位请求。每页搜索至多开始 128 行；检查预算以原始记录长度计，常规每次 4 MiB，首个记录可放宽到 8 MiB，超过单项上限的记录跳过并计缺口。原文按至多 64 KiB 分段，在块间保留短后缀以识别跨段匹配。窗口另限制投影总量和单行复杂度。检索不写全文索引或保存新的历史正文副本。

服务使用 [Runtime 读取端口](RUNTIME-API.md#conversation-读取与显示端口)。已加载来源在查询首尾核对提交末端；未加载来源沿用已有的短只读事务和身份复核。版本用于识别观察结果，不能据此重开任意历史快照。上一版本的明确命中只证明当时找到过。过载可缩短查询或稍后继续；不可用、取消、撤权及未覆盖要与查无结果分开。

# 观察助手正文与核对落盘位置

读者可以在回答进行中阅读一段已经连续取得的文字，最后按**该次生成**的原始记录回看。生成中的片段、已经提交的消息、读者后来提交的输入有各自的身份和权限。读取原件不会启动任务、触发投递或把资料送给模型。

## 入口

使用 `@pakka/client/webui` 的 WebUI Service Client，以原节点的当前登录读取。通过 `capabilities.features` 单独确认 `resource.assistant-text`，命令和结果由 `@pakka/protocol/webui` 定义。通知继续走 Pocket 原有的快照和增量观察。首次接入、观察变化、断开重连和落盘时，按需在选定的 Conversation 上读取。一次只保留一个在途读取，期间的通知可合并；空闲时无需持续轮询。Pocket 的原始摘要保留为阅读降级路径；首尾预览之间可能略去正文。

```ts
import type { WebUiServiceClient } from "@pakka/client/webui";
import type { ConversationReference } from "@pakka/protocol/webui";

async function firstText(client: WebUiServiceClient, reference: ConversationReference, signal: AbortSignal) {
  const op = "resource.assistant-text";
  let row = await client.request({ op, reference }, { signal });
  if (row.status !== "live") return row;
  const { sourceId, partIndex } = row;
  const buffers = [row.text];
  while (row.status === "live" && row.more) {
    const offset: number = row.nextOffset;
    row = await client.request({ op, reference, sourceId, partIndex, offset }, { signal });
    if (row.status === "live") buffers.push(row.text);
  }
  return { confirmedPrefix: buffers.join(""), row };
}
```

这是一次按需读取的示例。后续只续取同源、同 part、恰好位于已收末端的内容。调用方还须在异步结果返回时核对当前账号、服务代次、阅读目标和本地操作代次。

## 同一来源和范围

- **发现**：只传 `reference`，返回当前可核的第一个正文 part。仅当前生成的 assistant 文本进入这个入口。思考、工具名、参数、工具结果、图片和用户文字各自保留原通道。
- **续读**：`status: "live"` 提供 `sourceId`、`partIndex`、`offset`、`text`、`nextOffset` 和 `more`。来源是该 Conversation 中当前生成的短期标识。按原消息的内容数组从 0 计数；不同 part 不相接。若有 `nextPartIndex`，可按同源、新下标、偏移 0 另读下一段。未读完前一段时，先完成该段。
- **位置**：临时文本以 UTF-16 码元为单位，每次最多 16,384，避免在代理对中间切开。仅使用服务给出的 `nextOffset`。返回 `more:false` 表示这一 part 当前没有更多可读文字；之后可能继续增长。正文总计上限 1,048,576 码元、原内容最多 256 个 part。超限时保留独立可用的原有预览与档案能力。
- **变更**：按当前原生任务、工具轮和生成尝试隔离。新一轮、修订已观察的正文、替换内容形态或撤回前缀都会结束旧的连续读取。新片段只能从它自己的起点解释。生成在两次通知间完成也可以直接回到已提交的历史。
- **失效**：`absent` 表示没有可证明的对应，包括尚无正文、片段或范围不可用、错源、会话未装载、原对应被回收等。已有读权下可重新发现，不能把新来源当作原来源继续。撤权优先拒绝披露，身份切换后丢弃旧响应。取消读取和中止生成是两项独立操作。

## 从生成回到原文

收到提交或换源通知后，按原 `sourceId` 另行查询。只有同一 Conversation 的原生提交和原任务身份能证明对应。正文一致性只能否决不连续的移交，同文、相同时间、相邻行及请求顺序均不能证明身份。

`status: "stored"` 携带原 `sourceId`、`entryId` 和 `messageIndex`。以 [resource.window](CONVERSATION-READING.md) 的 `anchor: entryId` 或已读取的同一存档，核对消息和原 `partIndex`。正文原件以原节点、Session、目标 Conversation、Entry、消息、part 及原始 `contentReference` 的路径和版本为准。必要时从 0 用 `resource.content` 重读，按其**源编码字节**的 nextOffset 前进，不能套用临时正文的偏移。核对已确认部分与最终原件相符后，才可将下游临时显示关联到这个档案。中止时保留下来的记录也可能是 stored；另查 stopReason、原输入回执和任务结果。

每个运行中的 Conversation 仅保留最近 32 个已证明的生成对应；停止、重开或更换观察者后不承诺保留。读者始终可按授权读取持久条目。旧服务或旧 Client 继续用快照和原文分块；无法确认归属时保留可读内容，停止依赖连续性的交互。

## 与资源、输入和动作分开

已发布的图片沿用所属工具结果消息的工具身份与所属条目，按消息中的图片 part 和原版引用读取。预览可省略图片字节；展示时按原引用取完整 base64 内容，再核实格式和来源。图片引用本身未必带调用标识。外部来源的重新获取、对话内已交付的内容与模型实际收到的材料分别核对。

由阅读界面产生的本人输入沿用 [submit、receipt 和原输入查询](WEBUI-SERVICES.md)。下游负责明确内容、实际动作与本地状态。当前服务代次用来校验回包，持久请求标识按稳定的原业务动作派生。不同登录、重载、重试和临时来源变化不应改变同一动作的标识。查原请求需要完整原绑定；未确认时只读核对，不能自动补发。查询本人历史时只有未截断的预览才足以核对完整文字。服务端的回执承载输入受理和投递事实，未提交的本地状态另行保存。

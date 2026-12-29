# 固定材料的交付与核对

[WebUI 与扩展](../state/webui.md) · [装配、接续与联机](MOD-FOUNDATION.md) · [形成记录](../changes/mod-materials.md)

## 谁能发起

来源界面提供选中的 PNG 局部或一段文本、定位范围、资源名和版次。可信宿主从当前 API 2 分面取得 extension 和实际 generation，从已登录节点取得 serverId、actorId 与原 Conversation。由宿主展示目的地、选择范围、版本、说明和交付方式。普通框选只在本地进行；**publish 将字节传到指定主机**，须先取得用户对这次传输的明确同意。来源不需要操控登录、读接收方草稿或发起本人消息。

先查 WebUI capabilities 的 `materialApi:1`；节点 ping 的 `protocol.materialApi` 为 1。再查 `@pakka/client/extensions` 的 `createExtensionClient(...).materials`。旧 Client、旧主机、不兼容来源或未确认授权：保留本地编辑、普通扩展操作及可核对的原接收记录，停止受影响的交付。能力声明说明接口可用，权限由服务端逐次检查。

## 一次交付

类型见 [Protocol](../../packages/protocol/src/material.ts) 和 [Client](../../packages/client/src/materials.ts)。扩展服务路径沿用 `/pakka-webui/extensions/rpc`，按当前绑定传输；无新凭据。示例中 ui 是目标上当前可用的 webui 发布记录；`decision` 只在用户确认后产生，`stillCurrent` 和 `accept` 由接收域实现。

```ts
const source = {
  extension: ui.manifest.id, generation: ui.generation,
  resource: "sheet-3", revision: "selection-18",
  region: { x: 304, y: 48, width: 480, height: 168 },
};
const previous = await materials.head({ target, source }, { signal });
// 这里才展示本地预览，决定是否送到此主机并交付为独立副本。
const decision = await confirmTransfer({ target, source, mode: "snapshot", bytes, note });
if (decision && stillCurrent(decision)) {
  // 调用前保存本次 requestId 和目标；丢失结果时仅 lookup。
  const handle = await materials.publish({
    target, source, previous, requestId, bytes, note,
    mode: "snapshot", mediaType: "image/png",
  }, { signal });
  const copy = await materials.read(handle, { signal });
  await materials.check(handle, { signal });
  if (stillCurrent(decision)) await accept({ handoffId, handle, copy });
}
```

- `head` 只传原目标、扩展、代与资源名。即使暂无版本也返回一次不透明条件。关联原登录、本人、服务、目标和来源，用同一份条件提交。服务端按资源顺序登记，成功时清掉同一资源的竞争条件。过期或竞争失利时，回原选择重新预览；不能补取最新条件自动提交旧决定。
- `publish` 登记一个限时读对象，输入的 requestId 属于这次登记。精确重复可查回原句柄，不能续期或替换当前版本。同号更换意图被拒。新版本登记停止原版本的读取。原本已经保存的独立副本按接收域授权管理。
- `lookup({target, requestId})` 只核原发布；与 `check(handle)` 的当前可读结论独立。引用失效后，查询仍可返回原有描述和失效的句柄，不能据此续读。无响应、查询被拒或已超出保留范围都不等于未曾登记。原接收回执以接收域的 handoffId 核对；原发布、接收、移除和本人输入各有身份。
- `read` 先核整份句柄，再分段取字节，校验偏移、总长和 SHA-256，交付前再次核对。传入 AbortSignal 可取消等待。直接使用 `chunk(handle, {offset, length})` 时以字节计，跟随 nextOffset，null 表示结束；调用者有同样的整体验证义务。不能展示拼接中的结果、混合不同版本或用旧缓存填失效的引用。
- `revoke({target,id})` 撤回指定来源句柄的读取。关掉来源窗口不自动撤回已接收的引用。停用或换代、授权失效、换登录、重启或超时，原引用拒绝读取。受权接收的 snapshot 可独立保存；reference 仅保存句柄和获准的说明，每次展示用原身份重新取。新授权须重新确认。

## 两端最后一道检查

服务端按完整 `key / profile / sessionId / conversationId / incarnation`、当前人及登录、服务、分面发布代及其必需依赖、目标 read 与 send 权逐次裁定。读发布记录与撤回原句柄要求原身份和读取权限，无需恢复来源。应用不应把临时条件、授权或字节放进持久回执。服务只能核对收到的部分，作者负责只裁出所声明的局部并对每次内容、范围或说明变更换版；宿主确认登录、代际、来源和选择仍为当次决定。

接收域在实际写入前复核当前目标、视图、授权、原草稿与修订，并将接收和回执置于同一事务。服务端最后一次核对与接收域事务有各自的生效点；如操作已失联，仅按原交接身份查询。已移除与曾接收可以同时成立。取得材料、接收和撤回都不会提交本人输入、执行工具或触发模型。持有副本不代表已获准发送。 原生输入仍按现有文字契约工作；若用户想只发文字，须保留草稿供其明确决定。

## 撤权之后，哪些动作还能继续

| 要做的事 | 此刻按什么条件判断 |
| --- | --- |
| 证明原发布发生过 | 原登录、原服务、原目标及当前读权仍有效时，在查询保留期内用原 requestId 核对。回显受当前披露权限制，换人、换登录、失权或目标重建后不披露。 |
| 凭引用取图，或接着读下一段 | 每次向来源取用都查当前授权。到期或撤回后停止新读，放弃未完成的拼接；预览缓存不能补作交付。 |
| 使用已接收的独立副本 | 由接收域按当时的主体、目标和用途裁定。仅进入草稿或排队不表示已发。 |
| 继续原对话 | 图片经授权发出并进入该对话后，按当前对话权限和有效上下文管理。同一授权范围内重开、随历史重传或继承原前缀，无需逐轮向来源再申请。若需重新取图、换接收方或扩大用途，按新的动作核权。 |

例如，工具曾获准读取一个选区，结果已交给模型。来源随即撤权。下一轮在原对话中投影先前的工具结果，仍可能包含那张图；再次调用该工具向来源取同图则应被拒。区分这两次取用要查实际调用和历史来源，单比图片摘要无法判定。若要排除后续上下文中的内容，需另行编辑上下文并核对实际投影和可继承的前缀。撤回来源不能收回已交付的字节。

## 容量和失效

- 单件 1–196,608 字节；分段 1–32,768 字节。文本为严格 UTF-8，不携带 region。PNG 为 8 位 RGB/RGBA、非隔行、单幅、最多 256 块；允许 IDAT 前的 pHYs、sRGB、gAMA、cHRM，校验块长度、CRC、展开预算和行边界。region 须与宽高相同，单边 1–4096，总像素至多 1,048,576，原点坐标 0–1,000,000。
- resource、revision、requestId 取 1–128 个 ASCII 字母、数字或 `_.:-`；note 至多 512 个 UTF-16 单位。每登录保留至多 16 个条件、16 件活动材料与 2 MiB，服务总计 64 个条件、64 件与 8 MiB；同登录过量的旧条件先失效。发布条件与读取最长各 10 分钟，受登录期限和当前权限约束。查询元数据按登记后 30 分钟清理，单登录 256 条、服务 1,024 条。全部限本次服务运行期；重启不恢复旧票，重新打开草稿的事实由接收方保存。
- 明确拒绝时，FORBIDDEN 表示当前材料、主体、范围或代无法使用；CONFLICT 表示条件失效、同号不符或额度不足；INVALID_REQUEST 表示输入不合约；UNSUPPORTED 表示服务未装配。解码或传输可能在取得服务端结论前失败。只依据已证明的结果显示状态，失联不重发。

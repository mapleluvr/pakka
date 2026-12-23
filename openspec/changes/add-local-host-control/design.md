# Design

## 私密监听器与路由

沿用 `127.0.0.1:0`、精确 Host、私有权限的 `pair-control/active.json` 与每次启动随机 43 字符密钥。所有路由先拒绝 Origin、Cookie、Authorization、Forwarded、X-Forwarded-* 和 Sec-Fetch-*，再以恒时比较验证 `X-Pakka-Pair-Control`；安全拒绝统一 403。认证后的未知方法、路径、查询参数或未注入停止回调返回 404。已有 pair-codes 的发行、限额与 owner 授权保持原契约。

状态请求正文须为空。停止请求允许空正文或空 JSON 对象，流式读取最多 64 字节；超限返回 413，其他无效正文返回 400。公开监听器不发布这些控制操作。

## 身份、就绪与停止

HTTP 装配从真实 node identity、listener 与 `runtime.view().sessionId` 生成状态 DTO。launcher 向 bootstrap 注入 `onLocalStop` 和 `isLocalReady`，后者在 owner 文件、ready launcher-state.json、launch.json 和 maintenance-target.json 全部完成持久化后置真；此前状态为 503 OPENING。

停止接纳后状态保持 stopping。响应 end 的完成回调将唯一停止触发排入 microtask，再调用既有 stopSignal.request，复用 app.close 和 ownedModels.close 的正常退出顺序。多次停止仅触发一次；回调失败仍保持 stopping，输出不含秘密的未确认警告。HTTP 200 表示请求接纳，宿主继续以实际进程退出确认关闭。

## 接口核对决定

Lane 1/2 协调确认复用现有控制头与 403，避免下游出现两套凭据名。真实产品入口为 `apps/cli/src/main.ts --no-open`，初始目录通过 cwd 传递；`apps/webui/src/main.ts` 继续接受其既有显式配置契约。源码实际选项类型为 `PocketProductOptions`，对应初稿所称 StartPocketOptions。

## 验证边界

纯控制回调覆盖未就绪、精确状态、停止幂等、响应完成后直接关闭所有 socket、身份/浏览器/代理头拒绝、有限正文及路由。HTTP 装配覆盖真实节点与 Session 身份及可选钩子。后台子进程 stdin 设为 ignore，以真实控制文件轮询，状态首次 200 即核对全部启动文件并兑换配对凭据；HTTP 停止后核对退出 0、控制文件移除和同 Session 重开。控制文件首次创建期间的空/部分 JSON 只在有界启动轮询中重试。

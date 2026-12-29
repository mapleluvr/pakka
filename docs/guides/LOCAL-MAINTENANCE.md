# 本机恢复、备份与升级

本指南针对 `pakka` 启动器管理的原工作区。命令在本机执行，需要原数据的文件权限；它们不是远程管理员接口。维护前正常停止相关 Pakka 进程及外部数据写入。活跃 writer 不会被强制抢占。

`PAKKA_HOME` 选择原产品定位，默认 `~/.pakka`。命令先预览；只有传入原 Session ID 的 `--confirm` 才执行变更。定位不完整时可以明确 `--data-dir <原目录>`，不能以猜测的新目录代替。可信宿主模块不会因维护命令被执行。

## 目标主机管理接入

由目标 OS 管理者在原 HOME 登记；先正常停止 Runtime，使用支持 host-management 的可信 CLI。准备私密 `host-enrollment.json`：

```json
{
  "cli": "D:/trusted/pakka/node_modules/@pakka/cli/dist/main.js",
  "endpoint": "https://host.example:9443/host-management",
  "listenHost": "0.0.0.0",
  "cert": "D:/private/host-leaf.pem",
  "key": "D:/private/host-key.pem",
  "releases": ["D:/approved/release.json"]
}
```

证书须为有效叶证书，SAN 匹配管理地址，私钥由目标 OS 保护。发行清单与全部归档先经独立来源/哈希核对；管理客户端只选择这里批准的发行身份。登记采用原 HOME 的维护目标与原 Session：

```powershell
$env:PAKKA_HOME = 'D:/original/pakka-home'
pakka host-management enroll D:/private/host-enrollment.json --confirm <原Session>
pakka host-management serve
```

`serve` 是前台独立管理进程；由运维者安排其保活。随后正常启动原 Runtime 并在 GUI 登录/配对，从 Fleet「版本与运行」接入管理，核对 OS 确认中的地址、Session 与证书。业务 Runtime 停止后仍通过此通道核对原操作、启动与更新。登录撤销/过期后需重新取得有效登录；其他独立有效登录继续可用。

运行中的实例先用登记的 CLI 检查固定发行。若需本机审批或发现无法重开的对象，保留原服务。管理端 `not-activated` 表示已确认本次没有切换。按 `next` 提示回到目标机检查配置与批准；若服务已停止，可另行请求启动。管理端不代为批准。不能识别此结果的客户端可能仍显示待核对，须按原 request ID 查管理回执，再单独核对主机运行状态。

网络响应中断时保留原 request ID 并查询。已接纳更新可在管理进程退出后继续；管理进程重开后据原维护 journal 收口。未知或检查失败时保持原门禁，勿删除 authority、journal 或换 ID 重做。`host-management/` 位于业务备份之外，恢复旧业务备份须保留其当前撤销记录。

## 恢复登录

PowerShell 示例：

```powershell
$target = pakka recover login | ConvertFrom-Json
$issued = pakka recover login --confirm $target.sessionId | ConvertFrom-Json
pakka --login-file $issued.file
```

启动器为实际监听地址生成私密浏览器链接并打开浏览器；加 `--no-open` 可只交付文件。令牌不通过终端、shell 参数或通用日志交付。文件与备份需要按凭据资料保护。

已接入主机管理时，离线恢复同时撤销旧 owner 登录的派生维护权；新登录只在业务提交成功后发布。restore/rollback 同时撤销独立 authority 中当前登录（含备份之后签发者），保留原 Session 与当前撤销记录。中断后核对原 recovery ID；若业务回执存在但 authority 发布未完成，凭据保持拒绝，由 OS 操作者明确核对后另行发行，不能通过重建 authority 修复。

凭据 10 分钟有效、只能兑换一次。发行撤销原 owner 的旧登录，但不变更其余人员角色或业务历史。过期后明确新发行；同 recovery ID 只核对原结果，不续期。

需要在失败后精确核对时，先指定并记下操作 ID：

```powershell
$id = [guid]::NewGuid().ToString()
pakka recover login --confirm $target.sessionId --recovery-id $id
# 响应或文件交付不确定：仍使用上面的原 ID
pakka recover login --confirm $target.sessionId --recovery-id $id
```

预备凭据、认证回执与发布文件分阶段核对；未确认结果时不要直接换 ID 重做。

## 启动中断时，先确认哪一步没有完成

在「本机实例托管」刷新目标实例。日志可能包含多次启动，以当前状态和最近一次启动为准。已在运行时选择「连接并接管」；仅登录失效时重新授权，无需停机。停止结果未知时先核对原终端和实例状态。

| 最近一次启动的提示 | 下一步 |
| --- | --- |
| 端口被占用 | 核对原实例是否仍在运行；若是其他程序占用，正常停止占用方或调整配置中的 `transport.port`。 |
| 配置文件缺失、格式无效 | 恢复原配置或修正指出的配置；文件移动后用 `pakka --config <新路径>` 指定。 |
| 工作区或运行配置与原批准不符 | 恢复上次可用的工作目录、配置与发行；有意改变批准范围时先备份并核对离线迁移。 |
| 原数据库缺失、目录不可读 | 核对磁盘挂载、数据路径和原系统用户权限。保留现有文件，必要时从已验证的原备份恢复。 |
| 维护或恢复待核对 | 沿原操作 ID 继续核对维护或恢复停机。 |
| 原进程已退出，仍有写入占用 | 按下节核对这一份 Session；其他故障无需执行释放。 |

## 异常退出后的占用

writer 是某份 Session 数据库的独占写入者。在原系统账户、原 `PAKKA_HOME` 使用同一发行。PowerShell 先只读预览：

```powershell
$w = pakka recover writer | ConvertFrom-Json
$w | Select-Object sessionId, storageDir, pid, writerState, relatedSessions, relatedIncomplete
```

核对目标目录和 Session ID。若 `writerState` 为 `active`，进程号仍在用，可能已被其他程序复用。刷新「本机实例托管」：原实例运行中就连接；已停止时可用 `Get-Process -Id $w.pid` 查看同号程序，等它正常退出后重新预览。请勿按号结束程序或手动删除占用文件。

状态为 `unknown` 时核对账户和权限。旧版预览缺少状态或摘要时停止此流程，须独立确认原进程已退出并原样保全占用文件。

确认是本次中断的原记录、`writerState` 为 `exited` 且决定释放后，单独执行：

```powershell
if ($w.writerState -ne 'exited' -or !$w.confirmDigest) { throw '请重新核对原占用' }
pakka recover writer --session $w.sessionId --confirm $w.sessionId --expect-claim $w.confirmDigest
```

成功返回 `released` 和原记录私密副本 `preservedClaim`。若状态有变或输出中断，重新预览，勿直接重放确认。对 `relatedSessions` 中要恢复的每份会话，用 `$w = pakka recover writer --session <ID> | ConvertFrom-Json` 单独预览、核对、确认；相同进程号不证明属于同一次中断。`relatedIncomplete` 为真时另行检查其余会话。完成后在 GUI 选择「启动并连接」或运行 `pakka`，核对原会话和中断任务的实际结果。

`pakka --recover` 只重开原存储，不能替代上述占用核对，也不重放未确认的工作。

## 冷备份

```text
pakka backup --out <新的私密备份目录>
pakka backup --out <同一目录> --confirm <原 Session ID>
pakka backup --from <已发布备份目录>
```

目标必须不存在且位于所有纳管存储根之外，不覆盖/合并已有目录。失败的 `.partial` 材料保留待查，不算成功备份。

备份包括控制 Session、登记的子 Session、根内服务存储与纳管文件。独立 broker/Compresser 等存储根须由可信宿主在 `dataDir/maintenance-stores.json` 声明：

```json
{ "schema": 1, "roots": ["/absolute/other-owned-storage-root"] }
```

各根不能重叠，声明域须存在并可核对。应在停服前由宿主保存声明，不能把未声明的外部服务默认为已备份。外部项目 cwd、Pi 的 models/auth 配置及宿主模块由清单注明在范围外，需要另行一致保全。启动定位 `PAKKA_HOME/launch.json`、`maintenance-target.json`（存在时）及外部宿主配置也须另行保全；本入口依赖原产品定位，不提供整个 `PAKKA_HOME` 丢失后的自动重建。

`manifest.json` 记录程序/格式身份与纳管域，`files.jsonl` 逐文件记录大小与 SHA-256。源数据库按 SQLite 一致快照复制，文件流式处理。正常备份不包含临时 writer claim；已有文件校验通过后才发布最终目录。哈希只能核对字节，不能证明来源可信；首版不提供备份加密。

## 原位置恢复

```text
pakka restore --from <备份目录>
pakka restore --from <同一备份目录> --confirm <原 Session ID>
```

流程为：验证备份 → 原样保全当前数据 → 隔离验证 → 按原操作日志发布 → 保持停机。

当前数据库损坏或缺失时仍可恢复已验证备份。保全副本明确标注为原始字节资料，不冒充健康备份；原目录的停写状态仍须可确认。原 Session/Conversation 身份不变。跨机器搬迁或改变存储位置不属于此入口。

记下恢复回执中的 `restoreId`，后续 `--resume` 必须使用这个值。同一备份的普通恢复与升级回退使用各自的恢复记录。不要从备份 ID 推算恢复 ID；原有恢复的回执继续使用其原 ID。

发生发布中断时，重跑原 `restore --from` 命令；不要删除门禁、临时目录或操作记录。普通启动在目录缺失窗口也会拒绝，不会补建空工作区。

恢复撤销备份中的旧登录和待兑换邀请。先重新发行登录凭据，再查看执行恢复预览：

```text
pakka recover login --confirm <原 Session ID>
pakka restore --resume <restore ID>
```

预览给出各域未完成任务/输入数量、有限样本及工作集指纹。必须先独立核对备份之后可能已经发生的外部效果。没有待处理工作时，显式确认即可：

```text
pakka restore --resume <restore ID> --confirm <原 Session ID>
```

若有未完成工作，再带上刚预览的精确指纹：

```text
pakka restore --resume <restore ID> --confirm <原 Session ID> --review-work <精确指纹>
pakka --login-file <刚发行的私密 credential.json>
```

确认记录被持久保存，工作集变化时拒绝旧指纹。解除停机不等于重置原生任务、补发旧请求或证明未知效果不存在。样本截断时需继续独立检查相关任务及外部系统，不能把截断当作已完整核对。

## 固定版本升级与回退

可信构建方先完成标准构建，再运行 `npm run pack:release -- <新的发行目录>` 生成 7 个 Pakka 核心包及 `release.json`；发行清单固定各包版本、长度、哈希和维护协议。操作者须独立确认来源，不能仅因哈希匹配就信任陌生程序。

```text
pakka upgrade --to <本地 release.json>
pakka upgrade --preflight <同一 release.json> --release-id <上一步 releaseId>
```

先保留可单独调用的升级前 CLI 和原安装，记下原 Session ID 与 `PAKKA_HOME`。核对可信来源、七个核心包和可选归档的身份。首条命令只验清单和字节；若返回中没有 `reopenProtocol: 1`，先准备带有该能力的独立 CLI，沿用原 `PAKKA_HOME` 运行以上命令。不要用旧升级器直接确认。第二条命令按固定 ID 在独立目录执行标准 npm 安装（禁用安装脚本、保留锁文件），由候选读取原配置与所有登记的 Session。此时可以保持主机运行。单独运行 `pakka recover profiles` 只检查当前程序的装配。

检查 `profiles.sessions` 中每个原 Session 的工作目录、Profile 变化和未完成工作。先处理以下阻断原因：

- `blockedConversations[].reason`：`model` 检查保存的 Provider 和模型（同名模型换端点也会改变身份）；`directory` 恢复原 Conversation 工作目录或在原程序显式改选；`unverified` 回原程序核对原记录。批准新权限不会重写这些绑定。
- 子 Session 的 `directoryIdentity: "unverified"`：核对初始目录、原登记与原目录根；当前对话目录不能证明创建时的位置。仍可在原版本使用可用的其他会话。
- `profiles.backupReader: "unverified"`：实际备份由发起升级的 CLI 完成。沿用旧入口连续升级时，即使候选能读取现有库，也可能缺少备份执行器的证明。保留原服务，在目标机核对 `profiles.next` 给出的候选入口与固定包来源，使用相同 `PAKKA_HOME`，通过 `node <已核验的候选入口> upgrade ...` 重新预检和确认。保留原程序供回退。

阻断原因解除后重新预检，再按 `profiles.status` 选择操作：

- `compatible`：可按原批准重开。正常停止主机，执行下方第一条命令。
- `approval-required`：逐项核对 `previous` 与 `proposed` 中的目录、模型来源、工具、Facet、上下文来源和执行策略。旧库标记 `legacyUnprovable` 时，原摘要无法证明原有授权；按整份新权限核对。端点只显示 origin 和摘要，核对完整目标与辅助推理策略须查本机受信配置。确认接受后正常停止主机，**只执行第二条**，使用本次返回的 `profiles.binding`。无法确认时保留原版本。
- `blocked` 或预检报错：在原程序处理未完成工作或不再可用的模型绑定，检查原目录、登记和配置；模块配置交回原宿主核对。修正后重新预检。

```text
pakka upgrade --to <同一 release.json> --release-id <releaseId> --confirm <原 Session ID>
pakka upgrade --to <同一 release.json> --release-id <releaseId> --confirm <原 Session ID> --approve-profiles <profiles.binding>
```

返回 `not-activated`（退出码 2）时本次未切换，按新预检结果核对；不要重放旧批准。进入维护后建立冷备份，在一致副本上检查所有声明的存储域。仅在复核通过后写入需要迁移的批准，再检查一次，成功才发布 `PAKKA_HOME/active-release.json`。离线检查不运行模型、工具、任务或可信宿主模块，不能证明在线账号可用。若结果未知，用 `pakka upgrade --status <releaseId>` 查询；若为 `failed-held`，保持停机，使用与升级前备份兼容的原程序按原 release ID 回退。

若旧升级器曾在备份阶段因读取格式失败而留下维护门，先用原 release ID 查询 `upgrade --status`。仅在确认原进程退出、仍为同次 `installed`、原选择与存储未变且没有无法解释的工作时，才由兼容 CLI 沿用原 HOME、同一清单和 release ID 重新预检、核对后继续该次升级。保全先前的备份和未完成材料。无法确认来源、阶段、存储或操作归属时，保持停机核对；不要删除门或创建替代库。

### 从 Pi 1.7 升到 1.10 后如何回退

1. 停止新主机，查回原升级的 release ID 和冷备份位置。保留升级后产生的工作；回退会恢复到升级前的数据时间点。
2. **使用升级前的 CLI**，指向原 `PAKKA_HOME`。Pi 1.10 可以只读浏览旧库；首次实际写入（包括确认批准）可能将 SQLite schema 2 升至 3。旧 CLI 只能接回原格式副本。若提示当前 CLI 将升级备份中的某个 Session，请换回旧入口，保留冷备份和原操作记录。
3. 先预览，再确认。恢复登录和解除保持也使用同一旧 CLI，按上文的恢复步骤复核待处理工作。

```text
pakka upgrade --rollback <原 release ID>
pakka upgrade --rollback <原 release ID> --confirm <原 Session ID>
```

回退先保全升级后的数据，再恢复该升级自己的备份。交接前核对各恢复域和原程序的可读性。普通恢复的成功回执不能用于交还程序；若历史记录用途不明或原程序无法读取，保留当前选择、数据和停机记录，核对原恢复与对应程序，勿用旧命令绕过。完成切换后按回退返回的 `restoreId` 进入恢复停机流程。需重新登录并显式核对执行。重复已完成回退只查询原回执，不再覆盖之后的新工作。旧备份、原归档、保全目录与操作日志不会被自动删除。

## 故障处理边界

- writer、权限、身份或字节校验不明时停止，不使用强制清锁或新数据库继续。
- 凭据发行中断按原 recovery ID 核对；恢复/升级发布中断按原操作续完。
- 可独立核对的死亡 login/backup 维护门有 `pakka recover maintenance` 预览，确认值是该门的 nonce，不是 Session ID。restore/upgrade 的门只能由原操作核对，不接受通用清除。
- 不跟随检测到的 symlink/junction 递归复制；Windows ACL 和 POSIX 私密权限都属于交付检查。
- 数据恢复与外部效果恢复分开：备份不是撤销已发送邮件、文件修改或第三方请求的机制。

预期与 API 见[维护声明](../state/local-maintenance.md)、[Runtime API](../reference/RUNTIME-API.md#离线存储维护)。固定候选的检查范围由验证记录描述，不把同版本演练外推为任意版本升级保证。

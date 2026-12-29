# Conversation 用量与插件安装验证

日期：2026-11-29。候选为 `pakka/conversation-usage` 未提交工作树，基线 `88f12e1`；配对 WebUI 基线 `23b5f8b` 与 Dynamite 基线 `1d4d27c` 的本轮工作树。Node 24.15.0 / Windows。

- 三仓构建和类型检查通过；Dynamite 全量 423/423。Pakka 定向七文件通过，覆盖调用数据、运行时初始化、配置、推理与插件权限。
- 仓外安装版实际本地 provider 六次调用，报告 14070 tokens、15.7% 加权缓存读取比例、USD 0.0129。范围联动、调用过滤、固定原文定位通过。
- Dynamite 配置保存、版本冲突/原请求、顺序应用、History Book 启用/暂停/关闭、原 Session 重开与拒绝保存后继续编辑通过；重开后新增请求 0。320px/390px 无横向溢出，保存栏可见。
- 备份新增 schema 2 真实子 Session 回归：修复前在登记版本检查失败，修复后通过，并保留子 Session 缺失拒绝。原测试文件另三项通过。第一次 runner 内存门禁阻止启动，不计产品失败。
- 最终安装包 `usage-release-5`，release ID `b18fb2548edfed1ad91184a6abc3e202735c08b79a4fe20ef74f693a7802c0ff`。8 包 1183 文件逐项匹配；8854 的 716 项资源与安装 manifest 一致。原两个数据域 healthy，pendingTasks / queuedInputs 均为 0。

首次 Dynamite 全量 420/421 的缺请求原因为 Fetch 禁止临时 provider 所用端口；修正选端口后重跑全量通过。升级先被只接受 schema 1 的维护备份拒绝，随后用修复后的维护代码接续原操作，再切换到含修复的最终包；无删除占用或替换 Session。

范围：用量显示主 Conversation 已持久保存的响应。独立压缩/记史调用、旧耗时与压缩应用事件不从主响应伪造。Pakka 未选择完整 release 集。认证浏览器验收使用隔离 localhost；8854 当前验收浏览器未登录，原入口验证涵盖启动与 HTTP 资源，未签发或撤销登录。

本地证据包：`dynamite-usage-evidence.zip`，1,524,930 bytes；SHA-256 `4a1213943bb03ce9b5340bece075410af85f853706232d67031bf96c1f030b97`。仅在工作区 `.backups/2026-11-29-dynamite-usage/` 保留，未上传。

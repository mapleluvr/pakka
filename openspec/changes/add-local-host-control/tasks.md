# Tasks

- [x] 核对指定工作树、分支与基线，首先执行 npm ci。
- [x] 协调确认沿用 X-Pakka-Pair-Control/403；使用真实 CLI --no-open 与 cwd。
- [x] 先添加回归并确认缺少状态/停止路由的失败，再实现 DTO、安全路由、有限正文和停止顺序。
- [x] 将可选 readiness/stop 钩子贯穿 HTTP、bootstrap 和 launcher；启动文件落盘后 ready。
- [x] 完成 build、check、check:boundaries 和指定 WebUI/受影响 CLI、runner 测试。
- [x] 复读完整差异、检查 diff 与交付清单、本地保留证据；提交范围仅包含本切片，不推送。

## 测试分类

`apps/webui/test/local-control.test.ts` 保持 heavy，加入 affected maintenance，现有 webui/protocol/runtime/release 范围按目录已包含。四项独立故障边界为控制门禁/请求边界、真实 HTTP 身份与可选回调、完成响应后立即关闭 socket、真实 stdin EOF 后台进程配对/停止/重开。未加入 core；后台进程、ACL、真实 Runtime/SQLite 的资源成本由重型串行池承担。

选择指定 gui-remote、main、local-control 三文件，另加 launcher 保护已有 pakka pair、owner 权限、重开、控制 stdin 与恢复行为，runner 保护测试范围选择。无需浏览器或模型调用；所有测试通过仓库隔离 HOME/Pi/TEMP runner 执行。

## 执行证据

基线 `1c2d68b5ea6ed297200052dec36699bf34680eb4`，Windows、Node v24.15.0、npm 11.12.1。首轮控制单位回归获得 403/空正文而非预期状态及停止响应。后台回归修正首次控制文件写入期间的部分 JSON 轮询及 Windows 启动等待后，在旧编译产物上明确失败于 `403 !== 200`。实际产物不为测试放宽权限或更换入口。

最终指定 WebUI 三文件 9/9 通过（gui-remote 3、local-control 4、main 2），launcher 12/12、runner 2/2 通过；无 skip/cancel。中间一次公共 POST 负向断言缺 Origin，命中已有 403 而非路由 404；补齐同源请求头后重新通过三个指定文件。build、check（含全仓测试与公开 consumer 类型检查）、check:boundaries 均退出 0；边界扫描 7 packages / 1226 resolved edges / 8 dynamic loaders。OpenSpec strict、改动源码格式及 diff 检查通过。

本地证据包 `docs/.temp/lane1-evidence-20261203.zip`，34675 字节，SHA-256 `80389feecc49ae5919a192279442629a9c4bcdf50a86d2704d44c3c1ef6773ee`。仅含命令、TAP、摘要与源码哈希，不含数据库或控制秘密；未上传。完整路径位于指定 worktree 内，保留供独立复核。

工具边界：LSP 对新 GUI exports 保留两项过期诊断；已核对生成声明及 node_modules junction，并以新的 tsc build/check 通过为编译证据。额外扫描中的公开 ping CORS 与既有 TLS public test key 分别由原接口回归及 fixture README 核对；未改动 TLS 材料。扫描器超时不视为完整安全审计通过。独立 reviewer 的验收由协调者执行。

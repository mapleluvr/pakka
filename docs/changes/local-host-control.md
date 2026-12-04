# 本机宿主控制

后台 `pakka --no-open` 需要独立于 stdin 生命周期的本机状态与正常停止入口。通过现有私密回环配对监听器扩展两个有界控制操作，供持有本机控制文件的可信宿主使用。

形成记录：[proposal](../../openspec/changes/add-local-host-control/proposal.md)、[design](../../openspec/changes/add-local-host-control/design.md)、[tasks](../../openspec/changes/add-local-host-control/tasks.md)；全部 delta：[pakka-webui](../../openspec/changes/add-local-host-control/specs/pakka-webui/spec.md)。当前声明：[WebUI 启动与停止](../state/webui.md#默认启动与停止)；已有产品启动场景：[pakka-webui](../../openspec/changes/enable-product-runtime-and-launcher/specs/pakka-webui/spec.md)；相关主规范：[authenticated-mas-apps](../../openspec/specs/authenticated-mas-apps/spec.md)。

2026-12-03 Lane 1 接口核对采用既有 `X-Pakka-Pair-Control` 和统一 403 安全拒绝。启动回归使用产品 `apps/cli/src/main.ts --no-open` 与指定 cwd，保持 `apps/webui/src/main.ts` 的显式配置入口。两项决定由协调者确认，取代本地初稿中的新头名、401 和 positional workspace 参数。

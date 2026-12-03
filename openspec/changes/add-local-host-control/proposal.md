# 本机宿主控制

## Why

可信桌面宿主需要从私密本机记录识别已运行的后台 Pakka，并正常停止它。依赖 stdin EOF 不能同时满足后台运行与独立宿主控制；配对监听器发布时也可能早于首次 owner 文件和启动定位落盘。

## What Changes

- 在现有私密回环监听器加入状态和停止操作，复用 `X-Pakka-Pair-Control` 与统一 403 安全门禁。
- 增加公开 GUI DTO，沿 HTTP、bootstrap、launcher 接线可选就绪/停止钩子。
- 仅在启动文件持久化完成后发布 ready；停止响应完成后幂等触发正常资源关闭。
- 以单位边界测试与真实后台 daemon 的配对、停止及原 Session 重开验证。

## Impact

范围为 `packages/protocol/src/gui.ts`、`apps/webui` 本机控制与测试、测试选择和对应文档。`pakka pair`、显式配置 WebUI 入口、Session 存储所有权沿既有契约。桌面宿主实现由下游独立负责。

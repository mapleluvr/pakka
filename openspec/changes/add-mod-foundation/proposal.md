# 受信组合与存量工作接续

## Why
用户更换本地 Extension 组合和来访设备时，需要延续原 Conversation 的数据与操作身份。普通资源设置归产品宿主，现有 Extension Action 版本也没有表达来访者的协议选择。

## What Changes
- 选择固定来源和独立描述，按实际分面校验依赖、装配与使用范围。
- 在原 Session 存储中同写状态、实际要求和原回执。明确授权时争取已退出的 writer；恢复前复核。
- 来访端按原目标校对，服务端应用到相同效果的全部入口。保留旧业务和原请求查询。

## Impact
涉及 Agent、WebUI Node 装配、Protocol、Client 和 CLI。公共 Manifest 及原 RPC 仍可用。无自动安装、跨机器接管、通用迁移或任意代码隔离。
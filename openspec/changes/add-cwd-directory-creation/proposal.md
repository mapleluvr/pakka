# cwd 选择器创建主机目录

## Why

GUI 能浏览并选取现有 cwd，但缺少在目标 Pakka 主机创建项目目录的公开操作；远程连接时使用客户端本地目录对话框不能满足该需求。

## What Changes

增加 `creation.directory.create`（创建表单）及 `directory.create`（既有 Conversation）操作。共享目录服务按当前模式、创建/配置权限和启动时固定 roots 创建单个子目录。客户端核对完整目标身份，GUI 负责名称输入、结果反馈和进入新目录。

## Impact

涉及 protocol/client、server 目录服务、WebUI HTTP/Session 创建服务。GUI 在独立仓库消费固定包。保留 Session 身份、cwd 保存和文件访问授权契约。

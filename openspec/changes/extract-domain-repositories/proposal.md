# 领域仓库迁出

Memo、RSI、MAS DevPack 已具备领域服务边界，但仍依赖 workspace、私有测试 fixture 和宿主专属配置，无法独立安装与演进。将实现、领域测试与文档迁到各自仓库，使 Pakka 通过固定发行包消费。MAS 核心留在 monorepo，领域插件消费公开 API。

同时退出旧 Board UI，保留独立的 Backend 资源、原 Conversation 与请求核对。通用 worker contribution 补齐必要装配缺口。新的图形界面、包管理平台和真实模型试验不在范围内。

用户允许先创建 private repos，完成迁移、验证与清理后置 public。公开前以实际安装产物与完整变更内容确认范围。

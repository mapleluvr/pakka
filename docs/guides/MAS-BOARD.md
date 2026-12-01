# MAS Board 弃用与成员接续

旧 Board 页面、team 命令和 member sheet 已退出当前 DevPack 安装包。历史实现与使用说明保存在 [迁移前固定版本](https://github.com/mapleluvr/pakka/blob/cb6756395062f2ed095f75297757146f9f1f4814/docs/guides/MAS-BOARD.md)。

原成员的 Conversation、历史、输入回执和配置继续通过独立 DevPack 的 Backend/Conversation source 提供。按原 Session 与 namespace 装配服务即可接续，不重新创建成员或重发输入。工具、Telegraph 与资源服务见 [MAS DevPack API](https://github.com/mapleluvr/pakka-mas-devpack/blob/pakka/extract-domain/docs/reference/MAS-DEVPack-API.md)。

[迁移与断线范围](../changes/domain-repositories.md)记录当前交付；新的 MAS 可视化属于后续插件设计。

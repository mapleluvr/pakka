# 迁移设计

产品构建从 product/vendor 读取三个固定输入，frontend pairing 与扩展清单在 product 根；npm lock 指向新 SDK 位置。构建校验仍在解包前执行。

Memo 保存 Book 来源、授权、检索和 Patchouli 消费用例及 runner；Dynamite 保存独立 Book 安装用例。相同公共 fixture 在消费者边界分别维护，避免跨仓私有导入。现行产品 Dynamite executable/CLI/撤权/压缩用例接入 smoke:package。

历史 JSON、许可证原样移动到 docs/archive/integrations；超期二进制与旧执行脚本通过固定 Git commit 恢复。迁移前逐文件保全，恢复索引单独记录。文档链接改为新导航，历史结果、源路径和 SHA 保持原意。

验证先断开旧目录，再进行标准安装、全仓构建/类型检查、仓外安装和包字节对比。页面资源和领域算法未改变时不重做 UI 设计验收。本轮页面归档保持原字节；安装检查修正了 server 的 Dynamite optional peer 版本。8854 已采用另一工作树更新的 UI 制品，本次仅更新工程装配和 PR，保留该较新现场版本。后续产品组合上线按本机固定版本维护流程处理。

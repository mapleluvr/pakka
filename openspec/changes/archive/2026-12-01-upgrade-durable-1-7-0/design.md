# 适配边界

Durable 源补丁继续拥有 generation 的 block/check/settlement、原 Entry 字节档案与独立 Reader。Chord 只负责通用 SQLite 连接、事务和关闭；Pakka 持有原 Session、授权、预算与业务 DTO。

提交观察使用 `observeCommits`，回执只采信 stored commit。活动指示使用 `observeDoc(LiveDoc)`，接纳 deferred progress，并以所属 Conversation 的活动版本驱动预览刷新，避免 cold Conversation 加载完整历史。流式对照复现了仅跟随 stored commit 时缓存保留旧文本，修正使第二段文本在 flush 前可见。观察获取前后的 race 由同步回调更新优先于初始值处理；reload/dispose 解除旧订阅。原生 sleeping/waiting 工具映射为现有 DTO 的 running，表示调用仍在进行。

Pi Schema 类型从 `@earendil-works/pi-schema` 的公开入口消费；维护关闭读取新的 `kind` 终态。MAS 显式启动 Generation 时设置 `run.turns` 与首 Entry，并清理上次 runFailure。

旧 Session 由新版本原生 migrate 接续。已完成输入不重放；中断工具遵守原生 replay 规则，排队输入按原身份处理。旧安装与升级前完整数据构成回退配对。SQLite schema 相同不构成数据降级保证。

测试夹具的直接 Storage 写入使用一批提交和真实 stored acknowledgement；拒绝不能被测试 helper 当成成功。版本固定的历史测试仍保留历史值。

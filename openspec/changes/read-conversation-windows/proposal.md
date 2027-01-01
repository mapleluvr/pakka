# Change: 定位原记录和检索可见历史

## Why

resource.history 以已知下一页首行为排他边界向前读取，无法从一个命中直接取其附近或反向翻页。resource.content 适合核对已知正文，不能发现截断预览以外的词。把每一条正文传回客户端再找会重复读取整段历史。

## What Changes

- 在同一只读历史边界提供原生前后窗口、可证时间和有界搜索，命中可定位原分段引用。
- 单独发现能力；不可用时仍可检索当前页和按原权限看正文。
- 让实时观察与终端保留的历史范围独立。持续生成时减少重复投影，连接积压时合并可替代的提示，沿用原快照、增量与档案接口。

## Impact

- Affected specs: conversation-reading
- Affected code: Agent、WebUI、Protocol、Client。现有授权不变，无写入、新索引库或模型调用。

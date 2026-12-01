# History Book 消费验证

本目录验证 Memo 作为 Dynamite Book 的消费者：来源版本、读权与异步发布、分页身份、检索标题、Patchouli 保存与重开。通过公开包安装运行，不读取上游私有实现。

从 Pakka 根执行 `npm run smoke:history -- --agent <agent.tgz> --dynamite <dynamite.tgz>`。runner 位于 ../../scripts/history-smoke.mjs，显式打包当前 Memo/MAS 后安装至仓外隔离 profile；本地确定性 HTTP 替代用户模型。

这是 specialized/heavy 安装检查，不纳入轻型源码池。无 Memo 的独立 Book 场景由 pakka-dynamite/tests/installed 维护。

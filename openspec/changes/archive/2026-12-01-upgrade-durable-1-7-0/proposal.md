# Pi Durable 1.7.0 配对升级

用户要求评估并批准构建 Pi Durable 1.7.0 补丁。1.4 补丁无法直接套用，原生普通 hook 异常仍允许发送请求，writer Storage 初始化也仍需要写权限，因此迁移现有三项通用能力。

采用 `1.7.0-pakka.1`，固定 Pi 1.7 cohort，并以 Chord 公共只读 API 替代 SQLite companion。Pakka 消费新的观察、任务、Schema 与存储接口。升级需保留拒绝、回执、队列、撤权和原 Session 身份；旧版数据通过实际旧安装生成并验证接续。

本轮授权覆盖本地构建与配对验证。推送、合并、远端发布各按 Git 工作流独立处理。

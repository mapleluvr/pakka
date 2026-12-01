# 紧凑对话目录配对验证

日期：2026-11-30；Windows、Node 24。Pakka基线 `88f12e10ffa3589a086c7471c84e866776c79ce5` 加当前累计工作树。本轮静态产物 SHA-256 为 `f44ab2b2505670a17c54cd4a945802488c1e79a98286b3ed7eb3ddc590126ad0`，WebUI 构建输入 SHA-256 为 `0c340f0b271965812a17a8a58a5277f2d6c7cb7bc4c88d7016233c6d1445664f`。原配对记录与中间归档保全于工作区 `.backups/2026-11-30-webui-pr-preparation/intermediate/p/integrations/webui/`；最终累计交付见 [PLUGIN-UI](PLUGIN-UI.md)。本轮目录功能沿既有服务，后端采用更新的默认应用。

两仓构建和类型检查通过。仓库外标准安装并用默认前端启动：8个包、14,681个归档文件全部与安装字节一致，716项资源的HTTP响应全部匹配。安装态浏览器覆盖创建、移动、归档、筛选、分组恢复、同名辨识与丢响应后同请求核对；桌面和390/320px通过。

原生升级 release ID `442a8da3869fed2417469612c0f0379d8def5194e44edc6152687f1a6b6bc2b3` 完成备份与离线健康检查，两个原数据域healthy且无pendingTasks/queuedInputs。8854沿原Session和登录正常重开，安装文件与716项线上资源再次全部匹配。没有发送模型输入或更改真实模型账户。

本轮未重跑完整后端回归；UI修正前的布局失败及浏览器脚本缩放问题保留在本地原始证据。证据包 `evidence.zip`（852,516字节）SHA-256：

`d12903db3a1b6f6a9bddf382eeb7be08f4de8881a38f474c247083652c64acd8`

本地位置：工作区 `.backups/2026-11-30-workspace-directory/`。未提交或上传原始证据。

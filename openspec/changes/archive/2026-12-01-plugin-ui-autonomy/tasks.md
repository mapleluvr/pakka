# 执行任务

- [x] 协议 API 2 与 v1 可读、有限声明校验。
- [x] SDK entry/resident/custom/location 与发布生命周期。
- [x] 菜单、搜索入口、统一插件元信息与能力管理。
- [x] Dynamite 在自身包中登记对话入口。
- [x] protocol light 和 UI 公共生命周期定向回归；类型/构建。
- [x] 最终候选仓库外安装、桌面/手机/短窗口、原控制核对与清理。
- [x] 固定发行、本机 8854 原生升级与资源核验。
- [x] 原 NN 跨 Session 读取修复：Dynamite 两个服务入口采用 people.resourceId(target)，真实授权回归及安装包复验。

2026-11-30 结果：Dynamite 424/424、定向 6/6、安装包跨 Session 1/1；8 包 14,681 安装文件与 716 线上资源一致。原登录的 NN 配置读取成功，保留原 Session 与凭据。候选、限制和本地证据见 [验证记录](../../../docs/verification/PLUGIN-UI.md)。未提交或推送。

测试分类：extension-ui 为 protocol light；extension-facets/contract/client 为现有影响域；UI host 回归仅固定公共驻留/入口与失效契约。DOM/CSS、拖动与来源切换用安装态实屏检查。真实付费模型与真实凭据写入均不在验证流程。

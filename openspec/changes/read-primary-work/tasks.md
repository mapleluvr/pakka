## 1. 本人原输入与主工作
- [x] 1.1 先验多 Session 丢回执、换绑定、重开与只读授权，对照伪造页和非本人输入。
- [x] 1.2 协议、客户端、工作区与服务接入；既有 Session owner 核对，白名单与分页有界。
- [x] 1.3 补核工具、混合输入、未关联、撤权和失效游标；交接本地 SDK 与验证依据。

测试分层：沿用 webui-services（light，校验网络边界）、pocket-workspace-recovery、input-recovery（heavy，真实 Pi、SQLite 与回环），以及 stored-history 与 remote（heavy，分别覆盖无活动 owner 时仍可读存档、回环 TLS 读与访问校验）。均属 affected webui 和 release，现有选择器已覆盖，未扩大 core。此次精确选 14 个文件，未执行整套发行验证。见[验证记录](../../../docs/verification/PRIMARY-WORK-READ.md)。

2026-12-28 采用既有 Runtime 接口，保留客户端协议版本，以 feature 区分新旧端。实测无活动 owner 时，按活动资源检查会误报无权。改为先检查稳定资源的读授权，仅可据此返回不可核；实际披露仍由活动 owner 逐项核对。见[公口](../../../docs/reference/WEBUI-SERVICES.md#从本人输入查看工作)。

# 产品装配输入

Pakka 产品通过本目录选择独立包的固定交付物。后端与 CLI 的装配代码在 `apps/`；领域源码、工具和页面由各自独立仓库维护。

| 输入       | 当前选择与核对                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| 完整 WebUI | [webui-pairing.json](webui-pairing.json)；归档与 manifest SHA-256、服务版本和 716 项资产                |
| 默认扩展   | [extensions.json](extensions.json)；每个归档的包名、版本与 SHA-256                                      |
| WebUI SDK  | 根 `package.json` 与 `package-lock.json` 的 `file:` 依赖；`vendor/pakka-webui-sdk-3f669b8af0d7af4c.tgz` |

`vendor/` 仅保存当前产品交付与类型检查必需的三份归档：WebUI 前端包、WebUI SDK 与默认 WebUI 扩展（Dynamite）。MAS DevPack、Memo、RSI 等下游领域包在各自独立仓库维护、测试并按公开包消费，不在核心仓库反向存放归档，也不会因通用宿主启动而自动启用。默认前端选择在 `apps/webui/src/default-frontend.ts`；构建脚本在解包前校验归档、成员和资产。安装后使用 `@pakka/webui/dist/frontend` 与 `dist/extensions`，启动无需前端源码或在线下载。

SDK SHA-256：`3f669b8af0d7af4cc0093a7c6a4261fa13786f8250e3744c1d3129a72ca361c2`。版本名之外以归档字节身份定位，React、Astryx 与 SDK 通过宿主共享 runtime 消费。

Dynamite 的 `0.5.0` 版本标签曾对应不同的界面与策略。升级时核对固定摘要及实际内嵌文件，并检查状态胶囊 → 检查器 → 原 Conversation 的工作状态、策略与回源。已有设置和原回执需要重开验证；旧 reader 不能直接接管新 writer 的数据。

## 宿主与扩展互相验配

先从合流后的 Pakka 提交按 `npm run pack:release` 固定七包。将源码提交、`release.json` 和七个归档的摘要交给扩展维护者；保留这次构建的原始文件作为扩展的开发输入。扩展交回固定包后，由 Pakka 按归档身份更新 `vendor/`、`extensions.json` 和对应的 Git 跟踪白名单，再验证最终安装。

只更换一个默认扩展时，安装前后六个非 WebUI 包的归档应逐字节相同。`@pakka/webui` 内嵌扩展，须分别核对所选扩展、宿主分发和实际安装中的对应文件，并检查扩展目录外的内容保持不变。保留原开发输入和最终交付的两份身份，后续重验按各自来源选择。宿主依赖或其他资产同时发生变化时，另行核对这些变化及其消费范围。

## 替换与恢复

从受信配对取得完整归档和 manifest 摘要，先核对 SHA-256，再解包到新的空目录。可信 Node 装配可传入 `frontend: { directory, manifestSha256 }`；服务在 Session 打开前验证兼容性和资产。切换采用正常停止及原 Session 重开；程序选择和数据库恢复分别核对。

services 7 的 Note/Pin 与 services 6 的单笔记客户端不可混用；workbench 3 支持 Session 零额度。回退须确认服务、数据格式、未完成工作及客户端兼容性。

前端源码输入摘要算法：按相对路径升序，对 `src/`、`scripts/`、`licenses/`、`vendor/*.tgz`、`tsconfig*.json`、`package{,-lock}.json` 普通文件拼接 `sha256(原始字节)␠␠相对路径\n` 后取 SHA-256。原构建来源与后续提交分别记录。

## 验证与来源

`npm ci`、`npm run build`、`npm run check` 和 `npm run smoke:package` 检查当前装配、AST/导出边界及仓库外消费（见 `consumer/`）。各下游领域的回归与组合安装检查在对应领域仓库执行。

[历史来源](../docs/archive/integrations/README.md)保留旧 pairing、Pocket 采用映射和许可证。更早制品与探针从固定 Git 身份取得；当前构建只消费本目录。服务契约见 [WEBUI-SERVICES](../docs/reference/WEBUI-SERVICES.md)。

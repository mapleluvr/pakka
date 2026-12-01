# integrations 退出验证

2026-12-01，Windows x64 / Node 24.15.0。Pakka 候选为 `7f4bd2e` 后本提交，位于 PR #27 原分支；配套 Dynamite 为 `9a687f6` 后本次测试迁移。固定源码输入和首轮/最终运行原始记录保存在本地证据包。

## 范围与实际结果

- 根 `integrations/` 已退出，构建、安装、脚本和当前消费者没有旧路径引用；迁移后的三个 vendor 与历史 pairing/许可保持原字节。当前 frontend 仍为 `cfedf4487c22bf24…`，SDK 为 `3f669b8af0d7af4c…`，Dynamite 为 `4a9a10adcac10f31…`。
- 标准 npm ci、全仓 build/check 通过。定向 4 个源码文件、14 项测试全部通过，覆盖配置拒绝、job 取消与恢复；三个改动 runner 的主动 LSP 无诊断。
- Memo 仓外安装声明检查、来源契约 12/12，以及 Compresser → Historian → Book → Patchouli 消费与重开通过。独立 Book 在 Dynamite 仓外只安装 Agent/Dynamite，生产、读取、编辑、补注和重开通过；两条路径使用 Agent 归档 `8c11a2f0846094f5f16f5baf840bae48ea663f02417bf0471224e8670957a79f` 及本次保留的固定 Dynamite 归档。
- Dynamite 类型检查、集成回归 73/73 通过。本轮未重跑两个仓库的全量源码集合。
- 最终完整产品安装入口：`npm run smoke:package` 全部通过（最终 exit 0）。包括 headless 隔离、RSI、Runtime、原生存储、执行、MAS、Broker、DevPack、server/client/CLI、shell、维护升级/回退、Pocket 服务与工作流，以及 Dynamite 缺包拒绝和 5 项产品场景。
- 最终发行包的逐文件安装核对：8 包、14,681 文件全部一致；最终 Agent 归档 `50457a237934cc075ff15a0f9867b28f480640260dcc256f9b1db99ef59197c1`，WebUI 归档 `749eaf98c794f6db66d770ec279bb0d76adbee61ec39a0c0a83968f19bb8c6d3`。该次重新打包单独记录身份，不替换历史发行包的验证结果。

## 失败与适用限制

首轮 npm ci 因 TypeScript 的 tsc.exe 占用失败，标准重试通过；未强杀其他进程。首轮 shell 用例 exit 1 且无错误文本，同一安装目录的定向复验通过；最终完整运行单独记录，未确认偶发退出根因。

迁移的产品安装检查发现 server 的 optional peer 仍指定 Dynamite 0.2.1，npm 拒绝与 0.5.0 组合。将源码声明和根锁文件对齐实际 0.5.0 后，标准组合安装及原 5/5 产品检查通过；没有使用 legacy-peer-deps 或更改已安装依赖。原失败留在证据包。

对比先前发行包发现 Agent 打包 stage 的无锁生产依赖解析使 AWS credential-provider 的四个文件变化。三个输入 vendor 本身未变；发行包整体不可声称逐字节不变。依赖打包的锁定改进另行登记。本轮保持 8854 已采用的较新 UI 安装，没有以 PR 基线覆盖现场，没有操作真实 Provider 或发起付费模型请求。

旧 M0 JSONL、Pocket 调查脚本和 M6 固定环境保留 Git 恢复入口。当前独立领域、消费者与产品测试的承接范围见 [迁移记录](../changes/integrations-exit.md)，测试属安装重型范围，不改源码轻型集合。

## 本地证据

完整证据包 `integrations-exit-evidence.tgz`：15,341,905 bytes，SHA-256 `0bfffdfa28654483c0c0db6783d5f43d577edd9ba93641b31d5522650d83d851`。

只在本机 `.backups/2026-12-01-integrations/` 保存；包含原始输出、首轮失败、最终运行、候选输入与完整 PR 文件审查。旧目录和两棵初始工作树另有逐文件恢复归档；原始材料未提交或上传。

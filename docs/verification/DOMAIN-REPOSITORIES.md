# 领域独立仓库迁出验证

日期：2026-12-01。候选基线：Pakka `cb6756395062f2ed095f75297757146f9f1f4814` 及本次迁移提交；Dynamite `e3cd9a85a2ee1a1e7bb5513023a82433dcde8c61` 及 principal 复用修正。环境：Windows、Node.js 24.15.0，真实 Pi Durable 与本机确定性 HTTP，不读取真实模型凭据。

标准安装、全仓构建、类型检查通过。AST 检查覆盖七个核心包、1180 条解析依赖和 10 个动态装载点；同时核对声明和 exports，核心/宿主无三领域的反向源码依赖。三个原 package 目录、专用 profile 装配与 Board UI 已退出；产品组合通过固定外包消费。

Memo 57/57、RSI 50/50、MAS DevPack 44/44；三仓独立安装/build/check/边界扫描及仓外 headless/服务消费通过。DevPack 验证真实 worker、跨 Session 同号隔离、撤权、普通成员历史/输入/回执及重开；Agent-only 无 WebUI/React/Astryx。Dynamite 全量 424/424，配置 cwd 连续变更保留设置/原回执、旧绑定失效、原 Session 重开且零模型请求。

Pakka release 首轮 252 文件：247 文件通过、5 文件失败；829 tests 中 820 pass、7 fail、2 skipped。失败包括旧 source fixture 读取 build-owned manifest、旧 maxCalls=0 断言和 Windows 备份目录 rename EPERM。修正后五份非 maintenance 文件合计 19/19；中间一次 maintenance 与打包隐式重建重叠，瞬时缺失 dist 导致 4 项失败，该记录保留。最终稳定构建下 maintenance 单文件 10/10，通过冷备份、损坏恢复、中断续接、原回执与未完成工作 fingerprint。结果为首轮加定向复验，未表述为重新全仓全绿。

完整产品安装 smoke 通过，含 Runtime、MAS/Broker、CLI/server/client、headless、升级/回退和原 Session 接续。最终固定七包仓外安装的 product、Dynamite 5/5、配置重绑全部通过；14,628 个安装文件与归档逐个一致。发行清单 SHA-256：`6a5094f9eeed5fff0e7089fc2ce8bfdcdeff66966ee7a4e1648785a02e55d75e`。领域组合 vendor 身份见 product/domain-packages.json；随后独立仓开发配对更新与固定验收输入分别记录，不倒写旧归档身份。

8854 已采用另项工作较新的 UI；本候选保留原 PR 的前端配对，未切换本机安装以避免回退界面。实际验证使用隔离安装；本轮没有更改真实 Session、Provider 配置或凭据。

本地完整证据包：`pakka-evidence.tgz`，47,826,548 bytes，SHA-256 `174e89db4d79cb21e27d34e369427e7fadf70d82a06d4cd80b829a44764217a7`。含首轮、修正、复验及固定发行输入，只在本机私有备份保存，未上传。源码提交号、固定发行清单与证据包身份各自独立。

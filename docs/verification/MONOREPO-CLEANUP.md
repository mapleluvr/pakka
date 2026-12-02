# 单仓清理整备与通用宿主边界验证

- **基线提交**：`1229aac025dc3fe3e6dad54dadd266238d42d62c`（工作分支 `pakka/mono-cleanup`，工作树 `D:/Projects/pakka-works/pakka-mono-cleanup`）
- **运行环境**：Windows 11 · PowerShell 7.6.10 · Node.js `v24.15.0` · npm `11.12.1` · TypeScript `7.0.2`（AST 扫描锁定 `typescript@5.9.3`）
- **本地证据包**：`verification-evidence-2026-12-01.tgz`（`39,118` bytes，整体 SHA-256：`bcde7692be8b4017b46a862d674b328c3d2a344ce899719dadc595312ebfb5d3`，仅保存在本地 `.backups/2026-12-01-pakka-mono-cleanup/`）

## 验证范围与实际结果

| 检查项                                                         | 范围                                                                                                                                                                        | 结果                                                                          |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `npm run build`                                                | 全仓 7 个 workspace 包（`@pakka/{protocol,agent,mas,client,server,webui,cli}`）、716 项固定前端资产与 1 项内置 WebUI 扩展校验                                               | 通过                                                                          |
| `npm run check`                                                | `verify-durable-patch`（`1.7.0-pakka.1`）+ `tsc --noEmit -p tsconfig.test.json` + `tsc -p consumer/tsconfig.json` + `check-boundaries.mjs`                                  | 通过                                                                          |
| `check-boundaries --require-dist`                              | 7 个包源码/产物/声明/exports、1,169 条解析边、8 处动态加载器及 `consumer/` 反向导入扫描                                                                                     | 通过（0 反向引用下游 `@pakka/{dynamite,mas-devpack,memo,rsi}`）               |
| `npm test`（核心套件）                                         | 18 个测试文件（含 `runtime-contributions.test.ts` 通用 `install / revokeMember / beforeRuntimeClose / close` 钩子与退役 `dynamite` 字段拒绝回归）                           | 18/18 通过                                                                    |
| `apps/server/test/*.test.ts` + `durable-patch-tooling.test.ts` | 全部服务端、worker、Pocket 服务与补丁选择回归                                                                                                                               | 全部通过（exit 0）                                                            |
| `npm run smoke:package`                                        | 锁定 `package-lock.json` 的 `pack-agent` 生产打包、7 个核心发行归档、离线 headless 安装（零 UI/React/下游领域包）、外部 TS/浏览器声明检查及 17 项运行时/产品/WebUI 消费探针 | 22/22 步骤全部通过（`product`：18 次本地 HTTP、7 次原生工具调用、重开零重放） |
| `pakka-mas-devpack` 迁入验证                                   | 迁入 `examples/workflow.mjs`、`test/workflow-example.test.ts` 与 `docs/guides/MAS-WORKFLOWS.md` 后执行 `npm run check` 与 `node --test test/workflow-example.test.ts`       | 通过（2/2）                                                                   |
| 活跃 Markdown 相对链接核查                                     | 全仓活跃文档与 OpenSpec（排除追加式 `PI-DURABLE-COMPATIBILITY.md` 与历史 `archive/verification`）                                                                           | 0 断链                                                                        |

## 必要说明与边界

- `@pakka/webui` 的固定内置扩展归档仍按 `product/extensions.json` 携带已签名的默认 Dynamite WebUI 插件归档（前端运行时消费，不进入 Node 核心源码或 `@pakka/server` 依赖图）。
- 本轮未执行真实付费模型请求，也未更动 `127.0.0.1:8854` 已部署的更新版前端资产与用户凭据。

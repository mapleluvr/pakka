# 原 Session 升级预检

- 候选：`ce56fd552426fd96f8431dee72f89124828f58db` 上的源码树 `d634df49c2f9f18f1ae26e1abd2fd18c70a62db0`（加入本文前），Pi 1.7.0，Windows x64、Node 24.15.0、npm 11.12.1。
- 隔离复验：原 0.2.0 固定安装创建两个不同目录的 Session。候选预检要求逐项核对；缺少批准与错误摘要均未切换、未留下维护门、两个原库字节未变。按本次摘要确认后两个原身份可打开；原 CLI 和冷备份经登录恢复与解除保持后可继续使用。仓外同版安装另验证在线预检、writer 存活时拒绝确认以及原操作回退。
- 构建、类型及边界检查、仓外 package smoke、改动代码格式、OpenSpec strict 通过。维护选择含全部 Core：首次单跑 Core 在内存压力下中断，含 runner 子进程断言失败；随后 affected maintenance 完成 26 文件 110 项后由内存保护暂停，按原清单续跑剩余 10 文件 49 项。核对并集 36 文件、159 项全部通过。未运行完整 release，未变更在用主机。
- 本地证据：`upgrade-preflight-a.zip`，127382 B，SHA-256 `a9ea99cfd4ef31ea10b429cccff5d15c2b6809b40a9c611266d0a9140aa3af6a`。

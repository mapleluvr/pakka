# 设计

CatalogOptions.directoryScope 的 host 值仅由可信宿主装配，默认 catalog 继续核验 Runtime roots；调用方的每次授权 callback 仍是准入条件。选定精确 cwd 通过公开 Pi Conversation doc 与 Agent 配置同事务保存，避免重开时由旧 profile 覆盖。profile 切换清除该覆盖，合法继承保存来源配置。

WebUI 按当前 People 模式与角色决定目录范围；异步目录发布复查模式 generation。协作模式使用当前调用者 profile 范围；多 Session 的范围由控制 Session 注入，子 Runtime 的新 cwd 仅是其固定 bootstrap 身份。个人模式退出后既有 cwd 可读，新选择按协作范围准入。

主机目录浏览提供 home/可访问盘符、规范化 realpath、R_OK/X_OK 与有界列表。选 cwd 不创建目录或装配文件沙箱。现有 Files 权限、EI 与工具策略保持各自作用域。

前端独立 Dialog 保持原表单草稿；地址与当前位置分开，未成功打开的地址禁止确认。关闭取消读取；返回/面包屑/筛选不写配置。手机位置横向排列，底部显示将选择的完整路径与确认动作。

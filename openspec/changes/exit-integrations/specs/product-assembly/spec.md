# Product assembly

## ADDED Requirements

### Requirement: 固定公开消费

产品 SHALL 从 product/ 的明确清单、版本和 hash 消费外部前端、SDK 与扩展归档。构建和仓外安装 SHALL 在没有根 integrations/ 的条件下完成。

#### Scenario: 标准安装和构建

- WHEN 从根锁文件执行标准安装与产品构建
- THEN SDK、frontend 和扩展通过固定公开产物完成消费，解包前核对摘要和包身份

### Requirement: 测试归属与来源

领域行为 SHALL 由领域包维护；组合行为 SHALL 由实际消费者维护；产品 SHALL 保留公开装配路径的安装验证。历史 pairing 和许可证 SHALL 保留原始身份。

#### Scenario: 独立 Book 与 Memo

- WHEN 分别验证无 Memo 的 Book 使用与 Memo 适配
- THEN Dynamite 和 Memo 各自执行安装消费者，代码通过公开 exports 调用

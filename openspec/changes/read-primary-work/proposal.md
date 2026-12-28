# 从本人的原输入核对工作

## Why
一项工作停在工具返回之后，另一项可能已经答完。输入历史保存接纳事实，只有原回执能把人带回对应工作的尝试与停点。

## What Changes
增加可协商的 WebUI 服务 primary-work.read。当前可读、原本人直接输入、同一持久资源三者求交。只读工作版本的有限尾页，保留未关联、来源不可核、游标失效和无权的区别。继续、裁切、接手、探测和新增传输证据均在范围外。

## Impact
@pakka/protocol、@pakka/client、@pakka/server 与 @pakka/webui。沿用服务 API 7、Runtime.primaryWork 与已有 Session owner；旧端继续提供已有的输入核对。

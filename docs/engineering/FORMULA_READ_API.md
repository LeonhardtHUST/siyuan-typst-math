# 公式只读查询 v1（插件内部）

原版入口：文档标题菜单 → **检索已加载公式** → **重建已保存公式** → **结构化只读公式查询**。显式重建读取当前文档的宿主保存态预览，查询、翻页和核对均从该快照运行，不再向宿主请求其它内容。面板折叠、关闭、更换查询条件或开始重建时，立即撤销旧查询并清空输出。重建失败或取消则只显示已加载索引，迟到的响应不会恢复旧快照。需要查看新内容时先保存再重建。

[内部实现](../../src/features/agent-api/session.ts)为插件内的适配器提供 `request(envelope)` 与 `close()`。v1 信封必须含 `version: 1`、会话唯一授权的 `documentId` 和操作 `op`，不接受未知字段：

| 操作 | 额外参数 | 结果 |
| --- | --- | --- |
| `capabilities` | 无 | 支持操作、文档 ID、只读声明和页大小上限 |
| `search` | `query`（源码或块 ID，最多 256 字符）；可选 `limit`（1–40，默认 20）和服务器发出的 `cursor` | 当前页公式行与下一页游标。游标只能用于签发它的会话与查询 |
| `inspect` | `blockId`、`slot`（块公式 0；行内公式为所属块内序号）、`revision` | 源码版本精确匹配且无歧义时返回公式，否则返回错误 |
| `suggest-conversion` | 同 `inspect`，另须指定 `direction` 为 `latex-to-typst` 或 `typst-to-latex` | 只对该快照中的源码给出转换建议，包含原文、目标、变化和拒绝原因；拒绝时目标与原文相同 |

记录包含 `documentId`、`blockId`、`source`、块/行内类型、行内定位、歧义状态及版本摘要。摘要绑定所属块内观察到的公式源码序列，不是持久化行内 ID、实时主机修订或写入 CAS。`engine` 只报告明确的 Typst 前缀，否则为 `unverified`。查询开始时，若已保存定位与当前加载节点的所属块公式序列、槽位及原文完全相符，且节点仍持有该次编译的错误面板，才记录 `diagnostics.status: "observed-compile-error"`、错误数与最多 8 个公式相对行列。其余为 `not-captured`，并不表示编译成功。查询不会重新编译，也不返回编译器原始消息、模板或文件路径。`referencedBlocks` 仅含本快照内可唯一解析的编号目标；不猜测未观察的引用。

转换建议包含 `writeAuthority: "none"` 与 `semanticEquivalence: "unverified"`。不接受调用方替换源码或确认写回。无文件路径、凭据、任意宿主调用或写回能力。未发布窗口全局 API、MCP/HTTP/RPC 端口或外部 Agent 授权通道。该接口不能作为外部 Agent 集成或写回验收的替代品。

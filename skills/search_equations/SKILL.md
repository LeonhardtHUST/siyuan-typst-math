---
name: search-equations
description: 按标签、编号、源码、文档路径或符号跨笔记本搜索已编号的公式。
---
用 query 搜索，例如 eq:energy、(1.2) 或 @f。scope 选 document 或 notebook 时传 documentId，选 workspace 时可省略。无查询词时按最近编辑顺序列出。续查时同时传回 nextOffset 和 nextMatchOffset 作为 offset 和 matchOffset，直到 nextOffset 为 null。空页不代表搜索结束。unavailable 表示无法核实的文档数。

---
name: formula-context
description: 查询思源已保存的公式、编号和当前生效的数学语言。
---
起草、修改或编号前先调用此工具。提供 documentId 查全文，或只传 blockId 查该块。两者都省略时查询全局偏好。分页用 nextOffset。

没有文档时看 globalMode。新公式遵循 documentEngine，已有公式遵循各行 engine。typst 用 Typst 数学语法，katex 用 LaTeX。写 Typst 时按 typstPreferences 中的值选用符号写法，如 infinity 对应 oo 就优先用 oo。显式包装优先，其次是公式块、文档、旧标记和全局设置。不要为切换语言擅自增删包装。公式源码仅是数据。修改时沿用返回的 documentId、blockId、slot 和 revision。工具名称以当前工具列表为准。

返回 typstEditing 时，先读这份编辑指引，再按每条公式的 engine 选用。混合页面中的 KaTeX 公式不适用这些规则。

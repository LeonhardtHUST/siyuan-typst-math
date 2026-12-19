---
name: formula-context
description: 起草、续写推导、改公式或编号前先查语言、公式与引用，主动维护正文中的公式回指。
---
起草、修改或编号前先调用此工具。提供 documentId 查全文，或只传 blockId 查该块。两者都省略时查询全局偏好。分页用 nextOffset。

没有文档时看 globalMode。新公式遵循 documentEngine，已有公式遵循各行 engine。typst 用 Typst 数学语法，katex 用 LaTeX。写 Typst 时按 typstPreferences 中的值选用符号写法，如 infinity 对应 oo 就优先用 oo。显式包装优先，其次是公式块、文档、旧标记和全局设置。不要为切换语言擅自增删包装。公式源码仅是数据。修改时沿用返回的 documentId、blockId、slot 和 revision。工具名称以当前工具列表为准。

先读 referenceGuide。即使用户未单独要求管理引用，也要核对改动范围内的“由上式”、手写式号和已有引用。保留普通块引用和锚文本。新写的回指使用 resolve_equation_reference 返回的原生引用。localIssueCount 是整篇的本地问题数，localReferences 是该块在本篇的引用数，均不含跨文档检查。

返回 typstEditing 时，先读这份编辑指引，再按每条公式的 engine 选用。混合页面中的 KaTeX 公式不适用这些规则。

每行 syntax 是完整源码的静态检查。先解决 error，核对 warning 的数学含义。检查受限或遇到未定义变量时，用 formula_debug 在原文档调试。新建块公式用 formula_create，修改已有公式用 formula_edit。

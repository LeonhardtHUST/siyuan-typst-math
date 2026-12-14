---
name: formula-convert
description: 预览已保存公式在 Typst 与 LaTeX 之间的转换。
---
传入 blockId。同一段有多个公式时，先用 formula_context 确认从 0 开始的 slot。当前公式使用 KaTeX 时转为 Typst，使用 Typst 时转为 LaTeX。只支持部分语法，保留原文供核对。请同时展示 target 和 notes，status 为 refused 时说明拒绝原因。此工具不会修改笔记或切换渲染语言，不保证转换前后含义相同。不要把转换结果直接传给 formula_edit。

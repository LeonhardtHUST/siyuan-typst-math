---
name: formula-create
description: 在思源文档末尾预览或新建一个块公式，返回语法检查和可核对的 Markdown。
---
先用 formula_context 确认文档语言。传 documentId、engine、source，不加外层美元符号。在 KaTeX 文档里写 Typst 要保留 \t{…} 或 \traw{…}。查看 syntax，先修复 error，核对 warning。用 formula_debug 在同一文档调试新稿。目标文档和内容明确且用户已授权时，带回预览的 revision 和相同参数，传 apply=true。stale 时重新预览，unconfirmed 时先检查文档，禁止重复追加。

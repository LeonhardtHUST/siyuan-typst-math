---
name: formula-references
description: 查询块公式的编号、本篇笔记里的引用位置，并生成思源 Markdown 块引用。
---
用目标块的 blockId 查询，或同时提供 documentId 和完整标签 label，例如 eq:energy。只有编号唯一时才生成 reference。写正文时直接使用返回的 reference，避免手写显示编号。跨文档反链用 get_equation_backlinks。backlinks 中 native 指静态锚文本为“式”、“公式”、Eq.、旧版 Typst 或有效引用模板 的思源块引用，label 指按标签引用的段落。把 nextOffset 用作下次的 offset，直到它为空。此工具不插入正文，不查询其他笔记。

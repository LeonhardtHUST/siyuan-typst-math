---
name: formula-audit
description: 检查一篇已保存笔记中的重复公式标签、无效标签和无法定位的编号引用。
---
传入 documentId。按 issues 中的 blockId 定位问题，区分标签重名、格式无效、引用缺失和同名歧义。对原生 Typst 引用，只报告本篇笔记中可确认的未编号公式目标。此工具不检查外部笔记，也不会自动修复。把 nextOffset 用作下次的 offset，直到它为空。修改标签前请核对受影响的段落引用。

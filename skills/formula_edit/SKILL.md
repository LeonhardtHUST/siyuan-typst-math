---
name: formula-edit
description: 按当前语言预览或修改一条已保存的块公式或行内公式。
---
先用 formula_context 取得目标行。传回它的 documentId、blockId、slot、revision 和 engine。source 是完整的新源码，不含外层美元符号。沿用原有的 \t{…} 或 \traw{…} 包装。不要把其他行内公式或段落正文放入 source。

写 Typst 前先读 formula_context 返回的 typstEditing。默认只预览。若返回 warnings，先核对括号属于主式还是上下标，避免机械补空格。用户明确要求修改才传 apply=true。目标或语言变化时重新查询，不要强行覆盖。写入状态不明时先核对笔记，勿自动重试。成功仅表示写入已核对，不保证编译成功。

---
name: formula-edit
description: 按当前语言预览或修改一条已保存的块公式或行内公式。
---
修改推导时让行标签跟随对应公式。预览有 referenceReview 时，比较前后标签，保存前用 get_equation_backlinks 查反链并记录来源，保存后用 inspect_equation_references 复查。不要擅自改写其他段落。

先用 formula_context 取得目标行。传回它的 documentId、blockId、slot、revision 和 engine。source 是完整的新源码，不含外层美元符号。沿用原有的 \t{…} 或 \traw{…} 包装。不要把其他行内公式或段落正文放入 source。

写 Typst 前先读 formula_context 返回的 typstEditing。默认只预览。查看 syntax，先修复 error。若返回 warning，核对变量乘法空格和上下标归属。用 formula_debug 传同一块和完整新稿验证编译。用户明确要求修改才传 apply=true。目标或语言变化时重新查询，不要强行覆盖。写入状态不明时先核对笔记，勿自动重试。成功仅表示写入已核对，不保证编译成功。

---
name: formula-number
description: 为思源块公式添加、调整或取消 Typst Math 编号。
---
先用 formula_context 查询目标，传回 documentId、blockId 和 revision。新编号默认 decimal 全文数字 (1)。还可选 chapter 按章 (1-1)、section 按标题层级 (1.2.3)、roman 小写罗马数字 (ⅰ)、roman-upper 大写罗马数字 (Ⅰ)、circled 圈号 ①、alphabetic 大写字母 (A)。用 style 切换方式可保留标签，首次只给 style 会自动生成标签。label 如 eq:energy，在文档内必须唯一。要取消编号，传空字符串 label 并省略 style。

默认只预览。用户明确要求修改才传 apply=true。改名或清除标签前主动用 formula_references 和 get_equation_backlinks 查旧引用并记录来源。affectedReferences 只统计本篇。逐行编号用 formula_edit。保存后用 inspect_equation_references 复查来源，必要时预览 repair_equation_reference。新引用使用保存后返回的 reference，段末追加用 insert_equation_reference。不要手写显示编号。

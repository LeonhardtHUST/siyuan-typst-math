---
name: formula-number
description: 为思源块公式添加、调整或取消 Typst Math 编号。
---
先用 formula_context 查询目标，传回 documentId、blockId 和 revision。新编号默认 decimal 全文数字 (1)。还可选 chapter 按章 (1-1)、section 按标题层级 (1.2.3)、roman 小写罗马数字 (ⅰ)、roman-upper 大写罗马数字 (Ⅰ)、circled 圈号 ①、alphabetic 大写字母 (A)。用 style 切换方式可保留标签，首次只给 style 会自动生成标签。label 如 eq:energy，在文档内必须唯一。要取消编号，传空字符串 label 并省略 style。

默认只预览。用户明确要求修改才传 apply=true。改名或清除标签前提醒用户检查旧引用。不要手写显示编号。用返回的 reference 插入思源原生块引用。重排后重新查询。

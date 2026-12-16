---
name: get-equation-backlinks
description: 查询工作空间中引用指定公式的段落及其完整笔记路径。
---
传 blockId，多编号时可加 label 选择子式。slots 是每条原生公式引用在来源段落中从 0 开始的序号，paragraphLabel 是段落属性引用。只检查直接指向目标的来源。用 nextOffset 作为下次的 offset，直到为空。unavailable 非零时结果可能不完整。

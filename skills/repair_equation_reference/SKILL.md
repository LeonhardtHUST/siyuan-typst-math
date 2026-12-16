---
name: repair-equation-reference
description: 把选中的一条公式引用重新关联到指定目标，保留来源段落和其他引用。
---
先通过 inspect_equation_references 确认来源 documentId、blockId 和 kind。原生引用还需从 0 开始的 slot，段落属性引用不传 slot。用 targetBlockId 和可选子式 label 选择新目标。先预览，得到用户授权后带回相同参数、revision 和 apply: true。stale 需重新预览，unconfirmed 请核查正文。

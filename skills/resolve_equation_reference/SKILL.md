---
name: resolve-equation-reference
description: 按公式块或文档内的标签解析目标，获取实时编号、来源和原生引用。
---
传 blockId，或 documentId 和 label。子式请指定 label。用 sourceDocumentId 指明引用所在的笔记，可传 template 预览自定义格式。仅在 state 为 resolved 时使用 text 和 reference。显示编号会随文档重排变化，请用返回的原生引用。

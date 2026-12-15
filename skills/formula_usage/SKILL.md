---
name: formula-usage
description: 统计文档中 Typst 同义写法，按已保存的偏好预览统一后的公式。
---
传 documentId。counts 按原始写法计数。skipped 包含 KaTeX 和无法安全改写的公式。changes 只列出有变化的公式，用 nextOffset 继续翻页。仅预览。如需保存，先用 formula_context 复核源码和版本，再用 formula_edit 逐条提交。

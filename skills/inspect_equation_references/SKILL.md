---
name: inspect-equation-references
description: 检查来源文档的原生及段落公式引用，识别失效、歧义和未编号的跨文档目标。
---
传 documentId，逐页检查每条引用的 state。resolved 为有效，missing 为目标或标签缺失，conflict 为歧义，unnumbered 为未编号。unavailable 可能只是文档暂时无法读取。先核对笔记本是否打开。用 nextOffset 作为下次的 offset，直到为空。不得自动修复。

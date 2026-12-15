---
name: formula-trace
description: 追踪 Typst 函数或变量在整篇文档中的定义、调用和引用。
---
传 documentId 和 name 查所有同名符号，名称省略 #。传 blockId、slot 和 position 可限定某次定义及其用法。slot 和原始源码的 UTF-16 偏移从 0 起，行列从 1 起。可用 role 选 definition、call 或 reference。仅按已保存的公式推断，缺少 definition 时只匹配尚未解析的同名项。truncated 为 true 表示结果不完整。用 nextOffset 继续翻页。

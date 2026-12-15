---
name: formula-check
description: 检查 Typst 数学源码，返回问题位置和修正建议。
---
传 source 和 engine=typst，或用 blockId 和 slot 读取已有公式。start 和 end 对应原始源码从 0 开始的 UTF-16 半开区间。仅做静态检查，无法验证编译结果。不支持 KaTeX 和原始 Typst 文档。

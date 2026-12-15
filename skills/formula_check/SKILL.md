---
name: formula-check
description: 检查 Typst 数学源码，返回问题位置和修正建议。
---
传 source 和 engine=typst，或用 blockId 和 slot 读取已有公式。start 和 end 对应原始源码从 0 开始的 UTF-16 半开区间。当 start 和 end 相等时，fix 表示在此处插入的建议。上下标后的空格会改变括号的归属，须结合原意判断。仅做静态检查，无法验证编译结果。不支持 KaTeX 和原始 Typst 文档。

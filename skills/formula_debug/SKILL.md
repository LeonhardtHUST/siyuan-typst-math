---
name: formula-debug
description: 调试 Typst、原始 Typst 或 KaTeX 公式，返回静态语法检查、真实编译诊断及修正提示，不写入笔记。
---
已有公式传 blockId 和 slot。调试替换稿时再传 source。新稿传 documentId、source、engine 和 display（block 或 inline）。只给源码时仅做静态检查。先看 syntax，再看 compilation。unavailable 表示未能编译。Typst 的 userRange 是去掉包装后从 1 开始的行列，静态检查和 KaTeX 的 start、end 是完整源码的 UTF-16 半开区间，从 0 开始。先改首个错误，再用完整新稿复查。若 nT 表示乘积，改为 n T，保留已定义的名字。通过编译后仍要核对数学含义。

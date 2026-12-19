---
name: formula-check
description: 快速静态检查 Typst 数学公式或 KaTeX 结构，返回问题位置、严重程度和修正建议。
---
传 source 和 engine 或用 blockId 和 slot 读取已有公式。start 和 end 对应原始源码从 0 开始的 UTF-16 半开区间。fix 是替换建议，区间为空时表示插入。若 t=nT_s 表示采样时刻，写 t = n T_s。保留有定义的名字。核对上下标后的括号归属，不要批量套用建议。

status 为 unchecked 表示未检查，capped 表示结果受限。clean 仅表示未发现静态问题。需要验证变量、函数参数、宏或原始 Typst 时，带上目标文档调用 formula_debug。

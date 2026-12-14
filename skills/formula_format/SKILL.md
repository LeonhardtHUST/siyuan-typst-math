---
name: formula-format
description: 预览 Typst 公式的代码美化效果，可调整间距和换行。
---
传入 blockId 和从 0 开始的 slot。spaces 控制运算符和分隔符间距，lines 控制显式换行后的分行，两项默认开启。仅适用于 Typst 数学公式。请核对 source 和 target，发现 status 为 refused 时说明原因。此工具不会保存。用户要求保存时，使用 formula_edit 并沿用本次返回的定位信息、engine 和 revision。如果内容已变化，请重新预览。

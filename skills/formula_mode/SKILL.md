---
name: formula-mode
description: 查询或调整单篇笔记或单个块公式的渲染语言。
---
只给 documentId 作用于整篇笔记。指定 blockId 时仅作用于对应的块公式，不支持行内公式。省略 mode 查询 current。mode 可选 typst、katex 或 follow。follow 清除当前层的覆盖，块公式跟随文档，文档按文首标记或全局设置决定语言。

默认预览。请告诉用户作用范围，核对 next.engine 表示的实际语言。显式包装优先，切换设置不会修改公式源码或转换语法。只有用户明确要求保存时才沿用相同作用范围、mode 和 revision，传 apply=true。stale 表示目标已变化，重新查询。unconfirmed 时先检查当前设置，勿自动重试。

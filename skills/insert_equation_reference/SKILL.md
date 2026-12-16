---
name: insert-equation-reference
description: 在指定段落末尾追加可跳转的思源公式块引用，默认只预览。
---
把来源文档和段落分别放在 documentId 和 blockId。用 targetBlockId 指定目标公式块，子式还需 label。核对来源、目标和 reference，得到用户授权后，用原参数加预览返回的 revision 和 apply: true 保存。stale 需重新预览，unconfirmed 请先核查正文，不要重复追加。

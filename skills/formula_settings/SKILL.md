---
name: formula-settings
description: 查询或调整全局数学语言、符号偏好、轻量渲染及静态资源来源。
---
无参数读取 current。要预览时只传修改项，核对 next 后，用相同参数加 revision 和 apply=true 保存。只有用户明确要求保存才能写入。stale 表示设置已变化，重新查询。unconfirmed 表示无法核实写入，请先核对设置，勿自动重试。全局引擎保存后会同步到已连接的窗口和 Copilot 对话。修改其他设置后提示用户重载插件。

mode 可选 typst-first 或 katex-first。lightMath 可选 on 或 off。assetSource 可选 direct（思源服务器）或 jsdelivr（第三方 CDN）。切换到 CDN 前请确认用户同意向第三方请求资源。usage 中只传需要修改的符号偏好，如 {"infinity":"oo"}。传空字符串可清除对应偏好。这不会批量改写已有公式。只需调整一篇笔记或一条块公式时请用 formula_mode。

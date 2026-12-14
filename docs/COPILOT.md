# 让 SiYuan Copilot 按笔记里的写法处理公式

如果你把全局设置改成了「Typst 优先」，但一篇旧笔记指定了 KaTeX，Copilot 应该在这篇笔记里用 LaTeX。遇到显式写成 `\t{…}` 的公式，它仍会按 Typst 处理。你可以先让它解释判断依据，再决定是否修改。

## 第一次使用

1. 启用带有 `kernel.js` 的 Typst Math 和 SiYuan Copilot。已发布的 Typst Math 0.1.21 不含这组工具。已有可用的 Copilot 模型时，无需额外密钥、外部 MCP 服务或手动复制技能。
2. 在 Copilot 的 Agent 工具列表里找到 Typst Math。先只选 `formula_context` 试读，想修改时再选 `formula_edit` 和 `formula_number`。完整工具名带插件前缀和自动生成的后缀，以列表为准。
3. 保存笔记，把文档或公式块的链接发给 Copilot。若助手无法识别链接，请直接提供块 ID。试着说：

   > 先查这个块里的公式。告诉我每条公式用哪种语言、为什么，以及它的编号。不要改笔记。

   > 把第二个行内公式里的上限改成无穷大，按我的符号偏好写。先给我看修改前后的源码。

   > 给这个公式块加一个按节计数的编号，标签用 eq:energy。保存后把引用发给我。

工具没出现时，先确认安装包包含 `kernel.js`，思源允许加载插件并向 MCP 提供插件工具。启用 Typst Math 后重新载入 Copilot 或重启思源。工具说明随包提供，也包含在 MCP 描述中。

## 工具能读写什么

| 工具 | 输入和结果 |
| --- | --- |
| `formula_context` | 不传参数时只返回全局语言和 Typst 符号偏好。给出 `documentId` 查已保存的整篇笔记，给出 `blockId` 查一个块。可用 `query` 匹配源码、标签或编号。每页最多 20 条，把 `nextOffset` 作为下次的 `offset`，直到它为空。 |
| `formula_edit` | 修改一个已有公式。带回文档 ID、块 ID、从 0 开始的 `slot`、`revision` 和 `engine`。传完整的 `source`，保留原有包装，去掉最外层美元符号。支持块公式和段落、标题里的行内公式。 |
| `formula_number` | 只处理块公式。带回文档 ID、块 ID 和 `revision`。传 `style` 可切换按节、按章、全文数字、字母或罗马数字。首次只给样式会自动生成标签。传空字符串 `label` 并省略样式可取消编号。 |

起草时看文档的 `documentEngine`，修改时看每条记录的 `engine` 和 `reason`。优先级依次为显式包装、公式块属性、文档属性、文首旧标记、全局设置。同一级属性冲突时采用 KaTeX。Typst 写法参考 `typstPreferences`，例如 `infinity` 对应 `oo`。详见[渲染开关与编号](USAGE.md)。

编号样式依次为 `section`、`chapter`、`decimal`、`alphabetic`、`roman`。保存后用返回的 `reference` 插入思源原生块引用，重排后编号可以更新。标签在文档内须唯一。改名或取消前请检查按标签查找的段落引用。编号工具本身不会改动正文。

## 确认与隐私

- 两个写工具默认预览，传布尔值 `apply: true` 即可写入。助手可以直接传这个参数，插件不会另弹确认框。建议在 Copilot 保留写操作确认。只需查询时只启用查询工具。
- 查询读取已保存的文档，不改变编辑区加载范围。工具本身只调用思源本地接口。使用云端模型时，Copilot 可能将工具返回的公式源码、标签、块 ID 和偏好发送给模型服务商。
- 写入前重新核对源码、所属块、语言和设置。看到 `stale` 时先重新查询。看到 `unconfirmed` 时写入可能已发生，请先检查笔记，避免重复提交。检查和保存之间仍可能有并发修改，请勿同时编辑目标块。
- 工具不新建块，不切换公式语言，也不编译源码。保存后请查看渲染结果。无法唯一定位、可能破坏 Markdown 结构或超出处理上限的内容会被拒绝。单篇最多处理 2,048 条公式，超过 8,192 个 UTF-16 代码单元的单条源码只返回截断预览。

## 验证范围

在 Linux 隔离工作区中，使用[思源 3.8.12 内核](https://github.com/siyuan-note/siyuan/blob/v3.8.12/kernel/plugin/api_agent.go)和 [Copilot 2.8.24 的 MCP 客户端函数](https://github.com/Achuan-2/siyuan-plugin-copilot/blob/8a4336f941eff9e4d7d612be38932eb980540a37/src/tools/index.ts)验证工具发现、设置切换、公式读写和编号。未调用模型，未验证聊天界面、旧版思源或移动真机。

维护者可在支持独立网络、挂载与 PID 命名空间的 Linux 环境复测。使用官方 Linux x86_64 资源、上述提交的 Copilot 源码和可信构建目录，勿传入真实笔记工作区。

```sh
node scripts/verify-copilot-host.mjs /path/to/siyuan/resources /path/to/siyuan-plugin-copilot /path/to/dist
```

# E5-07：Windows 桌面兼容实测（Microsoft Store 3.8.12 Electron）

> 2026-12-10。用户要求解除 README 中「Windows 桌面版会被思源拒绝加载」的限制。
> 本报告是一次**真实宿主**的加载与渲染实测；机读收据见
> [windows-desktop-store-20261210.json](windows-desktop-store-20261210.json)。

## 结论

`backends` 不含 `"windows"` 时，Windows 内核对插件判为不兼容，`/api/petal/loadPetals`
返回空数组；同一份 0.1.9 文件只把清单改为 `["linux","docker","windows"]` 后，插件加载并
在 desktop 前端渲染行内/块级 Typst 公式。**这是一处清单门槛，不是运行期故障**，因此运行时代码
不需要平台分支。

## 宿主与隔离

| 项 | 值 |
|---|---|
| 渠道 | Microsoft Store，`89C2A984.SiYuan_3.8.12.0_x64__1qfd3tsw4ngc2` |
| Windows | Windows 11 企业版 10.0.26300（x64） |
| 运行时 | Electron 44.11.5 / Chrome 152.0.7977.169 / Node 24.22.3 |
| 前端 / 内核回读 | `frontend=desktop`；`os=windows`、`container=std`、kernel 3.8.12 |
| 工作区 | 一次性临时测试工作区，端口由 Electron 分配 |

没有打开或写入用户真实工作区；测试用的临时工作区和主目录独立。为处理启动恢复界面曾读取 Electron 客户端配置；测试后已从工作区列表移除临时条目。

## A/B：只改清单

| 侧 | 已安装 `backends` | `POST /api/petal/loadPetals {"frontend":"desktop"}` | 渲染进程启动标记 |
|---|---|---|---|
| A | `["linux","docker"]` | `{"code":0,"data":[]}` | `__typstNextRenderMode=undefined`、无插件样式节点 |
| B | `["linux","docker","windows"]` | `{"code":0,"data":[{"name":"siyuan-typst-math","version":"0.1.9","incompatible":false}]}` | `__typstNextRenderMode=object`、样式节点存在 |

两侧使用完全相同的 0.1.9 `index.js` / `typst-worker.mjs`，仅 `plugin.json` 不同。

## 渲染

| 文档 | 行内 | 块级 | 结果 |
|---|---|---|---|
| `20261210134559-62fsgb8` | 2 | 1 | 3 个容器 shadowRoot 各 1 个 SVG；0 KaTeX 回退；0 诊断 |
| `20261210135145-994urhh`（含中文公式） | 2 | 2 | 4 个 SVG，viewBox `52×22`、`26×35`、`51×32`、`76×35`；块级 `layout=measured`；0 回退；0 诊断；无缺字提示 |

中文公式为 `\t{ "速度" = v / t }`，用于确认随包 Noto Serif CJK SC 在 Windows 路径下可用。

## 产物

| 文件 | SHA-256 |
|---|---|
| `package.zip`（最终） | `4f02a675…7d63be89` |
| 同运行时文件的早期构建包 | `277d6c5c…a3adac4d`、`d1ae2fef…e99b32dd2`、`f4e0a34e…298db795`（仅文档不同；index.js/worker/plugin.json 相同） |
| `dist/plugin.json` | `efa3642d…1c2f9616` |
| `dist/index.js` | `3448c4ab…e133785f` |
| `dist/typst-worker.mjs` | `3b66beef…e9d005` |

## 最终包复验

文档同步后重建的 `package.zip`（`d1ae2fef…`，运行时与最终 `4f02a675…` 逐字节相同）已重新安装到同一 Windows 主机并复验：`loadPetals` 返回 0.1.9、4 个公式（2 行内 + 2 块级）全部出 SVG、0 回退、0 诊断。运行时文件 `index.js` / `typst-worker.mjs` / `plugin.json` 与首次实测构建逐字节相同。

## 不覆盖

Windows 便携版/其它思源版本、真实 IME、多窗口、移动端、升级/回滚；原生 PDF/打印/导出见 [E5-08](../E5-08/REPORT.md)；macOS 仍未声明。本收据没有独立 reviewer 签收，也不代表 Windows 全平台。

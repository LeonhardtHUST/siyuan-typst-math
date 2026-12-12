# 真机验证判定清单（HOST VERIFICATION CHECKLIST）

> 这份清单来自本会话在**同一台 Linux 主机上的两个隔离镜像**（stock 3.8.10、patched 3.8.12）中的实际执行，不是设计稿。每条都写了「通过标准」和「已知陷阱」；陷阱都是真踩过的。

## 0. 前置（不对就全都白测）

| 前置 | 怎么做 | 陷阱 |
|---|---|---|
| **安全上下文** | 用 `https://` 或 `http://localhost`（SSH 隧道） | `http://<内网IP>:6806` 是非安全上下文，`crypto.subtle` 不可用，插件会退回 KaTeX 并只给技术错误。已在 `runtime-assets.ts` 给出可操作提示 |
| **集市信任** | `POST /api/setting/setBazaar {"trust":true}` | 新建工作区默认 `trust=false`，此时 `/api/petal/loadPetals` **返回空数组**，插件目录和 `petals.json` 都在也没用。不要误判成「插件不兼容」 |
| **隔离工作区** | 独立 `--workspace`（或容器挂载全新的空目录） | 不要用真实笔记工作区；本会话所有验证都在 `/tmp/siyuan-verify-*` 里 |
| **版本记录** | `POST /api/system/version` | 镜像 tag 不等于内核版本，以 API 返回为准 |

## 1. 安装与启用

1. 把构建产物放进 `<workspace>/data/plugins/<plugin-name>/`（`plugin.json` 与 `index.js` 同级）。
2. 写 `data/storage/petal/petals.json` 的启用记录（`name`/`displayName`/`version`/`enabled:true` 必填）。
3. 重启容器后调用 `POST /api/petal/loadPetals {"frontend":"desktop"}`，**列表里必须出现该插件**。

通过标准：`loadPetals` 含该插件且 `incompatible` 为 false；`/plugins/<name>/plugin.json` 返回 200。

## 2. 判定项

每条都给「怎么做 → 通过标准」。

| # | 判定项 | 怎么做 | 通过标准 |
|---|---|---|---|
| 1 | 块公式渲染 | 建含 `$$\n\t{a^2+b^2=c^2}\n$$` 的文档 | 数学块有 `data-render-typst`、**无** `data-typst-katex-fallback`、预览 shadow 内存在 `<svg>`（属性级记录见 rendering 收据 `attributeEvidence`） |
| 2 | 行内公式 | 段落里放 `$\t{a+b}$` | `span[data-type~="inline-math"]` 同样置位且有 SVG |
| 3 | 困难公式 | 矩阵、大分数、积分、CJK 文本各一 | 全部渲染，viewBox 非空 |
| 4 | 代码块预览 | 给代码块设 `data-typst-block-view=preview` 后刷新 | 出现 `[data-typst-block-preview]` 宿主且 shadow 内有 SVG；块菜单出现三个插件项；点「下载代码块 SVG」应有下载。**陷阱**：调试钩子 `download(block,"svg")` 走数学选择器，会返回 `no-render`——这是钩子局限，不是功能缺陷 |
| 5 | PNG 选项 | 公式菜单 →「PNG 导出选项…」 | 默认 3×/透明；编号开关在无唯一编号时**禁用并带说明**；同倍率白底与透明底首像素 RGBA 分别为 `(255,255,255,255)` 与 `(0,0,0,0)` |
| 6 | 编号图像 | 给公式块加 `custom-typst-equation-label` 后重开选项 | 编号开关**可选**并显示「包含编号 (n)」；带编号比不带编号**宽 60 viewBox 单位**（12 间距 + 48 列宽），高度不变 |
| 7 | 文档导出 | 文档标题图标菜单 →「Typst 公式文档导出：…」 | 快照显示「成功 N/N · 失败 0」；紧凑 ZIP 含 `index.html`+`report.json`+`formula/*.svg` 且 HTML 无外部 http；便携 HTML 内联 SVG data URI 且无外部引用。**陷阱**：导出是**菜单 → 对话框 → 下载**三步，只点菜单不会下载 |
| 8 | 工具栏与档位 | 点 `#plugin_<name>_0` | 渲染档位往返切换，切换回来后公式重新渲染 |
| 9 | 预设备份/恢复 | 设置项里的备份盒（或界面） | 导出得到规范 `presets.json`；恢复后状态显示恢复规模、内核回读与备份一致、引用备份中宏的公式能编译 |
| 10 | 作用域隔离 | 备份里放文档作用域层，指向文档 A | 文档 A 的公式用该宏**成功**；文档 B 的同一公式**报 `unknown variable`**。差分才算证明 |
| 11 | 字体导入 | 字体导入框提交一个 TTF | `fonts.json` 出现记录（家族、区间数、base64 长度）；重载后 `__typstNextFonts.families()` 含该家族 |
| 12 | 插图写盘 | 公式菜单 →「保存为图片并插入」 | 提示给出 `assets/…png`；**登录宿主核对磁盘**：PNG 签名有效、尺寸非零、字节数与 sha256 可记 |

## 3. 内核契约（不需要浏览器）

```sh
node scripts/test/second-host-kernel-probe.mjs --base http://localhost:<port> --notebook <box-id>
```

通过标准：版本正确、`/api/file/getFile` 对缺失路径返回 **202 + code 404**、建文档并回读公式源成功。已在 3.8.10 与 3.8.12 上各跑过一次。

## 4. 明确不覆盖

- 移动端、macOS、PDF 原生链路、真实输入法与 IME。
- Windows 桌面仅覆盖 Microsoft Store 版 3.8.12 Electron 的加载、行内/块级渲染，以及实时文档打印（含 Typst SVG）与原生导出的公式行为；便携版、其它 Windows 版本、真实打印机、Word 成品、保存对话框与升级/回滚未覆盖。
- 设置面板的**点击穿透**：会话中用的是宿主注册的插件实例配合真实 DOM 事件，能证明处理器与内核 I/O 正确，但不等于「UI 一定点得到」。
- 升级/回滚只做过文件替换式演练，没有做打包安装与跨 schema 降级。
- 结果是**一台主机、两个镜像**（3.8.10 与 3.8.12），不能推广为「所有平台可用」。

## 4b. 每条判定项的证据文件

| 判定项 | 收据 |
|---|---|
| 1–3 渲染（块/行内/困难公式） | `evidence/E5-06/second-host-rendering-20261206.json` |
| 4 代码块预览与导出 | 同上 `codeBlockPreview` 段 |
| 5–6 PNG 选项与编号图像 | `evidence/E5-06/second-host-png-options-20261206.json` |
| 7 文档导出 | `evidence/E5-06/second-host-document-export-20261206.json`（3.8.12）、`evidence/E5-06/second-host-3810-floor-20261206.json`（3.8.10） |
| 8 工具栏与档位 | `evidence/E5-06/second-host-rendering-20261206.json` 的 `toolbarIntegration` |
| 9–10 预设备份与作用域隔离 | `evidence/E5-06/second-host-preset-backup-20261206.json` |
| 11 字体导入 | `evidence/E5-06/second-host-font-import-20261206.json` |
| 12 插图写盘 | `evidence/E5-06/second-host-asset-insert-20261206.json` |
| 内核契约（两版本） | `evidence/E5-06/second-host-kernel-probe-20261206.json`、`…-3810-20261206.json` |
| 升级/回滚演练 | `evidence/E6-02/second-host-upgrade-drill-20261206.json` |
| Windows 桌面加载与渲染（Store 3.8.12 Electron） | `evidence/E5-07/windows-desktop-store-20261210.json` |
| Windows 接管前的 PDF/HTML 对照、Markdown 源码与实时打印 | [E5-08](evidence/E5-08/REPORT.md) |
| Windows/Linux 3.8.12 原生 PDF / HTML (SiYuan) 成品；桌面浏览器宿主 ZIP 读回 | [E5-09](evidence/E5-09/REPORT.md) |
| 集市信任与安全上下文 | `evidence/E5-06/second-host-3810-floor-20261206.json` 的 `finding` 段、`evidence/E5-06/second-host-probe-20261206.json` 的 `correction` 段 |

没有对应收据的条目不应写进本清单；若新增判定项，请同时补收据与上表。

## 5. 两次真实事故（引以为戒）

1. `backends: ["linux"]` 在 alpine Docker 镜像里**不被接受**，插件不加载；加入 `"docker"` 后立即加载。本地任何测试都发现不了。
2. 「petal 列表为空」曾被归因为插件不兼容，实际是 `bazaar.trust=false`。同一个现象可以有两个完全不同的原因。

## 公式编辑器外观与设置导航（2026-12-12）

用官方 `b3log/siyuan:v3.8.12`、空白临时工作区和 Chromium 桌面 Web 前端验证。先解压 `package.zip` 并启用插件，保留默认动画。首次打开设置时不应提示迁移预设。

1. 在左侧切换分类，检查右侧只显示选中分类的标题和控件。搜索「字号」应只留下排版项。按 Esc 清空搜索后检查全部八组。窗口缩窄到 390 px 和 570 px 时，分类改用下拉菜单，外观页不应横向滚动。
2. 修改字号后取消，再打开确认原值未变。保存后刷新页面，确认新值仍在。恢复默认排版后，检查原先选用的字体是否保留。
3. 写入下面的块公式。每次打开公式框，等动画结束，先别打字或调整窗口。直接测量缩进线左缘与 `mat` 首字左缘的距离。后续输入会触发重绘，可能掩盖首次测量的偏差。

```text
\t{det(
    mat(1, 2; 3, 4) + alpha + beta + gamma + delta + epsilon + zeta
)}
```

在本次测试窗口中，行高倍率为 1.6。各组的行号栏、输入框和高亮层高度都相同。其他窗口的折行数可能不同。

| 字号 | 上下内边距 | 缩进线偏移设定与实测 | 三层高度 |
|---|---|---|---|
| 12 px | 4 px | 5 px | 65 px |
| 14 px | 8 px | 4 px | 104 px |
| 20 px | 12 px | 6 px | 152 px |
| 28 px | 16 px | 2 px | 257 px |

4. 把鼠标移出工具栏，美化、折叠和问题列表按钮仍应可见。右击美化按钮能看到空格和换行规则。折叠后标记留在行内，展开后行号恢复，源码保持原样。

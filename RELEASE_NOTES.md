# 0.1.5（未发布候选）

本次聚焦公式编辑体验；**未在真实 SiYuan 宿主上验收**，单测与无头 Chrome 证据见 `docs/engineering/evidence/UX-20261208/`。

- **行内公式不再被诊断撑成整行**：行内公式的编译错误/警告改为 shadow root 内的行内标记（完整诊断在 `title`/`aria-label` 与双击打开的草稿里），块级公式仍显示完整面板。
- **符号快捷建式**：正文里连续输入 `$$` 或 `￥￥` 时，借用宿主的 inline-mark 事务直接建立行内公式；整段只有符号时仍交给宿主建块公式。可在设置里关闭。
- **符号回退**：刚创建且仍为空的公式，`Backspace` / `Ctrl+Z` 会撤销创建并恢复原来的 `$$` / `￥￥`；块公式只走宿主撤销，没有安全兜底时不拦截。可在设置里关闭。
- **公式编辑缩进**：宿主公式编辑面板的 `Tab` / `Shift+Tab` 支持制表符或 2–8 空格缩进、多行选区缩进/反缩进；草稿对话框的 Tab 语义不变。
- **缩进对齐线**：公式编辑面板与草稿镜像层显示缩进竖线（可关闭），用 DOM Range 量取字符矩形，软换行/中文/比例字体不靠猜字宽。
- **公式历史记录（检查点）**：按可配置间隔保存公式源与上下文；公式编辑器右上角可查看/复制/恢复，设置里可按文档浏览与恢复。存储为有界分片（gzip + SHA-256 + base64，单文档/总量/条数/天数/文档数五维上限），支持超限淘汰与一键清空。
- **公式块消失的防御性修复**：宿主重建公式子树后，本插件不再把「容器被宿主移除」误判成自有变更；已认领但输出缺失的节点会做有次数上限的自愈重渲染。真实根因/原生复现仍待宿主门禁。

已知限制：未在 stock Linux / patched Web 上做原生点击/输入验收；历史恢复是「读—改—写—读回」而非原子 CAS；行内建式、缩进与历史分别依赖宿主接口与插件私有文件通道，失败时按文档中的 fail-closed 规则处理。

---

# 0.1.4

修复发布工作流里 `--verify npm-stage` 一行多出的引号（导致 publish 步骤 shell 解析失败）。功能与 0.1.3 相同。

# 0.1.3

修正发布管道：暂存树文件权限在写入时归一化为 0644，避免 GitHub Actions 工件上传/下载丢弃权限位后导致 `stageDigest` 在 publish 阶段不匹配。功能与 0.1.2 相同。

# 0.1.2

首个通过 CI 可信发布（OIDC provenance）的版本：与 0.1.1 功能相同，仅版本号前移以触发自动化发布链，并为后续版本固定 `latest` 语义。

# 0.1.1

纠正 0.1.0 的发布内容：0.1.0 在 npm 上发布的是源码树而不是插件包（缺 `index.js`、`typst-worker.mjs`、`fonts/`、`wasm/`）。
本版从 `npm-stage` 暂存树发布，内容为 67 个文件的插件包；同时新增 `prepublishOnly` 守卫，在仓库根执行 `npm publish` 会被直接拒绝。

# Typst Math 0.1.0 · Release candidate notes

**Status: local release preparation, not a published GitHub Release or an accepted SiYuan marketplace listing.**

## Identity and attribution

- New plugin/package/repository name: `siyuan-typst-math`.
- Current maintainer: LeonhardtHUST; target repository: https://github.com/LeonhardtHUST/siyuan-typst-math.
- Derived from Clouder0/siyuan-typst-plugin. GPL-3.0-only is unchanged; original source headers, illustrations and third-party terms are retained. See [CREDITS](./CREDITS.md) and [LICENSE](./LICENSE).
- Next is a new marketplace package, not a replacement of the original listing. No download statistics are automatically transferred.

## Changes included in this candidate

- Isolate the Next style element, renderer registration and `window.__typstNextRenderMode` from the old plugin's runtime identifiers.
- Keep the existing math content syntax and document attributes; no automatic note or old-setting migration.
- Preserve mathematical SVG ink extending beyond the original viewport and remove excess minimum block height after successful measurement.
- Serialize compiler/query/render operations and clean temporary sources in `finally`; guard against stale results and allow retry after infrastructure failures.
- Bound successful render caching by entries and UTF-8 bytes; separate inline/block/raw context identities.
- Show bounded diagnostic text without interpreting diagnostic HTML. Retain an explicitly stale last-good preview after failure.
- Verify all 23 fonts and two WASM binaries against the local SHA-256/size lock before downloaded bytes are placed on disk; provide a download-free offline build path.
- Accompany the package with credits, root GPL and available font/SDK legal texts; add local candidate consistency checks and an explicit release workflow.

## WASM source notices

The compiler and renderer include MPL-2.0 components. The links below identify the exact upstream crate versions used in this candidate, not the crates' latest versions. The [bundled third-party notices](./licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt) identify the applicable terms.

| Component | Exact upstream source distribution |
|---|---|
| `resvg` 0.43.0 | [Crates.io source](https://crates.io/api/v1/crates/resvg/0.43.0/download) |
| `usvg` 0.43.0 | [Crates.io source](https://crates.io/api/v1/crates/usvg/0.43.0/download) |
| `rpds` 1.1.1 | [Crates.io source](https://crates.io/api/v1/crates/rpds/1.1.1/download) |
| `archery` 1.2.1 | [Crates.io source](https://crates.io/api/v1/crates/archery/1.2.1/download) |
| `option-ext` 0.2.0 | [Crates.io source](https://crates.io/api/v1/crates/option-ext/0.2.0/download) |

The exact WASM corresponding-source bundle, including local build changes, is a separate distribution requirement. A verified public download for that bundle is required before publishing this candidate; this local document is not a source offer for the complete WASM build.

## Migration

Disable the old plugin before enabling Next for the same documents. The installation directory and private settings namespace change with the package name. Existing `\t{}` / `\traw{}` formulas and custom document attributes remain readable; old settings are neither copied nor deleted. Back up your workspace and validate in a disposable workspace first.

## Verification scope

Earlier worktree snapshots passed 386 Node tests, full TypeScript checking, offline construction and JS/WASM ABI checks. The real pre-rename candidate rendered fixed formulas in an isolated Chrome mock host: the single-line block was about 34.9 CSS px with about 8 px of space above and below, and the Riemann/Lebesgue example's ink was inside its expanded viewBox. These historical results do not validate a new identity build until its own checks have run.

Large synthetic fixed-template tests compiled 3200 unique formulas across five runs and 3000 repeated positions across five runs. These are compiler baselines, not host editing latency, mobile memory or completed platform acceptance.

## Known release gates

- Successful SVG script/event/URL sanitization is not complete. Do not treat diagnostic text safety as a complete SVG security boundary or run untrusted Typst in a sensitive workspace.
- The legacy SDK uses JavaScript dynamic evaluation. A strict-CSP browser fixture failed safely; an explicitly authorized local compatibility fixture does not establish a safe global production CSP configuration.
- Worker execution, hard timeouts, priority/subscriber-aware scheduling, complete resource dependency invalidation and the planned editing/resource workflows are not all implemented.
- Stock/patched SiYuan, exports/printing, mobile and the minimum application version still need the published support matrix's actual host checks. Metadata selectors are not an all-platform certification.
- Clean frozen-lock dependency installation and remaining transitive/source/notice obligations require release review.
- The public target repository was not confirmed accessible on 2026-11-16. No repository creation, commit, tag, push, public Release, Bazaar PR or production deployment is part of this preparation.

See [MARKETPLACE](./MARKETPLACE.md) for the approval boundaries and submission checklist. Do not label this candidate as marketplace-ready until its outstanding security, compatibility and redistribution gates have been explicitly reviewed.

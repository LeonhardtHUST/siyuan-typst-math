# 随包组件与 GPL-3.0-only 的兼容性工程分析（E0-04）

> 记录日期：2026-11-17（Asia/Shanghai）。对象：E0-04 最终本地候选包，身份与路径见 [E0-04 签收证据](../engineering/evidence/E0-04/sign-off.json)。
> **这是工程核对，不是法律意见。** 它只回答两件事：每个随包组件的许可证是什么、本插件分发时要履行哪些可见义务，以及这些义务现在是否已经落到包里。不构成合规认证；正式公开发布前，如需法律结论，应另请专业人士确认（总计划 E6-02）。

## 1. 插件本身

- 插件许可证是 **GPL-3.0-only**，继承自原作者 Clouder0 的原项目和 frostime 的模板初始提交（模板当时也声明 GPL-3.0-only，见 [CREDITS.md](../../CREDITS.md) §8）。根目录 GPL 全文随包，位于 `LICENSE`。
- 设计参考 obsidian-typst-mate（Apache-2.0）**没有复制任何代码**（OBL-08）。将来若移植代码，Apache-2.0 可以单向并入 GPLv3 作品，但必须保留其版权行、许可文本和 NOTICE（如有），并说明改动。

## 2. 被打进 JS 产物的第三方代码

依据 sourcemap 构成分析，见 [bundle-composition.json](../engineering/evidence/E0-04/bundle-composition.json)。

| 组件 | 进入哪个产物 | 许可证 | 与 GPLv3 的关系 | 本插件的义务 | 当前状态 |
|---|---|---|---|---|---|
| `@myriaddreamin/typst.ts` 0.6.1-rc3 | `typst-worker.mjs` | Apache-2.0 | FSF 认定 Apache-2.0 与 GPLv3 兼容（单向） | 随附许可文本；保留 NOTICE（包内没有）；不暗示背书 | 已随附 `licenses/typst-sdk/LICENSE`，与包内 LICENSE 逐字节相同 |
| `@myriaddreamin/typst-ts-renderer`、`typst-ts-web-compiler` 0.6.1-rc3（JS 胶水） | `typst-worker.mjs` | Apache-2.0（仅 manifest 声明） | 同上 | 同上 | 随附的是同一 SDK 家族的 Apache-2.0 原文；两个包没有自己的 LICENSE 文件（OBL-13，open） |
| `idb` 7.1.1（typst.ts 的传递依赖） | `typst-worker.mjs` | ISC | 宽松许可，与 GPL 兼容 | 所有副本中保留版权和许可声明 | 2026-11-17 已随附 `licenses/idb/LICENSE`（OBL-12） |
| 本仓 `src/` | `index.js`、`typst-worker.mjs` | GPL-3.0-only | — | 提供对应源码 | 源码公开仓库是发布前提，本次只做本地候选，未发布 |

打包时只做 tree-shaking 和压缩，没有修改上述第三方代码的语义，许可文本随包。压缩后的代码是否属于 Apache-2.0 §4(b) 所说的“修改过的文件”需要另行标注，属于法律解释，本文不下结论；如需稳妥，可在发布说明中注明这些文件经过打包和压缩。

## 3. 作为独立文件随包分发的二进制和数据

| 组件 | 许可证 | 分析 | 当前状态 |
|---|---|---|---|
| `typst_ts_web_compiler_bg.wasm`、`typst_ts_renderer_bg.wasm` | 包声明 Apache-2.0；内含多种许可的 Rust crate，见 §3.1 | 运行时由 Worker 载入的独立文件 | 字节与 npm 发布一致，registry 签名已校验（OBL-02）。crate 级清单与原文已随附（§3.1） |
| Libertinus Serif（6 个） | OFL-1.1，含保留字体名 | 字体是随程序分发的独立数据文件，属于聚合，不受 GPL 传染；OFL 明确允许与软件捆绑再分发，但不得单独售卖字体，并须附带版权和许可 | 包内有 `licenses/typst-assets/NOTICE`；字体未修改，不涉及保留字体名问题 |
| New Computer Modern（7 个） | GUST Font License 1.0 | 同为聚合；GUST 1.0 基于 LPPL，允许原样再分发 | 包内有 NOTICE 对应章节 |
| DejaVu（4 个） | Bitstream Vera / Arev 条款，DejaVu 改动属公有领域 | 允许原样捆绑再分发，须保留版权声明 | 包内有 NOTICE 对应章节 |
| Inria Serif（4 个） | OFL-1.1 | 同 Libertinus | 包内有 `licenses/typst-dev-assets/NOTICE` |
| Roboto（1 个） | Apache-2.0 | 兼容 | 包内有 NOTICE 对应章节 |
| Noto Serif CJK SC（1 个，全量） | OFL-1.1 | 同 Libertinus | 包内有通用 OFL 正文、字体自身 name 表的版权转录，以及 2026-11-17 起的上游原 LICENSE（OBL-01） |

### 3.1 两个 WASM 里编入了什么

清单见 [wasm-crates.json](wasm-crates.json)。方法：在 typst.ts 源码提交 `6b489ea8…`（npm gitHead 与 tag `v0.6.1-rc3` 一致）上，用 `cargo tree --locked`、wasm32 目标和 npm 构建脚本的 feature（编译器 `web,misc`，渲染器 `web`）解析依赖，并用二进制里的路径字符串交叉核对。WASM 没有重新构建，所以这是与 npm 版本对应的源码树清单，不能证明二进制正是由它构建出来的。

- **Typst 本体**：Myriad-Dreamin 分叉提交 `f238f4e5`，Apache-2.0。它的 NOTICE 列出了部分 MIT 来源的代码；按 Apache-2.0 §4(d)，NOTICE 已原样随附在 `licenses/typst/NOTICE`。这份 NOTICE 与 typst/typst v0.13.1 的逐字节相同。
- **宽松许可 crate**：链接进 WASM 的 328 个（含标准库）中，绝大多数是 MIT、Apache-2.0、BSD、ISC、Zlib、Unlicense、0BSD 及其组合。另有 Unicode-3.0 的 ICU4X 系列，以及 CC0-1.0 的 `notify`。这些都与 GPLv3 兼容，义务是保留版权和许可声明；原文汇总在 `licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt`。qcms、numerals 的发布 crate 没有附带声明，已从上游提交补取（`supplemental/`）。seahash（MIT）的发布 crate 里没有任何许可文件；2026-11-17 直连上游仓库（raw 文件、REST API、项目页）全部返回 HTTP 403 的人机验证页，最后从 Internet Archive 回放的上游 master 归档取得 LICENSE，随附在 `supplemental/seahash-4.1.0-LICENSE`（1023 B，sha256 23f18e03…，LF 换行）。这份 LICENSE 只有 MIT 许可正文，没有版权行；上游可查到的归属只有 Cargo.toml 的 authors（ticki、Tom Almeida）。归档 master 与发布 crate 的 13 个源文件逐字节相同，Cargo.toml 与 crate 内的 Cargo.toml.orig 也逐字节相同，两者只差这一个 LICENSE。随后 lead 经 GitLab REST API 查到来源：上游提交 3088c5c9（“fix: add missing MIT license text”，2023-10-24）以发布提交 94b632 为直接父提交，只新增了这份 LICENSE；按该提交 diff 重建的文件与随附文件逐字节相同（git blob 31aa7938…）。也就是说，它是维护者在 v4.1.0 发布后为未改动的源码补上的 MIT 正文，发布提交本身不含 LICENSE。随附文本不等于义务关闭：仍需发布者确认“后补的 LICENSE 加上 Cargo authors 归属”可行，才谈得上满足 MIT 的声明要求，该项继续挂在 E6-02 的公开分发条件上。
- **MPL-2.0（文件级弱 copyleft）**：`resvg` 0.43.0、`usvg` 0.43.0、`rpds` 1.1.1、`archery` 1.2.1、`option-ext` 0.2.0。其中前三个在编译器 WASM 的二进制里能找到路径证据。这些 crate 都没有 “Incompatible With Secondary Licenses” 声明，因此按 MPL-2.0 §3.3 可与 GPL 组合。以可执行形式分发时，MPL-2.0 §3.2 要求告知接收者如何取得 MPL 部分的源码。随包的 `THIRD-PARTY-LICENSES.txt` 在每个 crate 的块头写明了名称和版本，对应源码就是 crates.io 上这几个版本的发布包（例如 https://crates.io/crates/resvg/0.43.0 ）。块头能否算作充分的告知，属于发布义务，由 **E6-02** 在公开发布前落实，例如在发布说明里给出明确的源码地址。
- **GPL-2.0-or-later 数据**：hypher 0.1.5 默认启用 `full`，所以编入了全部 35 种语言的断字模式，其中斯洛伐克语模式（Jana Chlebíková，1992）按 **GPL-2.0-or-later** 授权。“or later” 允许按 GPLv3 使用，与本插件的 GPL-3.0-only 兼容。但按 GPLv3 §6，以目标码形式分发 WASM 时，“对应源码”应包括生成它的全部源码：typst.ts@6b489ea8、按其 Cargo.lock 锁定的全部 crate 以及构建脚本，而本仓库并不包含这些。这是公开分发时由 E6-02 落实的义务：应按实际分发方式核对 GPLv3 §6 的适用条件、对应源码范围及交付办法。仅放本仓库 URL 或任意书面承诺不能自动认定已履约；需要提供或依法安排获取生成该 WASM 所需的源码、数据及构建脚本。本次只做本地验证，未获公开分发授权。模式文件的提交和路径见 supplemental/SOURCE.json；固定提交为 typst/hypher@6b40344866f2，GPL 的 patterns/hyph-sk.tex 的字节、SHA-256 与获取命令见 CORRESPONDING_SOURCE.md §2。其余模式是 LPPL、MIT、BSD-3 或“保留声明即可自由分发”的条款；声明都已原样随附。模式未修改，所以不触发 LPPL 对修改版本的改名要求。
- **CC BY-SA 3.0 数据**：hayagriva 启用了 `archive` feature，编译器 WASM 里内嵌了来自 Zotero 的 CSL 引用样式和 locale；hayagriva 的 NOTICE（已随附）写明它们适用 CC BY-SA 3.0。工程分析把未改动的样式数据按“汇编（Collection）”理解，认为 ShareAlike 与程序代码可能有不同的适用范围。**发布者已于 2026-11-17 接受这一汇编解读**（`docs/engineering/PUBLICATION_POLICY.json` 的 publisherDecisions，OBL-14），附带的条件是随附一份经核对的样式与 locale 署名清单。该清单已于 2026-11-17 生成在 `licenses/wasm-third-party/csl-attribution/`：`ATTRIBUTION.md` 逐条列出 81 个样式和 56 个 locale 的 title、CSL id、作者/贡献者、rights 原文与链接，`SOURCE.json` 记录 crate 下载 URL、字节数、SHA-256、条目计数、提取方法和上游没有提供的字段。清单直接从 hayagriva 0.8.1 crate 内的 `archive/*.cbor` 解码 `<info>` 得到（crate 343788 字节，sha256 `95490755…`，与 crates.io 公布的 checksum 一致）；81 个样式 id 与 56 个 locale 词条都已在编译器 WASM 中核对，渲染器 WASM 里没有这部分数据。署名清单随附不关闭这项义务：CBOR 是 hayagriva 用 citationberg 把上游 CSL 重新编码的结果，不能宣称与 Zotero XML 逐字节相同；归档时点的上游提交没有记录；样式也没有被重新标成 GPL。**这条待独立复核（OBL-14）。** 上游 Typst 自身也以同样方式分发这些数据。补齐署名本身不代表其他兼容性或分发条件均已满足。

## 4. 不随包分发的组件

- 开发依赖（共 302 个锁条目，见 [sbom.json](sbom.json)）只在构建机上运行，不进入产物。其中需要人工留意的许可证有：`argparse`（Python-2.0）、`caniuse-lite`（CC-BY-4.0 数据，供构建工具使用）、`jszip`（MIT 或 GPL-3.0-or-later 双许可，供打包 ZIP 用）。它们只影响构建，不产生分发义务。
- `siyuan` 是宿主提供的外部模块（rollup `external`），不打包。
- `solid-js` 只被未导入的 `src/libs/dialog.ts` 使用，已被 tree-shaking 移除；若将来启用该对话框，需要重新做构成分析并随附 MIT 声明。
- `@myriaddreamin/typst-all-in-one.ts` 只被脚本和测试使用，进入产物的字节为 0。

## 5. 尚未引入、按阶段把关的组件

总计划中的 LaTeX↔Typst 转换器（E3-02）、Universe 包（E3-04）、用户字体（E3-05）、CeTZ / Fletcher / Lilaq 等图形包（E3-07）、编辑器 CodeMirror（E2-02）目前**都没有引入**。引入任何一个之前，都要按本文件第 2、3 节的列逐项登记：许可证、进入哪个产物、义务、随附文本，并在 `check-release` 的必需法律文本清单中登记。用户自行下载的 Universe 包和导入的字体，不随插件分发，但要在界面中提示其许可。

引入前预筛（2026-11-17，按 GitHub 仓库级许可识别，只供规划参考，引入时要按固定版本重新核对）：CeTZ 为 LGPL-3.0，可与 GPLv3 组合，但要保留 LGPL 文本并允许替换；Fletcher 为 MIT；Lilaq 为 MIT；mitex 为 Apache-2.0；tex2typst 为 Apache-2.0。

## 6. 结论与未关闭项

- 当前候选包里，每个随包的第三方 JS 包、字体和 WASM 内 crate 都有对应的许可文本或声明。seahash 的上游 MIT 文本已在 2026-11-17 取得并随附（文本来自 Internet Archive 回放的上游 master 归档，直连上游被人机验证拦截；无版权行，归属取自 Cargo.toml authors），但取得文本不等于义务关闭，发布者确认之前它仍是公开分发前的未关闭项。没有发现与 GPL-3.0-only 不兼容的**代码**许可证。
- 编译器 WASM 内嵌的 CC BY-SA 3.0 CSL 样式数据：发布者已于 2026-11-17 接受“汇编（Collection）”解读，样式与 locale 的署名清单（81 个样式、56 个 locale）已随附在 `licenses/wasm-third-party/csl-attribution/`，待独立复核（详见 §3.1，OBL-14）。
- 仍然 open：两个 SDK 子包没有自己的 LICENSE 文件（OBL-13）；seahash 文本已随附，发布者已于 2026-11-17 确认“上游提交 3088c5c9 补上的 LICENSE + Cargo authors 归属”可接受；WASM 没有从源码复现构建；不作整体法律合规认证（OBL-07）。

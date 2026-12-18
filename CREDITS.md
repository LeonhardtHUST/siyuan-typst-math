# CREDITS / 鸣谢与第三方许可说明

> 项目：SiYuan Typst Math（包名 `siyuan-typst-math`）
> 仓库：https://github.com/LeonhardtHUST/siyuan-typst-math
> 当前维护者：LeonhardtHUST
> 本文件记录项目归属、派生关系、随包第三方组件与许可文本位置；它是工程记录，不是法律意见，也不构成合规认证。

## 1. 项目身份与维护

- 本仓是 **SiYuan Typst Math**，用于在思源笔记中实验性渲染 Typst 公式；仍与思源 DOM 耦合，属于实验性项目。详见 [README.md](README.md)（简体中文，第一语文）与 [README.en.md](README.en.md)（English, en-GB，第二语文）。
- 当前维护者：**LeonhardtHUST**。包身份、仓库地址与许可字段见 [package.json](package.json)；思源插件清单见 [plugin.json](plugin.json)。
- 原始项目：**Clouder0 / siyuan-typst-plugin**（https://github.com/Clouder0/siyuan-typst-plugin ）。本仓是其派生延续（fork/continuation），不是 Clouder0 官方发布，也不表示原作者为后续改动背书。
- 维护者与上游关系以 [package.json](package.json) 的 `author`、`contributors`、`repository` 字段和 git 历史为准；本文件不修改任何既有版权头。

## 2. 派生关系、版权与署名

- git 历史显示：初始提交由 **Clouder** 于 2025-09-21 创建；2025-09-22 的提交 `dc22ed6` 将项目身份改为 `siyuan-typst-plugin`，其 Git 作者名仍为 Clouder；2025-09-24 的提交 `6360878` 使用 Clouder0 作者名。此后由 LeonhardtHUST 继续维护。原始提交与作者信息保留在历史中。
- 本仓保留原项目的版权声明、文件头和许可证，不把历史代码重新署名为新作者，也不声称全部代码为当前维护者原创。
- 历史来源至少包括 Clouder0 的原项目与 frostime 的插件模板/脚手架（见第 8 节的文件头证据）；因此不能笼统写成全部由 Clouder0 创作，也不能把模板版权头当作可删除的注释。
- [README.md](README.md) 与 [README.en.md](README.en.md) 保留原项目说明图片，使用本地 `asset/` 副本并在图旁注明原项目归属；原仓库链接作为来源保留，不表示本仓由上游当前维护。
- 再分发或再派生时，请同时遵守本仓 GPL-3.0-only 与原项目/第三方的许可及署名要求。

### 2.1 继承的原项目视觉素材

- [asset/typst_showcase.png](asset/typst_showcase.png) 与 [asset/display-style.png](asset/display-style.png) 是原项目的 README 示例图，随派生仓保留；其版权归属不因 fork 改变。README 现引用本仓本地副本，并在图旁标注原项目归属及“非 Next 验收截图”，不得把它们描述成本 fork 的实测结果。当前 `asset/` 是源码素材，是否进入发布包由构建配置决定，本文件未实测。
- [icon.png](icon.png) 是继承的原插件图标素材，本 fork 未据此创作新 branding；版权与来源仍归原项目。
- [preview.png](preview.png) 是 2026-12-09 在 stock SiYuan 3.8.10（browser-desktop，临时容器）上截取的 1024×768 实机图，展示公式块行号、语法高亮和 Typst 实时预览；由本 fork 制作，不使用原项目预览素材。原始预览与 [asset/typst_showcase.png](asset/typst_showcase.png) 仍保留在 Git 历史中。
- 上述图片未发现单独的许可声明，按原项目仓库许可与历史保留；本文件不为它们另立新许可，也不宣称已对图片逐张做法务审查。

## 3. 许可证继承

- 根 [LICENSE](LICENSE) 为 GNU General Public License v3 全文；自初始提交以来未被本维护线修改（当前工作树对该文件无 diff）。
- [package.json](package.json) 的 `license` 字段为 **GPL-3.0-only**；本仓延续该许可，未改为其他许可证，也未删除原许可文本。
- [public/LICENSE](public/LICENSE) 是根 GPL 文本的逐字节副本（35,149 字节，SHA-256 前缀 `3972dc97…`），用于让构建产物也携带 GPL 文本；来源见 [noto-cjk/SOURCE.json](public/licenses/noto-cjk/SOURCE.json)。
- 第三方组件仍受各自许可证约束；GPL-3.0-only 不会替换、覆盖或重新许可这些组件。

## 4. Typst 语言、编译器与 typst.ts SDK

- Typst 语言与编译器由上游 typst/typst 项目按 **Apache-2.0** 发布（https://github.com/typst/typst ）。本插件不包含其 Rust 源码，但随包的编译器 WASM **就是 Typst 及其 Rust 依赖编译后的目标代码**。typst.ts 0.6.1-rc3（源码提交 `6b489ea8…`）使用的是 Myriad-Dreamin 的 Typst 分叉，提交 `f238f4e5…`（tag `typst.ts/v0.6.0`，版本 0.13.1）。该提交的 [NOTICE](public/licenses/typst/NOTICE) 与 [LICENSE](public/licenses/typst/LICENSE) 已逐字节随附，来源见 [typst/SOURCE.json](public/licenses/typst/SOURCE.json)。
- 两个 WASM 编入的全部 crate（并集 314 个，另含 Rust 1.88.0 标准库 14 个）已按 `cargo tree --locked`、wasm32 目标与 npm 构建所用 feature 逐个清点，清单见 [wasm-crates.json](docs/licenses/wasm-crates.json)。各 crate 的许可证与 NOTICE 原文汇总在 [THIRD-PARTY-LICENSES.txt](public/licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt)。发布的 crate 源码里缺失、从上游补取的声明在 [supplemental/](public/licenses/wasm-third-party/supplemental/SOURCE.json)，包括 qcms、numerals，以及 hypher 编入的 35 份断字模式声明。其中没有 GPL 许可的程序代码；但斯洛伐克语断字模式**数据**按 GPL-2.0-or-later 授权并已编入，另有 5 个 MPL-2.0 crate 和 CC BY-SA 3.0 的 CSL 样式数据，详见 [compatibility-analysis.md](docs/licenses/compatibility-analysis.md) §3.1。
- 本仓安装并声明了 4 个 `@myriaddreamin` 包（版本均为 0.6.1-rc3，均声明 Apache-2.0）：

| 包 | 已安装包声明 | 附带许可文本 | 随包二进制/说明 |
| --- | --- | --- | --- |
| `@myriaddreamin/typst.ts` | Apache-2.0 | 有 LICENSE（11,548 B；`1e7bedec…`） | 其 JS 被打进插件 bundle；未见 NOTICE |
| `@myriaddreamin/typst-all-in-one.ts` | Apache-2.0 | 有 LICENSE（与上一行字节相同） | 只被仓库脚本和测试使用，进入插件产物的字节为 0 |
| `@myriaddreamin/typst-ts-renderer` | Apache-2.0 | 仅 manifest 声明，包内无 LICENSE/NOTICE | 附带 [typst_ts_renderer_bg.wasm](public/wasm/typst_ts_renderer_bg.wasm) |
| `@myriaddreamin/typst-ts-web-compiler` | Apache-2.0 | 仅 manifest 声明，包内无 LICENSE/NOTICE | 附带 [typst_ts_web_compiler_bg.wasm](public/wasm/typst_ts_web_compiler_bg.wasm) |

- 随附 SDK 许可正文：[typst-sdk/LICENSE](public/licenses/typst-sdk/LICENSE)；来源与逐包核对记录：[typst-sdk/SOURCE.json](public/licenses/typst-sdk/SOURCE.json)。
- **边界**：这 4 个包的 Apache-2.0 是包发布者的声明，不是 WASM 内全部内容的许可；WASM 内容以上面的 crate 清单为准。两个 WASM 没有从源码复现构建，所以清单对应的是与 npm 版本匹配的源码树，不能证明二进制正是由它构建出来的。不要把 SDK 文本当作编译器全部依赖的合规结论。

## 5. 随包字体（23 个文件）

| 字体家族 | 随包文件（通配） | 声明的许可 | 随附文本/声明范围 |
| --- | --- | --- | --- |
| Libertinus Serif | 6 个 `public/fonts/LibertinusSerif-*.otf` | SIL OFL 1.1 | [typst-assets/NOTICE](public/licenses/typst-assets/NOTICE) 的 Libertinus 段 |
| New Computer Modern | 7 个（`NewCM10-*` 4 个 + `NewCMMath-*` 3 个） | GUST Font License 1.0 | 同一 NOTICE 的 GUST 段；不是 OFL |
| DejaVu Sans Mono | 4 个 `public/fonts/DejaVuSansMono-*.ttf` | Bitstream Vera + Arev 复合条款 | 同一 NOTICE 的 Bitstream/Arev 段 |
| Inria Serif | 4 个 `public/fonts/InriaSerif-*.ttf` | SIL OFL 1.1 | [typst-dev-assets/NOTICE](public/licenses/typst-dev-assets/NOTICE) 的 Inria 段 |
| Roboto | 1 个 [Roboto-Regular.ttf](public/fonts/Roboto-Regular.ttf) | Apache-2.0 | 同一 NOTICE 的 Apache-2.0 段 |
| Noto Serif CJK SC | 1 个 [NotoSerifCJKsc-Regular.otf](public/fonts/NotoSerifCJKsc-Regular.otf) | OFL-1.1（上游固定提交的 SPDX 声明） | [noto-cjk/LICENSE](public/licenses/noto-cjk/LICENSE) + [COPYRIGHT](public/licenses/noto-cjk/COPYRIGHT) |

- 计数与逐文件清单见 [SOURCES.json](public/licenses/SOURCES.json) 的 `pluginBundle[]` 及 [third-party-inventory.json](docs/licenses/third-party-inventory.json)。
- 字体字节的本地 SHA-256 锁在 [assets-lock.json](scripts/assets-lock.json)；除 Noto 有一个官方 SPDX 清单哈希匹配外，本地哈希只证明本地文件身份，不等于上游来源认证。
- Noto 的 `noto-cjk/LICENSE` 是**通用 OFL 1.1 正文**（从 typst-assets NOTICE 的原字节范围提取），不是 Noto 官方 LICENSE 原件；[COPYRIGHT](public/licenses/noto-cjk/COPYRIGHT) 转录自字体自身 name 表。不要把 dev-assets 的 Noto 子集声明套到这份全量 CJK 字体上。
- 2026-11-17 起另随附 Noto 上游原文件 [noto-cjk/upstream/LICENSE](public/licenses/noto-cjk/upstream/LICENSE)：取自 `notofonts/noto-cjk` 固定提交 `f8d15753…` 的 `Serif/LICENSE`，逐字节复制。它与上面的通用正文条款相同，只多了 5 行前言，换行位置也不同；来源记录见 [noto-cjk/SOURCE.json](public/licenses/noto-cjk/SOURCE.json) 的 `upstreamOriginalLicenseFile`。
- 2026-11-17 的[上游字节比对](docs/engineering/evidence/E0-04/upstream-identity.json)以当时的资产锁（SHA-256 `5e136008…`）为准。23 个字体和 2 个 WASM 当时均与上游发布文件一致。
- 当前插件使用带编译警告补丁的编译器 WASM。npm 上游原件的 SHA-256 以 `5343822b` 开头，当前锁定的重建文件为 `4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295`。补丁及配套胶接代码见 [COMPILER-REBUILD.json](public/licenses/typst-sdk/COMPILER-REBUILD.json)。渲染器 WASM 仍采用锁定的上游版本。
- 字体声明覆盖的是上游 NOTICE 所声明的组件/路径；本插件实际只分发 `pluginBundle[]` 中列出的 23 个字体文件。未分发的 IBM Plex、PT Sans、Ubuntu、Fira Math、Twitter Color Emoji、ICC、syntaxes/theme 等见 `explicitExclusions[]`。

## 6. 随附法律文本与路径

本文件同时随源码和候选包分发。指向 `src/`、`scripts/`、`docs/`、`package.json`、`public/` 的链接用于定位源码记录，不表示这些开发文件都在发行包中。Vite 默认将 `public/X` 复制成产物根 `X`（见 [vite.config.ts](vite.config.ts)），因此离线发行包的法律文本路径为下表第二列的 `licenses/...` 或根 `LICENSE`；发版前必须实际核对包内文件与摘要。

| 源码路径（root-relative link） | 预期包内路径 | 文本/用途 | 字节 / SHA-256 前缀 |
| --- | --- | --- | --- |
| [public/LICENSE](public/LICENSE) | `LICENSE` | 根 GPL-3 文本副本 | 35,149 / `3972dc97…` |
| [typst-assets/LICENSE](public/licenses/typst-assets/LICENSE) | `licenses/typst-assets/LICENSE` | Apache-2.0（资产仓自身内容，不重许可字体） | 9,723 / `62c7a1e3…` |
| [typst-assets/NOTICE](public/licenses/typst-assets/NOTICE) | `licenses/typst-assets/NOTICE` | 字体逐家族声明 | 22,100 / `e33cd2ec…` |
| [typst-dev-assets/LICENSE](public/licenses/typst-dev-assets/LICENSE) | `licenses/typst-dev-assets/LICENSE` | Apache-2.0（资产仓自身内容） | 9,723 / `62c7a1e3…` |
| [typst-dev-assets/NOTICE](public/licenses/typst-dev-assets/NOTICE) | `licenses/typst-dev-assets/NOTICE` | Inria/Roboto 等声明 | 42,509 / `731867d8…` |
| [noto-cjk/LICENSE](public/licenses/noto-cjk/LICENSE) | `licenses/noto-cjk/LICENSE` | 通用 OFL 1.1 正文（非 Noto 原件） | 4,128 / `ebc10907…` |
| [noto-cjk/COPYRIGHT](public/licenses/noto-cjk/COPYRIGHT) | `licenses/noto-cjk/COPYRIGHT` | Noto 名称表版权/商标/许可声明 | 678 / `9fb94a8b…` |
| [noto-cjk/upstream/LICENSE](public/licenses/noto-cjk/upstream/LICENSE) | `licenses/noto-cjk/upstream/LICENSE` | Noto 上游原 LICENSE（固定提交 `Serif/LICENSE`） | 4,301 / `6a73f954…` |
| [typst-sdk/LICENSE](public/licenses/typst-sdk/LICENSE) | `licenses/typst-sdk/LICENSE` | Apache-2.0（来自已安装 typst.ts 包） | 11,548 / `1e7bedec…` |
| [idb/LICENSE](public/licenses/idb/LICENSE) | `licenses/idb/LICENSE` | ISC（`idb` 7.1.1，typst.ts 的传递依赖，被打进 `typst-worker.mjs`） | 776 / `873a2f33…` |
| [brotli-dec-wasm/LICENSE-MIT.txt](public/licenses/brotli-dec-wasm/LICENSE-MIT.txt) | `licenses/brotli-dec-wasm/LICENSE-MIT.txt` | MIT（`brotli-dec-wasm` 2.3.2 运行期 Brotli 解码器；仅解码，不压缩） | 1,081 / `e896322d…` |
| [brotli-dec-wasm/LICENSE-Apache.txt](public/licenses/brotli-dec-wasm/LICENSE-Apache.txt) | `licenses/brotli-dec-wasm/LICENSE-Apache.txt` | Apache-2.0（同包的另一许可分支；声明为 `MIT OR Apache-2.0`，两份全文均随附） | 11,357 / `c71d239d…` |
| [typst/NOTICE](public/licenses/typst/NOTICE) | `licenses/typst/NOTICE` | Typst 分叉 `f238f4e5` 的 NOTICE（Apache-2.0 §4(d)） | 3,765 / `c7d2272e…` |
| [typst/LICENSE](public/licenses/typst/LICENSE) | `licenses/typst/LICENSE` | Typst 分叉 `f238f4e5` 的 Apache-2.0 | 9,723 / `62c7a1e3…` |
| [THIRD-PARTY-LICENSES.txt](public/licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt) | `licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt` | 两个 WASM 编入的全部 crate 的许可证/NOTICE 原文汇总（含已插入的补充声明） | 3,663,367 / `25413c5c…` |
| [hypher 断字模式声明](public/licenses/wasm-third-party/supplemental/hypher-0.1.5-pattern-notices.txt) | `licenses/wasm-third-party/supplemental/hypher-0.1.5-pattern-notices.txt` | 35 份模式文件开头的版权/许可注释，原样摘录 | 129,484 / `0b3df9f1…` |
| [qcms COPYING](public/licenses/wasm-third-party/supplemental/qcms-0.3.0-COPYING) | `licenses/wasm-third-party/supplemental/qcms-0.3.0-COPYING` | qcms 0.3.0 MIT 版权声明（发布的 crate 未附带） | 1,121 / `36d847ae…` |
| [numerals LICENCE](public/licenses/wasm-third-party/supplemental/numerals-0.1.4-LICENCE) | `licenses/wasm-third-party/supplemental/numerals-0.1.4-LICENCE` | numerals 0.1.4 MIT 版权声明（发布的 crate 未附带） | 1,070 / `df8d11b6…` |

- `brotli-dec-wasm` 2.3.2（声明 `MIT OR Apache-2.0`，作者 Yulong Ming，https://github.com/ustclug-dev/brotli-dec-wasm ）**只用于 Brotli 解码**：Chromium 的 `DecompressionStream` 没有 Brotli 格式，packed 发行版用它解码 `br` 传输层资产；包内 WASM `pkg/brotli_dec_wasm_bg.wasm`（208,439 B，`79b29cb1…`）由 [build-asset-storage.mjs](scripts/build-asset-storage.mjs) 逐字节复制为包内 `vendor/brotli-dec.wasm`，只在真正解码时按需加载。该包**不做压缩**，构建期压缩用的是 Node `zlib`。两份声明文本因 `OR` 双许可并列随附，版权行为 `Copyright (c) 2026 Yulong Ming <i@myl7.org>`；包内没有 NOTICE/COPYING，WASM 里编入的 Rust crate 未清点，故本条不是对二进制内容的许可结论。这两份文本的字节/SHA-256 由 [brotli-dec-wasm/SOURCE.json](public/licenses/brotli-dec-wasm/SOURCE.json) 记录，并由 [brotli-license.test.mjs](tests/build/brotli-license.test.mjs) 断言固定。来源与字节记录见 [brotli-dec-wasm/SOURCE.json](public/licenses/brotli-dec-wasm/SOURCE.json)。
- 来源、抽取范围与逐文件字节记录：[SOURCES.json](public/licenses/SOURCES.json)、[noto-cjk/SOURCE.json](public/licenses/noto-cjk/SOURCE.json)、[typst-sdk/SOURCE.json](public/licenses/typst-sdk/SOURCE.json)、[idb/SOURCE.json](public/licenses/idb/SOURCE.json)、[brotli-dec-wasm/SOURCE.json](public/licenses/brotli-dec-wasm/SOURCE.json)、[typst/SOURCE.json](public/licenses/typst/SOURCE.json)、[wasm-third-party/SOURCE.json](public/licenses/wasm-third-party/SOURCE.json)、[supplemental/SOURCE.json](public/licenses/wasm-third-party/supplemental/SOURCE.json)。`seahash` 4.1.0（MIT）发布的 crate 里没有许可文件；上游在 v4.1.0 之后的提交 3088c5c9 补上了 MIT 正文（无版权行），随附于 [seahash-4.1.0-LICENSE](public/licenses/wasm-third-party/supplemental/seahash-4.1.0-LICENSE)，作者归属取自 Cargo.toml（ticki、Tom Almeida）。发布者已于 2026-11-17 确认以此满足声明义务，来源见 supplemental/SOURCE.json。
- 四份资产法律文本、SDK 文本、idb、Noto 上游原文、Typst NOTICE/LICENSE 与 WASM 第三方许可文本的字节/SHA 由测试固定，见 [licenses.test.mjs](tests/build/licenses.test.mjs)、[sdk-license.test.mjs](tests/build/sdk-license.test.mjs)、[idb-license.test.mjs](tests/build/idb-license.test.mjs)、[noto-upstream-license.test.mjs](tests/build/noto-upstream-license.test.mjs)、[wasm-licenses.test.mjs](tests/build/wasm-licenses.test.mjs)、[wasm-supplemental-license.test.mjs](tests/build/wasm-supplemental-license.test.mjs)；`check-release` 逐项要求这些文件出现在包内。不要手工编辑这些文本，否则会破坏摘要断言。

## 7. 设计参考：obsidian-typst-mate（未复制代码）

- 设计/交互参考来源：https://github.com/azyarashi/obsidian-typst-mate ，固定提交 `bb727939a49ab5800f3a9dc750da009b80e3b1d1`。
- 该固定提交的仓库许可为 **Apache-2.0**，版权行为 `Copyright 2025 azyarashi`；2026-11-17 联网复核：LICENSE 11,338 B，SHA-256 `42ee210ad64fb5e7162a393af931743111116baa175375b1f4eb4371770da2a`，仓库根目录没有 NOTICE（HTTP 404）。另见 [third-party-inventory.json](docs/licenses/third-party-inventory.json) 的 OBL-08。
- **本仓当前未复制该项目代码**：没有把其源码作为本插件实现来源，也不存在“从 TypstMate 移植代码”的声明。若未来直接复用其代码/素材，必须另行补充 Apache-2.0 归属、版权行和改动说明，并更新本文件。
- 名称或交互上的相似不构成代码来源声明；不要虚构代码出处。

### 7.1 思源 Web PDF：Print to PDF（0.1.9 之后的开发）

- 感谢 **JeffeyChou** 的 [Print to PDF](https://github.com/JeffeyChou/siyuan-print-pdf/tree/07e6203fd064ec0433e14dd70762b64d1fbfd987)（v0.1.0），`Copyright (c) 2026 JeffeyChou`。改编其 [pageCss / previewCss](https://github.com/JeffeyChou/siyuan-print-pdf/blob/07e6203fd064ec0433e14dd70762b64d1fbfd987/src/index.ts#L445-L479) 为[浏览器打印布局](src/features/formula-export/browser-print-layout.ts)，并将其 [独立 iframe 与打印调用](https://github.com/JeffeyChou/siyuan-print-pdf/blob/07e6203fd064ec0433e14dd70762b64d1fbfd987/src/index.ts#L581-L615) 适配为[无脚本打印容器](src/features/formula-export/browser-print-frame.ts)。保留纸张、表格和图片分页思路，不引入任意 CSS、上游渲染器、素材或运行依赖。逐字节保留的 [MIT 许可](public/licenses/siyuan-print-pdf/LICENSE) 和 [来源与摘要](public/licenses/siyuan-print-pdf/SOURCE.json) 随附。Web PDF 不在 0.1.9；实现与验收范围见 [Web PDF 方案](docs/engineering/WEB-PDF-PLAN.md)。

## 8. 模板与脚手架归属（frostime / plugin-sample）

- [src/api.ts](src/api.ts) 的 `putFile` 里有一段标注为 `Copyright (c) 2023, terwer.` 的代码，来源是 https://github.com/terwer/siyuan-plugin-importer/blob/v1.4.1/src/api/kernel-api.ts ；该项目 v1.4.1 的 package.json 声明 MIT（仓库在该 tag 下没有 LICENSE 文件）。原注释保留。`src/api.ts` 目前没有被任何模块导入，不进入插件产物；若将来启用，需要把 MIT 声明随附进包。

- 本仓最初来自 frostime 的 SiYuan 插件模板：初始提交中 `package.json` 曾为 `plugin-sample-vite-solidjs` 0.3.6、`author: frostime`、`license: GPL-3.0-only`。当前源码与构建文件中仍可见原模板文件头。
- 示例（不逐函数核对归属）：[src/index.ts](src/index.ts#L1-L8)、[src/api.ts](src/api.ts#L2-L3)、[src/libs/dialog.ts](src/libs/dialog.ts#L2-L3)、[vite.config.ts](vite.config.ts#L118-L120)、[yaml-plugin.js](yaml-plugin.js#L2-L3)。
- 这些头注表明模板/脚手架来源；本任务**未逐文件、逐函数审计**后续修改比例和每个函数的最终作者。原版权头应保留；若发现未标头的模板派生代码，应按原模板许可与署名补充。
- 模板仓库参考：https://github.com/frostime/sy-plugin-template-vite 。UI 提示中另有 `siyuan-note/plugin-sample-vite-svelte` 链接（[public/i18n/en_US.yaml](public/i18n/en_US.yaml)），那是界面帮助链接，不是本仓代码作者声明。

## 9. 依赖、锁文件与 SBOM 边界

- 2026-11-17：没有被任何代码引用的 `quick-lru`、`node-object-hash`、`vite-plugin-node-polyfills`、`vite-plugin-node-stdlib-browser` 已从 [package.json](package.json) 与 `bun.lock` 移除，其他包的解析版本不变；之前 quick-lru 锁 7.2.0、实装 7.3.0 的漂移随之消失。现在 `dependencies` 只剩 4 个 `@myriaddreamin` 包。
- 已跟踪锁文件是 `bun.lock`（lockfileVersion 1）；`bun install --frozen-lockfile` 通过，且锁文件不变。`package-lock.json` 被 `.gitignore` 忽略，只是本地残留，不是权威锁。
- 完整依赖清单见 [sbom.json](docs/licenses/sbom.json)：自定义脚本按 `bun.lock` 与已安装包生成，共 307 个锁条目，其中生产可达 5 个、开发 302 个（这 302 个里有 55 个是本机未安装的其他平台可选二进制，例如 `@esbuild/*`，许可证字段无法读取）。
- **实际随插件分发的第三方 JS**（按 sourcemap 分析，见 [bundle-composition.json](docs/engineering/evidence/E0-04/bundle-composition.json)）只有 `@myriaddreamin/typst.ts`、`typst-ts-renderer`、`typst-ts-web-compiler`（Apache-2.0）和 `idb`（ISC）。`typst-all-in-one.ts` 只被脚本和测试使用，不进包。`solid-js` 所在的 `src/libs/dialog.ts` 没有被任何模块导入，已被 tree-shaking 移除；`siyuan` 由宿主提供。
- 仍未关闭：`typst-ts-renderer` 与 `typst-ts-web-compiler` 的 npm 包内没有自己的 LICENSE 文件，只有 manifest 声明。随包的是同一 SDK 家族 `typst.ts` 的 Apache-2.0 原文；typst.ts 仓库在源码提交下也只有这一份 LICENSE，没有 NOTICE。两个 WASM 编入的 Rust crate 已有清单和许可原文，见 §4。开发依赖中需要人工留意的许可证（Python-2.0、CC-BY-4.0 的 caniuse-lite、MIT 或 GPL-3.0-or-later 双许可的 jszip）只用于构建，不进包。
- 因此，本文件是来源与许可文本清单，不构成“全部依赖已合规”的法律认证。

### Copilot 公式切换按钮

Typst 标志取自 [Simple Icons 的 typst.svg](https://github.com/simple-icons/simple-icons/blob/develop/icons/typst.svg)，保留原始路径，颜色跟随思源主题。TeX 字标由本项目绘制。

### Copilot 的 Typst 编辑指引

- 参考 Ulrich Atz 的 [Typst Skill](https://github.com/statzhero/typst-skill) 中的 [Math Typesetting in Typst](https://github.com/statzhero/typst-skill/blob/main/references/math-typesetting.md)，原作采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。本仓将分组、分数和对齐建议改写为思源公式容器中的中文示例，移除独立文档的定界符和编号设置，补充本插件实测的上下标歧义。
- 对照 [apcamargo/typst-skills 的数学参考](https://github.com/apcamargo/typst-skills/blob/main/typst-author/docs/reference/library/math.md) 核对变量、符号与换行规则。未打包第三方技能、文档或脚本。指引见 `src/features/copilot/typst-guide.ts`。

### 离线编辑思源数学笔记

- [离线编辑技能](.agents/skills/siyuan-math-edit/SKILL.md)沿用上面的数学排版指引。块属性、引用和公式字段对照了思源随附的《用户指南》、[思源 API 文档](https://github.com/siyuan-note/siyuan/blob/master/docs/API.md)和 [Lute 节点定义](https://github.com/88250/lute/blob/master/ast/node.go)。
- 调研了 [zhiluop 的思源 Markdown 技能](https://github.com/zhiluop/siyuan-skills/blob/main/skills/siyuan-markdown/SKILL.md)和 [fanxing-6 的思源笔记技能](https://github.com/fanxing-6/siyuan-notes-skill)。本仓独立编写离线流程和混排判定规则，未引入这两个项目的代码或提示词。

## 10. 维护规则与边界

- 新增第三方代码、字体、WASM、示例或素材时，必须同步更新本 CREDITS、对应法律文本/随附文件、来源说明与字节/SHA-256 锁；不得只改代码不补许可。
- 保留原作者版权与文件头；不得删除、覆盖或改写历史许可文本，不得把他人代码署名成当前维护者原创。
- 设计参考与代码移植必须区分：参考不自动产生复制关系；若实际复制/改编，应按上游许可补充归属、版权、修改说明和必要法律文本。
- 本文件不提供法律意见或合规认证；涉及 GPL、OFL、GUST、Apache-2.0 的解释与再分发义务，应由发布者结合完整依赖和实际产物自行确认。
- 记录时间：2026-11-16 初版，2026-11-17 更新（E0-04：上游身份、依赖清理、SBOM、产物构成、WASM crate 清单与新增随附文本）；依据为当前工作树、git 历史、上述来源 JSON 与随附许可文本。
- 记录时间：2026-12-07 追加（OPT 性能工程轮次）；依据同前。
- 2026-12-07（OPT 性能工程轮次）：**未引入任何新的第三方运行时依赖**。`typlet@0.2.0`（MIT，另有随包 Apache-2.0 与 GUST 字体许可）与 `temml@0.14.0`（MIT）只在仓库外（`tmp/opt-research/**`、`tmp/opt-bench-tex/**`）解包评估与实测，**未**写入 `package.json`/`bun.lock`/SBOM/本文件，也不进发布产物；`scripts/assets-lock.json`、`public/**`、`dist/**` 均未变更。若将来引入其中任一，按 §10 规则同步本文件 §5/§6/§9、`docs/licenses/sbom.json` 与 `scripts/check-release.mjs` 的许可数组。详见 [OPT-REPORT](docs/engineering/OPT/OPT-REPORT.md)。
- 记录时间：2026-12-10 追加（packed 资产传输层轮次）；依据为已安装的 `node_modules/brotli-dec-wasm` 与 `bun.lock`。
- 2026-12-10（packed 资产传输层轮次）：新增生产依赖 `brotli-dec-wasm@2.3.2`（声明 `MIT OR Apache-2.0`），**只用于 Brotli 解码**，其 WASM 随包为 `vendor/brotli-dec.wasm`。已新增 [brotli-dec-wasm/SOURCE.json](public/licenses/brotli-dec-wasm/SOURCE.json)（两份声明全文逐字节复制 + 来源记录），并在 §6 表格与来源列表中登记。注意：§9 里“`dependencies` 只剩 4 个 `@myriaddreamin` 包”“307 个锁条目/生产可达 5 个”是 2026-11-17 的快照，早于 `typlet@0.2.0` 与本次 `brotli-dec-wasm`，本轮未重算；`docs/licenses/sbom.json` 与 `docs/licenses/sbom-final-candidate.json` 由 `scripts/publication/sbom.mjs` 从一次构建的模块账本生成，**未**手改，需在下一次候选构建时重新生成；`docs/licenses/third-party-inventory.json` 是 task-14/task-40 的历史观测快照，同样未手改。

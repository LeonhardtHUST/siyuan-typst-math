# WASM 对应源码归档与获取说明（OBL-15）

> 记录日期：2026-11-17（Asia/Shanghai）。对象是本插件随包分发的两个 WASM：`public/wasm/typst_ts_web_compiler_bg.wasm` 与 `public/wasm/typst_ts_renderer_bg.wasm`，crate 清单见 [wasm-crates.json](wasm-crates.json)，兼容性分析见 [compatibility-analysis.md](compatibility-analysis.md) §3.1。
>
> 状态：**归档已在本地生成，尚未随发布上传，也未经发布者确认。** 本文不认定任何义务已经关闭。2026-11-18 修正了归档内元数据并重打了 tar/tar.gz，见 §3 的修订说明。

## 2026-11-29：成功警告 backport 对应源码

> **2026-12-06 重建核查（新增）：随包编译器 WASM 在字节层面**不可复现**。**
> 用记录中的源码归档（`f98ecc24…`）、补丁（`c87f76df…`）与固定工具链（rustc 1.88.0 / wasm-bindgen 0.2.100 / wasm-opt 123 / node 24.22.3）在本机 `unshare -n` 隔离下完整重建，> 生成的**胶水文件哈希与记录一致**（`13873a60…`），模块的**导入 80 / 导出 56 与随包件完全相同**、无差异；> 但 WASM 字节与随包件不同（本次差 1910 字节；此前记录的一次基线重建也与随包件差 115 字节）。> 因此 GPLv3 §6 的对应源码要约**不能**建立在「可复现构建」这一主张上，只能建立在「随附实际使用的源码、补丁与工具版本记录」上；> 同一轮实测功能等价：用两件 WASM 分别编译同一公式（`a^2 + b^2 = c^2`）并用同一渲染器渲染，**SVG 逐字节相同**（19,731 字节、`3d2ee0ab…`），诊断均为 0；137 个 CSL 归档文件在两件 WASM 内都在。
> 因此任何「重建即通过」的门禁必须比较模块接口 + 功能冒烟，而不是比较哈希。证据见
> [compiler-reproducibility-20261206.json](../engineering/evidence/E6-02/compiler-reproducibility-20261206.json)。
> **2026-12-06 复核：本工作区中该补充包路径已不存在。** `tmp/e105-source-supplement-r158/e105-rc3-warning-source.tar.gz` 在文档记录的路径上**缺失**（`tmp/` 为临时目录，已被清理），因此当前无法从本地取得与**实际随包编译器**配对的对应源码；本节上文的摘要 `beef6323…` 已无法在本机复算。工作区内仍存在的是基础源码树 `tmp/e602-corresponding-source/typst.ts-6b489ea8-corresponding-source.tar.gz`（SHA 前缀 `f98ecc24`）与 task-17 优化构建的本地草案（[覆盖收据](../engineering/evidence/E6-02/corresponding-source-coverage-20261205.json)），二者都**不能替代**该补充包。**OBL-15 因此更明确地未关闭**：公开发布前必须重新生成或重新取得可验证的补充包，并与待发 ZIP 配对验证。


当前工作区的编译器从同一固定 `typst.ts`/Typst 0.13.1 源重建，新增保留真正的成功警告，运行时编译器已不等同 npm 安装包内二进制；渲染器不变。见随包[编译器来源清单](../../public/licenses/typst-sdk/COMPILER-REBUILD.json)及[离线重建证据](../engineering/evidence/E1-05/pinned-warning-wasm-rebuild.json)。下文原归档与旧 SHA 是历史基线，不应单独宣称为新编译器的完整补丁版。

新的本地[对应源码补充包](../../tmp/e105-source-supplement-r158/e105-rc3-warning-source.tar.gz) SHA-256 `beef6323699ed6b5a0cdb7a9bcbb5c64a20d2fc62c77436b00c0ea277782294b`，包含下文原归档的原始字节、两个确切补丁、已应用的编译器源和胶水、离线构建脚本、工具来源及哈希，以及完整原始 `hyph-sk.tex`，各归档成员经回读；仍 **未上传**。与新 ZIP 一起公开前，要经许可审查、审批和发布可访问性检查，不能把这份本地归档当作 OBL-15 已关闭。

### 本地发布配对检查（不联网、不解包）

从仓库根，用 Python 3.11+ 调用 [配对验证器](../../scripts/publication/verify-source-offer.py)，传入待发 ZIP 和对应源码补充包。以下是已实跑的本地例子：

```sh
python3 scripts/publication/verify-source-offer.py \
  tmp/e108-ci-r170-notices/package.zip \
  tmp/e105-source-supplement-r158/e105-rc3-warning-source.tar.gz
```

[本地证据](../engineering/evidence/E0-04/r171-local-source-offer-pair.json)核对两个 WASM、锁文件、补丁和 GPL 断字原文件、CSL 署名正文、五个 MPL crate 的 139 个源码归档文件。旧 ZIP 缺少 MPL 链接、源码归档断言篡改及 CSL 署名不匹配三个负对照均被拒绝。它不能替代公开下载回读、WASM 重建或发布者的许可证验收。

## 1. 这份归档解决什么问题

插件以 GPL-3.0-only 分发，两个 WASM 是随包的独立文件。编译器 WASM 里编入了 hypher 0.1.5 的全部断字模式，其中斯洛伐克语模式按 GPL-2.0-or-later 授权；按 GPLv3 §6 以目标码形式分发时，接收者要能取得生成该目标码的源码。另外有 5 个 MPL-2.0 crate 被链接进去，MPL-2.0 §3.2 要求以可执行形式分发时告知接收者如何取得这部分源码。

这一轮做的事：把生成这两个 WASM 的源码、依赖和构建脚本集中成一份可下载归档，并写清版本、命令与校验值。归档本身不等于履约；具体分发方式下的 §6 适用条件仍需发布者核对。

## 2. 归档内容

| 归档内路径 | 内容 | 版本或提交 | 文件数 | 字节 |
|---|---|---|---|---|
| `src/typst.ts/` | typst.ts 源码树（无 `.git`） | `6b489ea8c8f11e7cceb61386365a5c9d3b4cd699`，tag `v0.6.1-rc3` | 1,549（另有 2 个子模块条目未取） | 3,515,261 |
| `src/typst/` | Typst 分叉源码树（无 `.git`） | `f238f4e52ae25b195868dc64b344b95b85a63a41`，tag `typst.ts/v0.6.0` | 2,141 | 7,311,336 |
| `vendor/` | `cargo vendor --locked --versioned-dirs` 的全部依赖 crate | 取自该提交的 `Cargo.lock` | 25,766（582 个 crate 目录） | 635,444,992 |
| `BUILD.md` | 构建与校验步骤（英文，随源码交付） | 无 | 1 | 无 |
| `MANIFEST/SOURCE-COMMITS.json` | 提交、树哈希、`Cargo.lock` 哈希、包数量、校验方法 | 无 | 1 | 无 |
| `MANIFEST/vendor-config.toml` | 让 cargo 用 `vendor/` 替换 crates.io 与两个 git 依赖的配置 | 无 | 1 | 无 |
| `MANIFEST/verify-vendor-hashes.mjs` | 按 cargo 记录逐文件复核 `vendor/` 的独立脚本 | 无 | 1 | 无 |

`vendor/` 里的 15 个 git 依赖是 Typst 分叉的 14 个 crate（13 个进 WASM，另有 `typst-ide`）和 `typst-dev-assets`（`61aebe9575a5abff889f76d73c7b01dc8e17e340`）。其余 567 个来自 crates.io。

归档里没有的东西，以及去哪取：

- **Rust 1.88.0 标准库。** 两个 WASM 里的 std 来自 1.88.0 工具链的 `wasm32-unknown-unknown` 预编译 sysroot，清单用 `cargo tree -p std` 在 rust-lang/rust 1.88.0 源码上枚举。源码在 rust-lang/rust 提交 `6b00bc3880198600130e1cf62b8f8a93494488cc`（子模块 `library/stdarch` `2e155e6a…`、`library/backtrace` `6c882eb1…`），许可是 MIT OR Apache-2.0。std 构建期还会解析 6 个 crates.io 包，它们不在 typst.ts 的 `Cargo.lock` 里：`cfg-if 1.0.0`、`compiler_builtins 0.1.158`、`dlmalloc 0.2.8`、`hashbrown 0.15.3`、`libc 0.2.172`、`rustc-demangle 0.1.24`，各自可从 `https://static.crates.io/crates/<name>/<name>-<version>.crate` 下载。
- **hypher 0.1.5 的断字模式源码。** 编译器 WASM 以默认 `full` feature 链接 hypher 0.1.5，35 种语言的模式都会编入二进制。发布到 crates.io 的 crate 用 `exclude = ["patterns/*"]` 排除了模式源码，`cargo vendor` 只复制了预生成的自动机 `vendor/hypher-0.1.5/tries/*.bin`（含 `sk.bin`），因此 `patterns/` 不在归档里。构建不需要 `patterns/`，`tries/` 就足以参与离线构建；但对 GPL 模式而言，`tries/` 是生成物而非源码，源码要按下述固定来源取得。其中斯洛伐克语 `patterns/hyph-sk.tex`（Jana Chlebíková，1992；20,919 字节；SHA-256 `a3d18dada329f0893c55d56b456877472234304ce9c63480325dfe9ce211e257`；GPL-2.0-or-later）的固定来源是 `https://github.com/typst/hypher` 提交 `6b40344866f2d7b2e156db93e91cf105cb75f7a2`（`vendor/hypher-0.1.5/.cargo_vcs_info.json` 记录的就是该提交），文件为 `patterns/hyph-sk.tex`。获取方式：`git clone https://github.com/typst/hypher && git -C hypher checkout 6b40344866f2d7b2e156db93e91cf105cb75f7a2`，或直接取 `https://raw.githubusercontent.com/typst/hypher/6b40344866f2d7b2e156db93e91cf105cb75f7a2/patterns/hyph-sk.tex`。其余 34 份模式文件在同一提交的同一目录，许可写在各自文件头（LPPL、MIT、BSD-3 或“保留声明即可分发”条款），文件头原文随插件仓库放在 `public/licenses/wasm-third-party/supplemental/hypher-0.1.5-pattern-notices.txt`。GPL-2.0-or-later 的 “or later” 允许按 GPLv3 使用；模式未修改，不触发 LPPL 的改名要求。
- **typst.ts 的两个 git 子模块**（`assets/files` 测试资源、`projects/vistyp`）。两者都不参与这两个 WASM 的编译，未纳入。
- **npm 的 JS 依赖和插件自身源码。** 它们不是 Rust 构建的输入；插件源码按 GPL-3.0-only 另行公开。

## 3. 归档文件与校验值

| 文件 | 字节 | SHA-256 | 条目数 |
|---|---|---|---|
| `typst.ts-6b489ea8-corresponding-source.tar` | 671,855,616 | `dfebd81ad6c30eada83e1e59bb1dec01f5ae5a31ef65a2f5661cea74a0538148` | 34,389 |
| `typst.ts-6b489ea8-corresponding-source.tar.gz` | 124,611,625 | `f98ecc24faff4a80f165df3924e98744ffe9d29c0436a8ee5f972307326c75e0` | 34,389 |

两个文件内容相同：34,389 个条目（29,460 个文件、4,928 个目录，再加一个顶层目录条目），解压后 646,297,927 字节。`.tar.gz` 解压一次后的文件数与字节数与打包前一致，归档内 `MANIFEST/verify-vendor-hashes.mjs` 在解压目录里直接运行通过。

2026-11-18 修订：上一版归档的 `MANIFEST/SOURCE-COMMITS.json` 把 `src/typst.ts`、`src/typst` 的文件数与字节数按含 `.git` 的克隆统计（1,577 / 19,132,416 与 2,169 / 157,242,410），而归档实际存的是不含 `.git` 的工作树；改用归档树统计后为 1,549 / 3,515,261 与 2,141 / 7,311,336。同一文件把 14 个 git crate 的目录级比较记成 `failed: 14`，实际是 0 个源码文件差异、14 个 cargo 规范化 `Cargo.toml` 差异，现已改为按这两个口径记录。修正这些字段必须改写归档内的 `MANIFEST/SOURCE-COMMITS.json`，所以 tar 与 tar.gz 已重打并重新校验，上表是最终值。

旧归档原样保留在 `tmp/e602-corresponding-source/archive-history/`（tar 671,850,496 字节 `0b34e03fd448d5e71f197ffcdc6f06f481fae3a1eb6e7ba38dae41e2842f2661`；tar.gz 124,492,595 字节 `6c51bc5986925db5243cf29b511751aca53fd1b8add102bb664c9cdc407d3efc`），旧 `manifest.json`、旧 `extract-check.json` 也在该目录。旧 `archive-verify.log` 同样保留，但它记录的两条 SHA-256（`064ab84f…`、`a0d58962…`）与随后 `manifest.json` 记录的最终文件都不一致，说明它是在归档重打包前生成的残留，不能当作旧归档的校验记录。现在的 `archive-verify.log` 由 `tmp/e602-corresponding-source/verify-archive.mjs` 对最终文件重新实测生成——字节数、流式 SHA-256、两个归档各自的条目数与条目列表一致性都来自实际文件，不是手写断言。

现在的存放位置是本地工作区 `tmp/e602-corresponding-source/`。`tmp` 在 `.gitignore` 里，所以它没有进 git，也没有进 `package.zip`。归档未压缩约 640 MiB，压缩后约 119 MiB，不适合塞进集市包，计划随 GitHub Release 作为附加资产发布，与 `package.zip`、`SHA256SUMS` 并列；每个版本一份，文件名带固定提交短哈希。当前 `.github/workflows/release.yml` 只上传 `package.zip` 和 `SHA256SUMS`，把归档加进去是发布前的待办，不在本次改动范围内。

在上传之前，任何人也可以按 §2 的提交自行取得同一份源码：

```sh
git clone https://github.com/Myriad-Dreamin/typst.ts
git -C typst.ts checkout 6b489ea8c8f11e7cceb61386365a5c9d3b4cd699
git clone https://github.com/Myriad-Dreamin/typst
git -C typst checkout f238f4e52ae25b195868dc64b344b95b85a63a41
# 依赖 crate 的版本与来源以 typst.ts/Cargo.lock 为准；
# 单个 crate 的源码也可按版本从 https://crates.io/crates/<name>/<version> 下载 .crate 包
```

`Cargo.lock` 的 SHA-256 是 `37534dbca0d1d08e8fa4662678047e1fd94316d463b7fa7a00e30935568ea0c9`，共 607 个包。

## 4. 从源码构建两个 WASM

前置条件：rustup 装的 1.88 工具链（该提交的 `rust-toolchain.toml` 就是 `channel = "1.88"`）、`wasm32-unknown-unknown` 目标、`wasm-pack`，以及运行收尾脚本用的 Node.js。`wasm-pack` 的安装方式取自上游 `docs/troubleshooting-wasm-build.md`：`curl https://rustwasm.github.io/wasm-pack/installer/init.sh -sSf | bash`，或 `cargo install wasm-pack`。

命令就是该提交里两个包的 `build` 脚本：

```sh
cd src/typst.ts/packages/compiler
wasm-pack build --target web --scope myriaddreamin -- --no-default-features --features web,misc
node ../tools/wasm-debundle.mjs

cd ../renderer
wasm-pack build --target web --scope myriaddreamin -- --no-default-features --features web
node ../tools/wasm-debundle.mjs
```

| 产物 | crate | features | 分发的文件 |
|---|---|---|---|
| 编译器 | `typst-ts-web-compiler`（`packages/compiler`） | `web,misc` | `packages/compiler/pkg/typst_ts_web_compiler_bg.wasm`，21,732,903 字节，sha256 `5343822b…` |
| 渲染器 | `typst-ts-renderer`（`packages/renderer`） | `web` | `packages/renderer/pkg/typst_ts_renderer_bg.wasm`，981,128 字节，sha256 `7b0ec218…` |

离线构建用 `MANIFEST/vendor-config.toml`：把其中的 `directory` 指到归档的 `vendor/`，合并进 `src/typst.ts/.cargo/config.toml`，cargo 与 `wasm-pack` 就都从本地 crate 解析依赖。

**这部分没有在本机验证过。** 组档机器有 cargo/rustc，但没有 `wasm-pack`，也没有安装 `wasm32-unknown-unknown` 目标（本任务不允许安装工具链），所以两个 WASM 没有重建，上面的命令来自固定提交的 `package.json` 脚本与上游构建文档，不是实测记录。`wasm-pack`/`wasm-opt`/工具链补丁版本不同会改变输出字节，不能把两个分发文件的哈希当作可复现的承诺。

## 5. 5 个 MPL-2.0 crate 的源码位置

| crate | 版本 | 归档内目录 | crates.io | 上游仓库与提交 | `Cargo.lock` checksum |
|---|---|---|---|---|---|
| `resvg` | 0.43.0 | `vendor/resvg-0.43.0/` | https://crates.io/crates/resvg/0.43.0 | https://github.com/RazrFalcon/resvg @ `e90c06edf6196f5f76bcdd1906812141624546a0`，路径 `crates/resvg` | `c7314563c59c7ce31c18e23ad3dd092c37b928a0fa4e1c0a1a6504351ab411d1` |
| `usvg` | 0.43.0 | `vendor/usvg-0.43.0/` | https://crates.io/crates/usvg/0.43.0 | 同上仓库 @ `e90c06ed…`，路径 `crates/usvg` | `6803057b5cbb426e9fb8ce2216f3a9b4ca1dd2c705ba3cbebc13006e437735fd` |
| `rpds` | 1.1.1 | `vendor/rpds-1.1.1/` | https://crates.io/crates/rpds/1.1.1 | https://github.com/orium/rpds @ `f73b45352ff4efb36f7243ef954c8e1f8135684f` | `a7f89f654d51fffdd6026289d07d1fd523244d46ae0a8bc22caa6dd7f9e8cb0b` |
| `archery` | 1.2.1 | `vendor/archery-1.2.1/` | https://crates.io/crates/archery/1.2.1 | https://github.com/orium/archery @ `d9d72f8ec7c9b6b2dd5b20b111be5806a0510ad3` | `eae2ed21cd55021f05707a807a5fc85695dafb98832921f6cfa06db67ca5b869` |
| `option-ext` | 0.2.0 | `vendor/option-ext-0.2.0/` | https://crates.io/crates/option-ext/0.2.0 | https://github.com/soc/option-ext @ `272f22fc9ea1ac6b08f01704af52c4ac338df4e2` | `04744f49eae99ab78e0d5c0b603ab218f515ea8cfe5a456d7629ad883a3b6e7d` |

上游提交取自各 crate 内的 `.cargo_vcs_info.json`（`wasm-crates.json` 的 `cargoVcsInfo` 字段）。每个 `vendor/` 目录里的 `.cargo-checksum.json` 的 `package` 值与该表最后一列相同，说明取到的就是 crates.io 发布的那个版本。这 5 个 crate 的 MPL-2.0 正文已经随包放在 `public/licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt` 的对应块里；本文与[发布说明](../../RELEASE_NOTES.md#wasm-source-notices)给出的是源码位置，[本地候选证据](../engineering/evidence/E0-04/r170-local-source-notices.json)已核归档确实同时附有对应许可正文和五个固定版本链接。2026-12-05 已实测一次：五个 `crates.io` 下载地址均返回 HTTP 200，且各自取回的 `.crate` 字节 SHA-256 与本表 `Cargo.lock` checksum 逐项相等，见[核验收据](../engineering/evidence/E6-02/mpl-source-url-check-20261205.json)。该实测只证明核查当时可达且字节一致，不构成长期可用性保证；完整 WASM 对应源码仍没有可验证的公开下载，**整项 OBL-15 未关闭**。

## 6. 与 `wasm-crates.json` 的核对结果

清单共 372 个 crate：314 个链接进 WASM，44 个 proc-macro 或只在宿主机用，14 个属于 Rust 标准库（8 个 rust-lang/rust 路径 crate 加 6 个 crates.io 包）。2026-12-05 对本地草案做了**逐条覆盖核对**：流式列出外层归档内 `base/` 源码包，`linked` **314/314** 与 proc-macro/宿主 **44/44** 均在归档内（registry crate 落 `vendor/<name>-<version>/`，typst.ts 工作区 crate 按 `wasm-crates.json` 的 `source` 字段落到 `crates/…`、`packages/…`）；14 个 Rust 标准库条目如本文所述**未随归档**。核对只匹配目录与声明路径，不比对字节，也未从该包复现构建，见[覆盖收据](../engineering/evidence/E6-02/corresponding-source-coverage-20261205.json)。

- 314 个链接 crate 中，304 个在 `vendor/` 里找到；其余 10 个是 typst.ts 自己的工作区 crate（`reflexo*`、`typst-ts-web-compiler`、`typst-ts-renderer`），源码在 `src/typst.ts` 里，路径依赖本来就不会被 `cargo vendor` 复制。
- `vendor/` 有 582 个目录，比清单多出 234 个：`Cargo.lock` 里的 host-only、proc-macro、开发与平台相关依赖也被锁定了，属预期的超集。
- 清单里 6 个 registry crate 不在 `vendor/` 中（`cfg-if 1.0.0`、`compiler_builtins 0.1.158`、`dlmalloc 0.2.8`、`hashbrown 0.15.3`、`libc 0.2.172`、`rustc-demangle 0.1.24`），它们在清单里的角色是 rust-std-library，属于 1.88.0 标准库 sysroot，不在 typst.ts 的 `Cargo.lock` 里，来源见 §2。
- 校验情况：`vendor/` 的 25,184 个文件逐个重算 SHA-256，与 cargo 写入各目录 `.cargo-checksum.json` 的值完全一致，没有多出或缺失的文件。14 个 Typst 分叉 crate 的源文件与 `src/typst`（提交 `f238f4e5`）逐个字节一致：0 个源码文件差异，目录级比较的 14 个差异全部是 cargo 为 git 依赖生成的规范化 `Cargo.toml`（上游原文件在 `src/typst` 里），`BUILD.md` 有说明。
- 在隔离的 `CARGO_HOME` 下用 `vendor/` 做 source replacement，`cargo metadata --locked --offline` 解析出 607 个包和 25 个工作区成员，退出码 0，全程没有访问网络。这只能说明依赖集合齐全、锁文件自洽，不代表能从它编出等价二进制。

## 7. 状态与待办

已完成：归档生成、哈希记录、逐文件校验、离线依赖解析、归档解压回读。2026-11-18：修正归档内 `src/typst.ts`、`src/typst` 的文件数/字节数与 14 个 git crate 的差异措辞，补充 hypher 0.1.5 模式源码（含 GPL-2.0-or-later 的 `hyph-sk.tex`）的固定来源与获取方式，重打 tar/tar.gz 并重做校验；旧归档、旧 manifest 与旧日志保留在本地 `archive-history/`。

未完成：

- 归档尚未上传，也未提交进任何仓库（`tmp/` 被 git 忽略）。
- `.github/workflows/release.yml` 需要增加一步，把归档作为 Release 资产上传，并让 `SHA256SUMS` 覆盖它。
- 发布说明里要给出归档下载地址、5 个 MPL-2.0 crate 的 crates.io 链接，以及本文档的仓库路径。
- 发布者需要确认归档的内容范围与许可处理方式。

未验证或不覆盖：两个 WASM 没有从源码复现构建，也没有证明分发字节与这份源码树一一对应；Rust 标准库未随归档；本文是工程记录，不是法律意见，具体分发方式下 GPLv3 §6 与 MPL-2.0 §3.2 是否满足由发布者在发布前判断。

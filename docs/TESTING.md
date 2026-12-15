# 测试与校验入口（TESTING）

## 1. 运行环境

使用 Node.js **≥ 24** 和 Bun **1.3.2**。CI 使用 Node 24。首次运行完整单元测试或 P0 前，在仓库根目录准备依赖和锁定资产。这一步可能需要联网。

```sh
bun install --frozen-lockfile
node scripts/fetch-assets.mjs
```

部分测试会直接读取 `node_modules` 中的许可原件和 `public/` 下的字体、WASM。准备好这些文件后，测试本身无需访问公网。请允许夹具在回环地址启动临时 HTTP 服务，并在临时目录写入测试文件。

Node 内置的 `node:test` 支持以下 glob 和 TypeScript 类型擦除。直接调用 `node` 或 `node --run` 可避免本机包管理器在运行脚本时重新解析依赖。早期环境记录见 [Node 24 证据](engineering/evidence/M1-20261125/node24-ci-equivalent.json)。

## 2. 命令（均在仓库根目录执行）

| 目的 | 命令 | 说明 |
|---|---|---|
| 端到端场景 | `node --run test:e2e` | Node 24、Chrome 或 Chromium、锁定的 WASM 和字体。按文件串行运行，每个文件限时 90 秒 |
| 全部单元测试（CI 同命令） | `node --test "tests/**/*.test.mjs"` | 自动发现 `tests/` 下的 `*.test.mjs` |
| 全部单元测试（package script） | `node --run test` 或 `node --run test:unit` | 与上一行等价，见 §3 |
| 渲染层几何单元测试 | `node --test tests/renderer/svg-geometry.test.mjs` | 直接 import `src/renderer/svg-geometry.ts` |
| 渲染层布局单元测试 | `node --test tests/renderer/svg-layout.test.mjs` | 结构化 SVG 替身；不等于真实浏览器验收 |
| 资产锁单元测试 | `node --test tests/build/verify-assets.test.mjs` | 以合成夹具为主；真实资产缺失时最后一项 skip |
| 许可随附单元测试 | `node --test tests/build/licenses.test.mjs` | 校验四份随附法律文本的字节摘要与范围清单 |
| 真实字体解析与缺字门禁 | `node --test scripts/test/fonts-ttf-real.test.mjs` | 读取锁定的 Inria Serif 和 Noto Serif CJK SC；缺少真实字体即失败 |
| 安装包许可原件严格对照 | `TYPST_REQUIRE_SDK_LICENSE_FILES=1 node --test tests/build/sdk-license.test.mjs` | 需已安装锁定 npm 包；缺包或任一实际文本不符即失败（PowerShell 用 `$env:TYPST_REQUIRE_SDK_LICENSE_FILES = '1'` 设置环境变量） |
| 固定回归语料测试 | `node --test tests/fixtures/fixture-data.test.mjs` | 只验证确定性/规模/身份；语料未编译 |
| 真实资产只读校验 | `node --run verify:assets` | 等价 `node scripts/verify-assets.mjs`；退出码 0 通过 / 1 不一致 / 2 参数或清单错误 |
| 同上，机器可读输出 | `node --run verify:assets:json` | 等价 `node scripts/verify-assets.mjs --json` |
| 全仓类型检查 | `node --run typecheck` 或 `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` | 已接入构建门禁，见 §5 |
| 在线补齐资源后构建 | `node --run build` | 先锁摘要验证，再类型检查、Vite、ABI；缺资源时可联网 |
| 离线构建 | `node --run build:offline` | 禁止资源下载；缺失/不符直接失败，然后执行相同验证、类型、Vite、ABI |
| 本地全量验证（一条命令） | `node scripts/test/local-verify.mjs` | 依次跑严格类型、资产校验、隔离离线构建、ABI、全量测试、真实编译器冒烟、发布门禁、npm 暂存与带捕获重建；产物落在 `tmp/local-verify-*/`，不触碰仓库 `dist/` 与 `package.zip`；收据见该目录 `local-verify.json` |
| 真实预设编译与诊断 | `node scripts/test/presets-compile.mjs` | 编译预设样例，检查宏依赖、处理器、宏名及分层行号。P0 也执行此项 |
| MathML 浏览器验证 | `node tests/renderer/fastpath/mathml-sanitizer.browser-verify.mjs` | 依赖本机 Chrome 或 Chromium 及 `node_modules/.bin/esbuild`。检查公式的 DOM 结构、净化与布局 |
| 真实引擎诊断坐标 | `node scripts/test/engine-diagnostic-range.mjs` | Node 内真实 WASM（无 DOM/宿主），把引擎原始 range 直接喂给生产映射函数；需 `public/wasm`+`public/fonts` 就位，缺资源会失败而不是跳过；`--json` 出机器可读报告 |

## 3. 测试发现规则（重要）

- `test`/`test:unit` 只匹配 `tests/**/*.test.mjs`。**不要**改用裸 `node --test`：Node 的默认发现还会执行 `**/test/**/*.js`，会把 `scripts/test/fixtures.mjs` 这类共享夹具当测试执行。本机已在临时夹具目录复现（在同名位置放一个顶层抛错的夹具：裸 `node --test` 会执行它并以失败退出；`node --test "tests/**/*.test.mjs"` 只运行 `tests/` 下的测试，嵌套与根层测试都会被匹配）。
- 单元测试放在 `tests/**`，文件名以 `.test.mjs` 结尾。共享夹具不要使用该后缀。`scripts/test/` 下的独立检查需要显式运行。
- `test` 与 `test:unit` 使用同一条发现命令。P0 还会运行真实字体解析、严格的安装包许可对照与编译检查。
- 测试可只读仓库内文件（例如 `tests/build/licenses.test.mjs` 读取 `public/licenses/**`，该目录需随仓库提交），不访问公网、不修改仓库源码或真实用户数据；合成文件写入测试独占的临时目录。

## 4. skip 的含义

- 未执行 `fetch-assets`/`build` 的新克隆没有 `public/fonts/`、`public/wasm/`（二者被 `.gitignore` 忽略），`tests/build/verify-assets.test.mjs` 的 “validates the repository's real assets offline” 会 **skip**。
- skip 只说明该断言未执行，**不等于通过**；Node 报告会单独统计 skipped，不能据此声称离线/ABI/全平台已验证。
- `scripts/assets-lock.json` 锁定了 23 个字体和 2 个 WASM，共 **25 个文件、56,614,470 字节**。2026-11-16 离线候选快照为 **250/250 通过、0 skip**；Next 改名快照为 **412/412、0 skip**；随后框架验证的 [509 项历史快照](engineering/evidence/M0-20261116/verification.json) 已被保留；净化边界和时钟修复后的新快照为 **525/525、0 skip、tsc 0**，精确命令、UTC 日期、HEAD/tree 与84项源/test/build输入哈希见 [修复后 M0 验证](engineering/evidence/M0-20261116/verification-after-boundary-fix.json)。其 HEAD 为 `7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f`，选择性工作树 SHA-256 为 `57332f1d2a03823c5c94fddc2f38758d81c04e7135a6839956bf43b9555bdf74`，task-92 独立重算84/84一致。HEAD/tree 是未改写的祖先身份，不表示 HEAD 原样已通过；未列举的既有转换/ABI脚本当时 tracked-clean，经该 HEAD 绑定。后续接线或源码变更须重新验证，单测也不等于原生浏览器、实际宿主或通用SVG安全签收。
- Noto 随附测试始终运行法律正文/GPL/元数据检查，只有本地字体字节与 name 表对比缺文件时才跳过（3 个顶层测试与 1 个子测试）。字体存在但损坏必须失败。SDK 文本测试同理：只有本地 npm 包对比一项可跳过，其余随附文本检查始终运行。

## 5. 类型门禁

- `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` 于 2026-11-16 在当时的工作树已通过，退出码 0。
- 历史 `Response(Uint8Array<ArrayBufferLike>)` 的 TS2345 已由字体缓存保留 `fetch().arrayBuffer()` 的实际 `ArrayBuffer` 修复，23 字体回读字节不变；未降低 TypeScript、跳过检查或添加不安全类型断言。
- `typecheck` 已进入 `build` 与 `build:offline`。单测任务不单独运行类型检查。独立 P0 任务要求严格类型检查、离线构建与真实引擎门禁全部通过。

## 6. 测试分层

| 类型 | 是否在 `.github/workflows/test.yml` 中 | 运行方式 / 依赖 |
|---|---|---|
| 单元测试 | 是 | `node --test-timeout=30000 --test "tests/**/*.test.mjs"`，先按第 1 节准备依赖和资产 |
| 真实资产校验 | 锁定 P0 | `node --run verify:assets`；只读、不联网、**不执行 WASM** |
| 含真实编译的离线构建 | 锁定 P0 | `scripts/test/ci-p0.mjs`：严格类型、离线构建/ABI、测试与跳过原因核验、真实编译、渲染与本地包校验。行内 query 另由精确 Worker 浏览器门禁验证 |
| MathML 浏览器验证 | 锁定 P0 | 工作流在 `ci-p0.mjs` 成功后单独启动无头 Chrome。缺少浏览器或 esbuild 会导致任务失败 |
| 文档速览交互 | 锁定 P0 | `node tests/editor/assistance.browser-verify.mjs`；无头 Chrome 验证悬停、光标、触发设置同步、异步预览取消与两种语法 |
| 文档速览公式示例 | 是 | `node scripts/test/math-help-compile.mjs`；锁定生产 Typst 编译器逐一编译内置数学用法，脚本示例只按源码展示 |
| 真实浏览器 large-unique | 否 | 隔离 Chrome 装载精确归档内生产入口与 Worker，逐条关联请求、产物和诊断，不替代原生思源 |
| 原版／补丁版思源集成 | 否 | 隔离真实宿主，按各 gate 参数显式运行 |

## 7. CI 工作流

- 文件：`.github/workflows/test.yml`；触发：`push` 到 `main` 与 `pull_request`。
- 托管环境：GitHub 托管 `ubuntu-latest`（不使用 self-hosted）。
- 权限：`permissions: contents: read`；`actions/checkout@v6` 且 `persist-credentials: false`。
- 两个任务都按第 1 节安装依赖并准备资产。单元测试运行 `node --test-timeout=30000 --test "tests/**/*.test.mjs"`，单独报告跳过数；与 P0 一样，每项测试限时 30 秒，悬停计时器或异步渲染未结束时可以定位到具体测试。
- P0 用默认中文运行真实预设编译。单元测试任务还会在独立的 Node 进程中调用 `setLocaleForTesting('en_US')`，然后载入 `scripts/test/presets-compile.mjs`，核对英文宏诊断。
- P0 在只启用回环地址的网络命名空间中以普通用户执行 `node scripts/test/ci-p0.mjs tmp/e108-ci-NEW`。运行前须将 `NEW` 换成小写字母、数字或连字符组成的新标识，确保输出目录尚不存在。
- P0 要求至少一项通过，无失败、无 TODO。最多允许跳过 1 项，仅限未安装可选的 Temml 后端。其他跳过会使 P0 失败。
- P0 离线构建最多运行 8 分钟，其余步骤最多运行 3 分钟；单项测试仍限时 30 秒。报告记录各步的时间预算、退出码与超时错误码，失败时会输出子进程日志末尾，完整日志保留在本次 P0 目录。
- P0 在同一回环网络中运行 `node --run test:e2e`，发布前也会执行。它自动收集 `tests/**/*.browser-verify.mjs` 和 `tests/**/*.e2e.mjs`。浏览器脚本覆盖编辑器、工具栏、编号、引用和 MathML 等交互，编译场景通过 Node Worker 线程加载真实 WASM 和字体。结果按文件报告，单独列在 Actions 日志中。
- 新增测试时，优先在现有场景中验证一段连续操作，避免重复搭建模拟 DOM。协议限制、故障注入、纯算法边界保留单测。涉及思源原生行为时仍须验证真实宿主。
- 两个任务均不读取 secrets，不发布、不部署、不上传产物；原生宿主门禁不触发远端运行。
- 已本地复演 P0 的断网命令；本地复演不是 GitHub Actions 实跑。原生思源/跨端证据也不可用这两个任务替代。

## 8. 具名证据与未执行范围

- 最初 unit-only 基建批次未执行安装/构建/ABI；后续本地离线构建、ABI、真实固定公式与 loopback mock-host 验证已在各自任务实际运行，不能沿用旧“未执行”表述覆盖新证据。
- 最早交付的改名冻结候选见 [Next 发布准备](engineering/evidence/NEXT-20261116/release-preparation.json)，其 412 项测试及产物摘要保留。后续 E0-04 的 772 项签收证据见 [E0-04](engineering/evidence/E0-04/sign-off.json)；M1 模板/宿主适配子批次的 809 项测试见 [M1 回归](engineering/evidence/M1-20261117/adapter-regression.json)。各快照只代表自己绑定的源码与产物。
- 软预算和比较口径见 [性能契约](engineering/evidence/LAYOUT-20261116/performance-contract.json)；六类 fixture 包括 `resource-project`，后者仅为未编译设计数据，不证明 VFS、包或多页输出已经可用。
- 新模块的原生浏览器/集成验收、真实 stock/patched 宿主、跨端、Node 24 GitHub CI、干净 frozen-lock 安装、实际公开发布均不能由 Node 单元测试替代。未执行提交、tag、push 或远程工作区写入。

## 9. 可重复的宿主适配浏览器烟测

先准备锁内资产、项目依赖及已安装的 `agent-browser` 浏览器。脚本不会安装依赖、构建插件或操作真实笔记。

PowerShell 示例（在仓库根目录执行；为本次构建选择全新输出目录）：

```powershell
$env:TYPST_OUTPUT_DIR = Join-Path $PWD 'tmp\my-new-adapter-check\dist'
node --run build:offline
node scripts/test/host-adapter-smoke.mjs --run --bundle-dir $env:TYPST_OUTPUT_DIR
```

- 无参数、`--help` 或仅 import 模块不会启动服务器/浏览器，也不读取构建产物。只有显式 `--run --bundle-dir <绝对目录>` 才执行；参数错误 exit 2，运行失败 exit 1，通过 exit 0。
- 结果写入新建的 `tmp/host-adapter-smoke-<随机值>/`，含 `result.json`、命令日志、源码产物摘要，以及 stock/registry 各自的初始和编辑后截图。不要覆盖旧失败报告。
- stock 模式不暴露注册 API，运行真实构建插件的 DOM/MutationObserver 路径。registry 模式主动调用插件注册的 `canRender` 和 `render`，核对纯探测不获取资产、8 个节点回调和行内边界处理，并在编辑后再次调用。
- 两种模式都在固定回环 mock 中运行真实 Worker/WASM。初始 7 个 SVG 加 1 个编译错误诊断；编辑后错误块恢复为 SVG。Worker 和 25 项锁内资产各请求一次。默认 packed 构建按 `asset-storage.json` 选择传输文件，清单本身请求一次。含 Brotli 时还会请求一次 `vendor/brotli-dec.wasm`。若在构建前设置 `TYPST_ASSET_STORAGE=raw`，夹具直接提供字体和 WASM，不请求清单或解码器。
- registry 使用 1600ms 时间门槛避开启动兜底扫描，但这不是“兜底扫描已完成”的独立信号，不能证明真实宿主里两条适配路径互斥。`mockHost:true` 只覆盖本地夹具，不是 stock/patched 思源兼容性验收。
- 清理只关闭本次脚本自己的浏览器会话和 HTTP 服务器，不调用夹具 `unload()`，不能视为插件卸载或完整 dispose 验收。

2026-11-17 模板/固定 mock 子批次实跑：全仓 809/809、类型检查/离线构建/ABI/发布检查通过，两种模式均通过。首次驱动 API 错误及修复过程、产物身份与范围限制见 [M1 mock 具名证据](engineering/evidence/M1-20261117/adapter-regression.json)。

## 10. 隔离 stock Web 实测与预览回填回归

用户授权后，官方 SiYuan 3.8.8 Windows 包经摘要核验、只解包未执行安装器；使用纯内核和独立 `--workspace`、`--home-dir` 启动本地 Web 前端。该次测试只创建合成笔记，没有打开默认工作空间。启动参数、下载身份与清理记录见 [stock 准备](engineering/evidence/M1-20261117/stock-host-preparation.json)、[stock 启动](engineering/evidence/M1-20261117/stock-host-runtime.json)。这些路径是一次测试的记录，不是运行已有用户 workspace 的授权。

真实宿主发现并促成了三类修复：受鉴权插件资产需要同源会话；SDK Base64 glyph ID 的 `+`、`/` 必须通过内部安全重映射保留；宿主异步回填子树后，异步提交需重新取得插件拥有的 shadow，直接块根 mutation 也需响应。旧失败记录单独保留在 [stock 历史与跟进](engineering/evidence/M1-20261117/stock-web-regression.json)。

- 行为回归：`node --test tests/renderer/render-preview.test.mjs tests/typst/index-entry.test.mjs tests/renderer/render-requests.test.mjs`。执行真实入口的 onload/observer 与真实 helper/gate/cache/diagnostic，但编译器、SVG/布局呈现和 DOM 环境是替身，不等同真实宿主。
- 测试 bootstrap 使用 Node 内置 `stripTypeScriptTypes`，不导入 npm `typescript`；只支持受控 named import 和入口默认类导出，遇到不支持的模块语法会明确失败。Node 可能打印 experimental warning，该警告不是测试失败。
- 最终全仓实跑为 871/871、0 fail/skip，类型/构建/ABI/发布检查通过。正常原生 Worker 会话的三次前端重载及两块原生编辑已完成；样本收敛时间不是端到端性能基准，HTTP 缓存未强制清空。
- [stock 最终证据](engineering/evidence/M1-20261117/stock-web-regression-final.json)只覆盖隔离的 stock Web。patched registry、Electron 外壳、移动端、完整卸载/生命周期仍未验收，不据此签 E1-01 或总体阶段。

## 11. 原生公式编辑增强回归

定向命令：`node --test tests/editor/native-math-editor.test.mjs tests/editor/selection-wrapping.test.mjs tests/editor/math-language.test.mjs tests/typst/index-entry.test.mjs tests/renderer/render-preview.test.mjs`。2026-11-17 修复后 156/156；全仓 968/968，类型/离线构建/ABI/本地发布包校验通过。候选放在非默认输出目录时，发布校验须显式指定 repository `sourceRoot`；仅向 CLI 传 isolated `--root` 会把其父目录当源码目录，产生缺清单错误，不能误判为产品缺陷。

- 模型测试逐条核两方言各 56 项占位符的确切文本、UTF-16 光标、多行字符串和补全预算；不是实际编译证明。
- 原生编辑器测试核 capture 键处理、IME 模拟、单命令写入、focus 同步变更后的二次守卫、100 轮候选刷新/关闭的监听释放，以及 DOM/ARIA/style 所有权。fake DOM 不能证明真实 OS IME 或 undo 栈。
- 隔离 stock 3.8.8 Web 经原生插件加载、真实双击公式打开宿主 textarea，六种配对和行内公式包裹均由真实按键产生一次可信 `insertText`，一次撤销还原；两语法候选 Tab 接受、占位符替换、原生关闭保存和相邻源保持均已读回。Ctrl+Space 后第一次 Esc 仅关闭建议，第二次才交回宿主关闭。
- 同一候选另起真实 Typst Worker 和 stock KaTeX 0.19.0，分别编译 56/56 默认片段；此独立探针不写笔记，也不等于全部片段经 UI 操作通过。
- [首次候选证据](engineering/evidence/R23-20261117/native-editor-first-candidate.json)保留两项审查 FAIL；[修复后证据](engineering/evidence/R23-20261117/native-editor-focusfixed.json)绑定 116 源输入、3 产物及 23 日志/原生证据文件。未做真实中文输入法、Electron 外壳、移动端或插件原生卸载测试，不据此签完整 R2/R3。
- 对抗性边界：`node scripts/test/conversion-adversarial.mjs` —— 逐条验证子集声明（latex 转换后可编译、**声明的 typst 本身也可编译**、可逆项反向必须接受），并跑 15 条嵌套/深括号/环境嵌环境的对抗输入；失败退出非 0。
- 预设分层语义：`node scripts/test/presets-layers-compile.mjs` —— 用真实编译器的 `#assert` 验证五层覆盖（global→notebook→document→formula）最终值，并做反向对照（期望写错必须编译失败）证明断言有效。

## 12. 守卫的变异检查（手动）

结构断言（「发布前仍跑某脚本」「编号接线仍在」）只有能失败才有意义。`node scripts/test/mutation-check.mjs` 列出内置变异；加 `--run` 会逐个**故意改坏**一处接线、运行对应守卫、要求守卫失败，然后从备份还原并**用 SHA-256 核对还原一致**（还原失败以 exit 3 中止）。`--only <id>` 只跑一项。

它**不在**单元测试范围内：它会修改受版本控制的源码。每项变异都要求目标字符串在文件中恰好出现一次，源码位置变了就直接拒绝，而不是猜一个位置去改。

## 12. 一条命令的本地验证、以及两项必须 external 的门禁

`node scripts/test/local-verify.mjs [--out <dir>] [--skip-tests]` 把本文件前面零散列出的检查串成一次运行，并在 `tmp/local-verify-<pid>-<ts>/local-verify.json` 写出合并收据（每步退出码、耗时、尾部日志、归档摘要、门禁结果、npm 暂存计数、冒烟汇总、捕获阶段，以及 `reconcileWithAssetLock` 的收据对账结果）。捕获构建写入独立父目录——每个构建都会把 `package.zip` 写到 `TYPST_OUTPUT_DIR` 的上一级，共用目录会覆盖已通过门禁的归档。

它**刻意不替代**下面两项，收据里把二者记为 `notRun` 并写明原因：

- `scripts/test/ci-p0.mjs` —— 要求私有、仅回环的网络命名空间，且输出目录必须是 `tmp/e108-ci-*/`。
- `scripts/test/engine-capability-gate.mjs` —— 同样的命名空间前提，且要求 `<repo>/tmp/e108-ci-*/dist` 布局。

在非隔离主机上把构建复制进那个目录来"满足布局"，会伪造这两项门禁的隔离前提，因此不允许这样做。需要这两项证据时，必须在具备私有命名空间的环境里运行，并保留它自己的收据。

**关于本文中的测试计数**：§4、§8、§10、§11 里出现的 525／809／871／968 等数字是各自批次运行当时的快照，只绑定那一次的源码与产物，**不是当前总数**。当前总数以 `node --test "tests/**/*.test.mjs"` 的实际输出（或 `local-verify` 收据里的 `test-suite` 步骤）为准。

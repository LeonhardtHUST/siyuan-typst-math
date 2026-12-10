# macOS 与移动端：逻辑兼容与支持性声明计划

> **状态：仅计划，未执行。** 本文不改变 `plugin.json`、README 的支持矩阵、`tests/build/identity-sources.test.mjs`
> 或 `CURRENT-BASELINE.json`。执行前需要用户确认第 8 节的问题。
> 计划日期：2026-12-10。触发：用户要求为 macOS、Android、iOS 做“逻辑上的兼容”，并声明思源支持性，
> **不做真实设备测试**。

## 1. 目标与边界

**目标**：在**不拥有真实 macOS / Android / iOS 设备**的前提下，用静态审计 + 浏览器/宿主仿真，
把插件在这些平台上的**逻辑兼容性**做到可审查，并在思源清单中声明支持；同时保证声明不伪装成实测。

**边界**：

- 不启动真实 macOS / iPhone / iPad / Android 设备，不做商店安装、签名、公证或真机性能。
- 不改变 Windows/Linux/Docker 的既有实测结论。
- 不把“逻辑兼容”写成“已通过真机验收”；README 与集市文案必须逐项标注状态。
- 移动端原生 PDF/打印/导出仍走宿主路径，不在本计划承诺范围内。

## 2. 当前事实（已完成只读审计）

| 事实 | 位置 |
|---|---|
| 清单只声明 `backends: ["linux","docker","windows"]`、`frontends: ["desktop","browser-desktop"]` | `plugin.json` |
| 兼容声明被精确断言，任何平台值变化都会让回归失败 | `tests/build/identity-sources.test.mjs` |
| 运行时是浏览器 JS/WASM；`src/` 中**没有** `require("electron")`、`process.platform`、`node:*` 直接依赖 | 只读 grep，2026-12-10 |
| Worker 以 `{ type: "module" }` 创建；依赖 `crypto.subtle`、`CompressionStream`、`ResizeObserver` 等 Web API | `src/typst/worker-service.ts`、`src/typst/runtime-assets.ts` |
| 无 WebCrypto 时会退回 KaTeX 并给出说明（非安全上下文保护） | `src/typst/runtime-assets.ts`、README |
| 插件资源按 `/plugins/<name>/` 同源 URL 加载，不依赖本机路径 | `src/typst/plugin-asset-base.ts` |
| Electron/桌面专属逻辑集中在文档导出/打印等宿主入口，不在渲染核心 | `src/features/formula-export/**` |

**推论**：渲染核心没有明显的平台分支；主要未知集中在**宿主容器**（WKWebView/WebView 的
Worker/WASM/CSP/插件加载方式）与**移动端 DOM/输入/布局**，而不是 TypeScript 业务代码。

## 3. 逐平台逻辑兼容判断

### 3.1 macOS（`darwin`）

| 项 | 判断 | 依据 / 风险 |
|---|---|---|
| 内核后端值 | `runtime.GOOS = darwin`；清单需加 `darwin` | 与 Windows 一样是独立 backend 值 |
| 渲染核心 | 与 Linux/Windows 同为 Electron + Chromium | 无平台分支 |
| 路径 | POSIX；现有资源路径已按 `/` 规范化 | 风险低 |
| 字体 | 随包字体一致；macOS 系统字体/字形栅格化可能不同 | 只影响视觉，不影响是否加载 |
| 窗口/前端 | `frontends` 的 `desktop` 相同；独立窗口是 `desktop-window` | 若声明 detached window 需另加值 |
| 风险等级 | **低**（最可能只需清单 + 仿真验证） | 仍无真机证据 |

### 3.2 Android（`android` + `mobile` / `browser-mobile`）

| 项 | 判断 | 依据 / 风险 |
|---|---|---|
| 宿主 | Android 思源 App 使用 WebView（Chromium），通过 `window.JSAndroid` 等桥接 | 插件加载入口与桌面不同 |
| Worker/WASM | Chromium WebView 支持 module Worker 与 WASM | 需要确认 App 的 WebView 版本与 CSP |
| WebCrypto | 需安全上下文；App 内通常是 `https://127.0.0.1` 或本地协议 | 与桌面浏览器条件不同 |
| 前端值 | App 内通常 `mobile`；移动浏览器 `browser-mobile` | 当前清单不含这两个值 |
| UI/输入 | 触摸、虚拟键盘、IME、窄视口、设置页布局 | 现有代码有移动断点但未在真机验证 |
| 风险等级 | **中**（宿主桥、文件选择、内存） | 需仿真 + 静态门禁 |

### 3.3 iOS / iPadOS（`ios` + `mobile` / `browser-mobile`）

| 项 | 判断 | 依据 / 风险 |
|---|---|---|
| 宿主 | WKWebView（WebKit），非 Chromium | 与 Android/桌面差异最大 |
| module Worker | Safari 15+ 支持；WKWebView 取决于系统版本 | 需特性检测与失败回退 |
| WASM | 支持，但内存上限更保守；33.8 MB 资源 + 解码缓存需评估 | 移动端内存风险最高 |
| WebCrypto | 安全上下文下可用；`http://<lan-ip>` 不可用 | 已有 KaTeX 回退 |
| `CompressionStream` | Safari 16.4+；旧系统可能缺失 | 需要能力检测/回退 |
| 插件加载 | iOS App 的插件机制与桌面不同 | 未读宿主源码，列入 unknown |
| 风险等级 | **高**（WebKit + 内存 + 插件加载） | 建议最后声明，或先标 experimental |

## 4. 声明策略：两层，不混淆

清单本身没有“未验证”字段，任何 `backends` 值都是可安装承诺。因此采用**两层声明**：

| 层 | 平台值 | 文档措辞 | 证据要求 |
|---|---|---|---|
| **A 实测** | `linux`、`docker`、`windows`；`desktop`、`browser-desktop` | “已验证” | 已有的 E5-06/E5-07/E5-08 等收据 |
| **B 逻辑兼容、未真机** | `darwin`、`android`、`ios`；`mobile`、`browser-mobile` | “已声明，仅逻辑/仿真验证，未在真实设备验收” | 静态门禁 + 仿真矩阵 + 代码审查 |

**Single source of truth**：新增 `docs/engineering/PLATFORM-CLAIMS.json`，逐项记录 `value`、`tier`、
`evidence`、`deviceTested`、`notes`；`identity-sources.test.mjs` 与 README 表格从它派生，避免“清单已加、
文档还在说未支持”。

**集市/README 文案**必须同时出现：

- “macOS / Android / iOS 为逻辑兼容声明，未在真实设备验证；如遇问题请回报平台与版本。”
- 不再使用“全平台支持”“已支持移动端”这类无证据措辞。

### 4.1 拟变更文件与清单草案

| 文件 | 变更 | 备注 |
|---|---|---|
| `plugin.json` | 增加后端/前端值 | 见下方草案；执行前不改 |
| `tests/build/identity-sources.test.mjs` | 从“精确数组”改为“清单 == PLATFORM-CLAIMS.json” | 保留现有实测值断言 |
| `docs/engineering/PLATFORM-CLAIMS.json` | 新增；逐项 `tier`/`deviceTested`/`evidence` | 单一事实来源 |
| `scripts/test/platform-audit.mjs` | 新增静态门禁 | 禁止 Electron/Node API 进入共享运行时 |
| `scripts/test/plugin-fixture-server.mjs` | 接受 `frontend=mobile|browser-mobile`、`os=darwin|android|ios` | 复用现有 mock 宿主 |
| `README.md` / `README.en.md` | 增加平台状态矩阵与统一免责声明 | 不写“已支持” |
| `MARKETPLACE.md` / `RELEASE_NOTES.md` | 同步声明与版本说明 | 集市文案同样标注未真机 |
| `docs/engineering/evidence/E5-09/` | 新增逻辑兼容收据（静态+仿真） | 执行后产生 |

**清单草案（未应用）**：

```json
"backends": ["linux", "docker", "windows", "darwin", "android", "ios"],
"frontends": ["desktop", "browser-desktop", "mobile", "browser-mobile"]
```

**统一声明文案（草案）**：

> macOS、Android、iOS 已按“逻辑兼容”声明：共享运行时无平台分支，静态门禁与浏览器/宿主仿真通过；
> **未在真实设备验收**。移动端的内存、IME、WKWebView/WebView 差异仍可能影响体验。
> Windows/Linux/Docker 的“已实测”结论单独标注，不因本声明升级。

### 4.2 “逻辑兼容”的验收定义

同时满足才算 Phase 1/2 通过：

1. `src/` 与打包产物中没有 Electron/Node 专属 API 进入共享运行时；
2. mock 宿主在目标 `os`/`frontend` 下能加载插件并渲染 4/4 公式；
3. 缺失 WebCrypto / module Worker / `DecompressionStream` 时**不白屏**，有可读回退；
4. README、集市文案、`PLATFORM-CLAIMS.json` 三处状态一致；
5. 没有把“逻辑兼容”写成“真机通过”。

## 5. 实施阶段（批准后按序执行）

### Phase 0：声明基建与静态门禁（约 1–2 天）

1. 新增 `PLATFORM-CLAIMS.json` 与对应回归；把现有精确断言改为“清单值 == claims 文件值”。
2. 新增静态门禁脚本 `scripts/test/platform-audit.mjs`：
   - 扫描 `dist/index.js`、`dist/typst-worker.mjs`，禁止 `require("electron")`、`process.platform`、
     `node:` 内置模块进入共享运行时代码；
   - 断言 Worker 创建带 `type:"module"`，并对 `crypto.subtle`、`CompressionStream` 有显式能力分支。
3. README/README.en 增加“平台状态矩阵”（实测/声明/未知）。

### Phase 1：macOS 声明（约 0.5 天）

1. `backends` 增加 `darwin`；`frontends` 暂不变（`desktop`/`browser-desktop`）。
2. 用现有 fixture 服务器把 `system.os` 设为 `darwin`、`navigator.userAgent` 设为 macOS，
   在 Chromium 中跑行内/块级/中文公式，确认无平台分支崩溃。
3. 文档标注“逻辑兼容声明，未在真实 macOS 验收”。

### Phase 2：移动端声明（约 2–3 天）

1. `backends` 增加 `android`、`ios`；`frontends` 增加 `mobile`、`browser-mobile`。
2. 扩展 `scripts/test/plugin-fixture-server.mjs`：接受 `frontend=mobile|browser-mobile`，
   `os=android|ios`，模拟 `window.JSAndroid`/`window.webkit` 的最小桥接。
3. 在 Chromium 移动仿真（窄视口 + touch + Android UA）跑：加载、行内/块级渲染、设置页打开、
   公式编辑框焦点、软键盘导致的 resize。WebKit 无真实环境，记为 `unknown`。
4. 对 iOS 增加能力探测：module Worker 创建失败、WASM 实例化失败、`CompressionStream` 缺失时
   必须降级到 KaTeX 并给出可读提示，不得白屏。
5. 文档标注“移动端为逻辑兼容声明，未在 iPhone/iPad/Android 真机验证”。

### Phase 3（未来，不在本计划内）

真实设备 smoke：iPhone、iPad、Android 各一台，安装包加载 + 4 条公式 + 设置页 + 软键盘；
通过后把 `PLATFORM-CLAIMS.json` 的 `deviceTested` 改为 true。

## 6. 验证矩阵（无真机）

| 平台 | 仿真/静态手段 | 通过标准 | 不能推出 |
|---|---|---|---|
| macOS | Chromium + fixture，`os=darwin` | 插件加载、4/4 公式、无异常 | Retina/字体/真实 Electron |
| Android | Chromium 移动仿真，`frontend=mobile`/`browser-mobile` | 加载、4/4、触摸焦点、窄视口 | WebView 桥、真实 IME |
| iOS | 静态能力审计 + Chromium 移动仿真；WebKit 无环境 | 能力缺失时 KaTeX 回退、不白屏 | WKWebView/WASM 内存/插件加载 |
| 通用 | 静态门禁 | 无 Electron/Node 依赖；module Worker；能力分支 | 运行时行为 |

## 7. 风险与回滚

| 风险 | 缓解 | 回滚 |
|---|---|---|
| 声明后用户安装但白屏 | 保留 KaTeX 回退；README 明确 experimental | 移除对应值、发补丁版 |
| iOS WKWebView 不支持 module Worker | 启动时探测并回退；不声明 `ios` 直到通过 | 只保留 `android` |
| 移动端内存不足 | 资源按需加载/缓存上限已有；增加低内存提示 | 恢复保守清单 |
| 集市审核质疑未验证 | 提交时附 `PLATFORM-CLAIMS.json` 与仿真收据 | 改为预发布/实验包 |
| 测试被误读为真机通过 | 文档逐项写 `deviceTested:false` | 无 |

## 8. 执行前需要用户确认

1. **移动端范围**：只声明 `android`+`ios`，还是也包含 `harmony`？
2. **发布形态**：直接进稳定版清单，还是先发 `0.2.0-experimental`/单独预发布？
3. **`desktop-window`**：macOS/Windows 的独立窗口是否也纳入声明？
4. **措辞底线**：是否接受 README/Marketplace 明确写“未真机验证”，而不是笼统“支持”？
5. **是否接受** Phase 2 的 Chromium 移动仿真作为 iOS 的替代证据（WebKit 仍 unknown）？

## 9. 本计划明确不做

- 不启动真实 iPhone/iPad/Android/macOS 设备。
- 不做 Apple 公证、App Store/Google Play 上架、移动端原生 PDF/打印。
- 不修改当前 `plugin.json`、README 声称或测试断言——**批准后才进入 Phase 0**。

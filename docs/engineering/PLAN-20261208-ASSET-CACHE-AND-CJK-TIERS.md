# 实施计划：资产/渲染持久缓存 + CJK 标准分档子集

- 状态：**提案（未实施）**，不修改任何生产代码
- 基线：`main` @ `04f5983`（工作树干净）
- 范围：**只含本仓库内可完成的工作**。需要 SiYuan 本体或上游依赖配合的事项不写入本文件（另行口头传达）。
- 相关既有结论：[OPT-REPORT](OPT/OPT-REPORT.md)、[FONT-LOADING-ANALYSIS](OPT/bench/FONT-LOADING-ANALYSIS.md)、[BENCH-BASELINE](OPT/bench/BENCH-BASELINE.md)、[DECISION-20261207](OPT/DECISION-20261207-ENGINE-ROADMAP.md) R6、[DEVELOPMENT_PLAN](../DEVELOPMENT_PLAN.md) M2-4

---

## 0. 一句话

把「每个页面实例从内核 HTTP 拉 25 个资产 / 54 MiB、主线程与 Worker 各算一遍全量 SHA-256、结果只存在内存里」改成「**按内容选档 + 摘要寻址的持久缓存 + 持久化渲染缓存**」；CJK 字体按国标/邻国标准**分档子集**随包分发，运行期只取命中档位的文件。目标：常见中文公式的 CJK 资产从 24.5 MiB 降到 ~2–3 MiB，二次打开同页 **0 次** `/plugins/**` 请求。

预期收益（基于本文件 §2 的实测与既有基线，实施后必须复测）：

字节口径：core = 2 wasm（21.6 MiB）+ 22 个非 CJK 字体（10.5 MiB）≈ 32.1 MiB / 24 个资产；CJK 全量 23.4 MiB。

| 指标 | 现状 | 目标（常见中文公式） | 目标（无中文公式） |
|---|---|---|---|
| 每页面实例的插件资产字节 | 25 个 / 54 MiB | 25 个 / ~34 MiB（core + T0 档 ~2 MiB） | 24 个 / ~32 MiB（不取任何 CJK 档） |
| CJK 部分字节 | 23.4 MiB（整字体） | ~2 MiB（估） | 0 |
| 二次打开同页资产请求 | 25 次（或 25×304） | **0** | **0** |
| 全量 SHA-256 次数 | 2 遍 / 每次初始化 | 1 遍 / 首次取数 | 1 遍 / 首次取数 |
| 未改动公式的重编译 | 全部重跑 | 0（持久化渲染缓存命中） | 0 |

> 说明：首载字节的**大头是 wasm + 数学/文本字体**（32 MiB），这一层靠「持久缓存 + 渲染缓存」消除，不靠分档；分档解决的是 CJK 的 23.4 MiB（常见中文只剩 ~2 MiB，罕用字按实际出现的档位取）与「纯数学文档白扛 CJK」两件事。

---

## 1. 基线事实（均可复核）

### 1.1 运行期取数

| 事实 | 位置 |
|---|---|
| 25 个资产（23 字体 33.95 MiB + 2 wasm 22.66 MiB）来自 `assets-lock.json`，运行期一律从 `/plugins/<name>/` 取 | [runtime-assets.ts:12](../../src/typst/runtime-assets.ts#L12-L16) |
| 取数是**顺序 for 循环**，无 `cache` 选项，缓存只有实例内 `byteCache` | [worker-client.ts:143](../../src/typst/worker-client.ts#L143)、[worker-client.ts:431](../../src/typst/worker-client.ts#L431-L455) |
| 主线程算一遍 SHA-256，Worker 再算一遍 | [worker-client.ts:443](../../src/typst/worker-client.ts#L443)、[worker-runtime.ts:334](../../src/typst/worker-runtime.ts#L334) |
| Worker 要求资产集合与锁**完全相等**（多一个少一个都失败） | [worker-runtime.ts:315](../../src/typst/worker-runtime.ts#L315-L330) |
| 渲染结果只进内存 LRU（1024 条 / 16 MiB；服务层另有一份 512 条 / 8 MiB） | [index.ts:308](../../src/index.ts#L308)、[worker-service.ts:469](../../src/typst/worker-service.ts#L469) |
| 每个非全局包集各建一个服务/Worker（池容量 2），各自 `byteCache` 从零开始 | [document-worker-pool.ts:33](../../src/typst/document-worker-pool.ts#L33)、[index.ts:1010](../../src/index.ts#L1010-L1012) |

冷启基线（[BENCH-BASELINE](OPT/bench/BENCH-BASELINE.md) §4）：ready p50 **478.8 ms**，其中资产读 25 文件 **75.3 ms**、全量 SHA-256 **42.9 ms**；首传 brotli **30.57 MB**（字体 23.79 MB）。

内核侧：`/plugins/` 静态文件走 `serveStaticFile → http.ServeFile`，正常登录态**不发 `Cache-Control`**，只有只读/发布态才 `private, no-store`；浏览器只能靠 `Last-Modified` 启发式新鲜度 → 新装/新升级插件基本每页都回一次 304。该事实属仓库外，不在本计划内。

### 1.2 构建/CI

| 事实 | 位置 |
|---|---|
| `public/fonts`、`public/wasm` 被 gitignore，新 clone/CI 必须下载 | [.gitignore](../../.gitignore#L10-L12) |
| 3 个 CI job 各跑一次 `fetch-assets`，无 `actions/cache` | [test.yml:44-48](../../.github/workflows/test.yml#L44-L48)、[test.yml:74-78](../../.github/workflows/test.yml#L74-L78)、[release.yml:206-211](../../.github/workflows/release.yml#L206-L211) |
| 下载是逐资产 `await`，24 个远端 URL（2 个域） | [fetch-assets.mjs](../../scripts/fetch-assets.mjs)、[asset-sources.mjs:39](../../scripts/asset-sources.mjs#L39) |
| 24.5 MiB 的 CJK 全量字体是首传的 59.9% | [FONT-LOADING-ANALYSIS](OPT/bench/FONT-LOADING-ANALYSIS.md) §1.2 |

---

## 2. 已完成 Spike（本轮实测，决定设计走向）

### S1 同族多文件在 Typst 里**会合并字形覆盖**（关键前提）

构造两个互斥子集（Libertinus 只留 `A` / 只留 `B`），分别以「不同家族名」和「同一家族名」装入 typst.ts 0.6.1-rc3 编译 `"AB"`：

| 用例 | 输出路径数 | 第二个字形 `d` 前缀 | 结论 |
|---|---|---|---|
| 不同家族 `TierA,TierB` | 2 | `M 148 645 C 112 645 58 646 19 647 …`（真实 B） | 逐字回退可用 |
| **同一家族 `TierSame`（两个文件）** | 2 | `M 148 645 C 112 645 …`（真实 B） | **同族合并覆盖，无需改名** |
| 只有 A（对照） | 2 | `M 651 183 C 651 270 …`（缺字框） | 缺字可识别 |

> 影响：分档文件可以**全部保留原始家族名**（`Noto Serif CJK SC`），不需要改写 `name` 表，不需要改字体栈，不需要动 `math-source-template.ts` 的字体规则。这是本计划成立的最重要前提，必须有 CI 兼容性测试锁住（见 §5 T-1）。

### S2 国标/邻国标准字集可精确枚举（无需外部数据文件）

用平台自带 WHATWG 解码器按字节区间枚举，再按 Unicode 区间过滤，实测计数：

| 档位 | 字节区间 | 实测汉字数 | 公开值 | 结论 |
|---|---|---|---|---|
| GB 2312 一级（16–55 区） | `0xB0–0xD7 × 0xA1–0xFE` | **3,755** | 3,755 | 精确一致 |
| GB 2312 二级（56–87 区） | `0xD8–0xF7 × 0xA1–0xFE` | **3,008** | 3,008 | 精确一致 |
| GB 2312 合计 | `0xB0–0xF7` | **6,763** | 6,763 | 精确一致 |
| GBK（2 字节区） | `0x81–0xFE × 0x40–0xFE`（去 0x7F） | **20,983** | 21,003 | 差 20，需在实现时核对（WHATWG 索引与 GB18030-2022 对齐后的差异） |
| JIS X 0208 一级 | `0xB0–0xCF` | **2,965** | 2,965 | 精确一致 |
| JIS X 0208 二级 | `0xD0–0xF4` | **3,390** | 3,390 | 精确一致 |
| KS X 1001 汉字 | `0xCA–0xFD` | **4,888** | 4,888 | 精确一致 |
| Big5 汉字 | `0xA4–0xF9` | **13,060** | 13,053 | 差 7，同上 |

复现：`node` 里用 `new TextDecoder("gb2312"|"gb18030"|"euc-jp"|"euc-kr"|"big5", {fatal:true})` 遍历上表区间（脚本见 §4 W2 的 `standards.mjs`）。GB18030 的四字节区由 `gb18030` 解码器覆盖，实际取「字体 cmap ∩ 可编码」并集。

### S3 目标字体 cmap 分布（决定分区设计）

`NotoSerifCJKsc-Regular.otf`：cmap **44,777** 码点、65,535 字形。

| 分区 | 码点数 |
|---|---:|
| BMP CJK `4E00–9FFF` | 20,992（全覆盖） |
| CJK Ext A `3400–4DBF` | 6,592 |
| CJK 兼容 `F900–FAFF` | 366 |
| Ext B 及以上 `≥20000` | 2,306 |
| 其他（假名/谚文/标点/符号等） | 14,521 |

### S4 `hb-subset` raw wasm 可行性（**部分失败，需修绑定**）

`harfbuzzjs@1.6.4` 的 `dist/harfbuzz-subset.wasm` 无 import、导出 `malloc/hb_blob_create/hb_face_create/hb_set_add/hb_subset_or_fail/hb_face_reference_blob/hb_blob_get_data`，自写绑定后：

- 3 个码点、目标 Noto CJK：**成功，44 ms**；
- ≥500 个码点：`RuntimeError: memory access out of bounds`（`hb_set_add` 循环内）。

结论：**运行期子集化可行但当前绑定有缺陷**，必须作为 W4 的门禁先修（大概率是 `_initialize()`/内存增长后视图或对象生命周期问题）。构建期不依赖它：用 `python3 -m fontTools.subset`（既有实测 21k 码点 313 s；小档位预计 30–90 s）或系统 `hb-subset` CLI。

---

## 3. 设计

### 3.1 资产持久缓存（W1）

新增 `src/typst/asset-cache.ts`：

```ts
export type AssetCache = {
  read(sha256: string): Promise<ArrayBuffer | null>;
  write(sha256: string, bytes: ArrayBuffer): Promise<void>;
  remove(sha256: string): Promise<void>;
  stats(): { hits: number; misses: number; writes: number; bytes: number };
};
export function createAssetCache(options: {
  pluginName: string;
  cacheStorage?: CacheStorage | null;   // 注入便于单测
  indexedDB?: IDBFactory | null;
}): AssetCache;
```

- **键**：摘要本身，不是路径。Cache API 的 Request URL 用同源合成路径 `<assetBaseUrl>__asset-cache/<sha256>`（永不发网络）；IndexedDB store 的 key 直接是 sha。插件升级换摘要即天然 miss，不会被旧字节污染。
- **写入**：只在摘要校验通过后写。写入是 best-effort：`QuotaExceededError`、隐私模式、`caches` 不可用都静默降级。
- **读取**：先查内存 → Cache API → IndexedDB → 网络。命中只校验 `byteLength`；摘要重校验策略 `verifyOnRead` 默认 `"once-per-page-per-sha"`（首次命中校验一次，之后同页信任）。
- **降级链**：Cache API → IndexedDB → 现行为（每次网络）。三者都不改变渲染语义。
- **并发**：同 sha 的读/写走单飞 `Map<string, Promise<...>>`，避免同一页多个 client 重复写。

`worker-client.ts` 改造点（[initialize](../../src/typst/worker-client.ts#L431-L455)）：

1. `let bytes = this.byteCache.get(path)` → `await this.loadAsset(asset)`（内存 → 缓存 → 网络）。
2. 网络分支加 `cache: "force-cache"`；摘要不符时用 `cache: "reload"` 重取一次，再不符才 `failSession`。
3. 25 个资产改 `Promise.all` + 并发上限 6；消息里的顺序仍按锁清单固定。
4. 摘要策略：默认 `"worker-only"`（Worker 是信任边界，[worker-runtime.ts:334](../../src/typst/worker-runtime.ts#L334) 不变）；主线程只比 size。Worker 报 `assets-mismatch` 时，client 清该 sha 缓存并 `reload` 重试一次。
5. `snapshot()` 增加 `cacheHits/cacheMisses/cacheBytes`，供验收。

接线：`createTypstCompileService` 增加 `assetCache` 选项，由 `index.ts` 创建**每插件实例一个**并传给全局服务与 scoped pool 的所有服务（消除多客户端重复取数）。

### 3.2 CJK 分档模型（W2）

**档位表**（构建期数据驱动，不硬编码在运行时代码里）：

```jsonc
// public/fonts/cjk/tier-index.json（生成物，随包）
{
  "schema": 1,
  "sourceSha256": "<NotoSerifCJKsc-Regular.otf 的 sha>",
  "subsetter": "fonttools-4.46.0 --layout-features= --no-hinting",
  "tiers": [
    // ranges 是枚举结果压缩后的闭区间，不是 Unicode 区块整段
    { "id": "cn/gb2312-l1", "ladder": "cn", "level": "gb2312-l1",
      "path": "fonts/cjk/cn-gb2312-l1.otf", "size": 0, "sha256": "",
      "ranges": [[0x3001,0x3001],[0x4e00,0x4e01]], "count": 0 },
    { "id": "cn/gb2312-l2", "ladder": "cn", "path": "fonts/cjk/cn-gb2312-l2.otf", "...": "..." },
    { "id": "cn/gbk-ext",  "ladder": "cn", "...": "..." },
    { "id": "jp/jis0208-l1", "ladder": "jp", "...": "..." },
    { "id": "jp/jis0208-l2", "ladder": "jp", "...": "..." },
    { "id": "kr/ksx1001",  "ladder": "kr", "...": "..." },
    { "id": "tw/big5",     "ladder": "tw", "...": "..." },
    { "id": "other/ext-a", "ladder": "rest", "...": "..." },
    { "id": "other/ext-b", "ladder": "rest", "...": "..." },
    { "id": "other/compat","ladder": "rest", "...": "..." },
    { "id": "other/misc",  "ladder": "rest", "...": "..." }
  ]
}
```

**分区算法**（`scripts/font-subset/generate.mjs`）：

1. 校验源字体 `size+sha256`（`scripts/font-subset/source-lock.json`）。
2. 按 §2 S2 的字节区间枚举各标准字集（`TextDecoder`，`fatal:true`）。
3. 读源字体 cmap（脚本内置 ~60 行 format 4/12 解析器，避免构建期依赖 Python 解析）。
4. 按顺序做**不相交切分**：`cn/gb2312-l1` → `cn/gb2312-l2` → `cn/gbk-ext` → `jp/*` → `kr/*` → `tw/*` → `rest/ext-a` → `rest/ext-b` → `rest/compat` → `rest/misc`；每档 = 标准集 ∩ cmap − 已分配。CJK 标点/全角符号（`3000–303F`、`FF00–FFEF`）并入 `cn/gb2312-l1`。
5. 逐档调用子集器（优先 `pyftsubset`，可选系统 `hb-subset`），输出 `public/fonts/cjk/<ladder>-<tier>.otf`，并回读 cmap 断言 `输出 cmap == 档位声明集`。
6. 生成 `tier-index.json` 与新的 `scripts/assets-lock.json` 条目（`fonts/cjk/**.otf` 替换原全量字体项）；`totalBytes` 随之更新。
7. 断言：
   - 所有档位两两不相交；并集 == 源 cmap（在包内声明的覆盖范围内）；
   - GB2312 两档合计 6,763、JIS 两档合计 6,355、KS 4,888（与 S2 一致；GBK/Big5 允许 ≤20 偏差并记录在锁里）；
   - **总体积 ≤ 1.25 × 源字体**（子程序复制开销门禁；超限则合并小档或退回「全量 + 仅 L1/L2」的方案 B，见 §7 R-3）。
8. `--check` 模式只比对锁与磁盘，不重新生成（沿用 [build-font-manifest.mjs](../../scripts/build-font-manifest.mjs) 的 `--check` 约定）；`--write` 才落盘，产物差异走 review。

> 交付形态：**包内不再放 24.5 MiB 全量 CJK 字体**，改为放分档文件（总和约等于原体积）。这样「离线完整」不变，运行期按需取档。

### 3.3 运行期档位选择（W3）

新增 `src/typst/tier-selection.ts`（纯逻辑，可单测）：

```ts
export type TierSelection = {
  readonly key: string;                 // sha256(sorted tierIds + indexVersion)
  readonly tierIds: readonly string[];
  readonly assets: readonly RuntimeAsset[];
};
export function selectTiers(
  source: string,
  index: TierIndex,
  settings: TierSettings,
): TierSelection;
```

- **输入**：`prepared.source`（已含模板前缀与预设 preamble，因此预设里的中文也会被算进去）。
- **算法**：取源码码点集合（去重）→ 对每档的 `ranges` 二分查找 → 收集命中的档；`mode:"fixed"` 时改为固定档集合。无命中 → 空集（不加载任何 CJK 档）。
- **正确性**：因为分档是不相交分区且 Typst 合并同族覆盖（S1），「命中哪些档就加载哪些档」= 该文档在字体覆盖上**与今天逐字节等价**；不会出现今天能渲染、明天豆腐块的情况。
- **池化**：`document-worker-pool.ts` 的 key 从 `packageKey` 扩展为 `[packageKey, tierKey]`；全局服务同样走池（`capacity` 维持 2，另加 `maxScopes=4` 上限）。同一文档/同一档位集合复用同一个 Worker；档位集合变化才新建。
- **渲染键**：`createRenderKey` 的 `assets: render_asset_identity` 由「页面级一次」改为「按档位集合记忆化」——新增 `renderAssetIdentityFor(selection)`，并把 `tierKey` 一并写入键；`RENDER_FONT_ASSETS_VERSION` 升为 `cjk-tiers-v1` 使旧缓存整体失效。
- **设置**（`settings.json`，新增严格解析器 `src/features/fonts/tier-settings.ts`）：

```jsonc
{
  "fontTiers": {
    "mode": "dynamic",          // dynamic：按内容取最小档；fixed：永远取下面配置的等级
    "levels": {                 // mode=fixed 时生效；等级 → 需要加载的档位文件由 tier-index 展开
      "cn": "gb2312-l1",        // off | gb2312-l1 | gb2312 | gbk | gb18030
      "jp": "off",              // off | jis0208-l1 | jis0208
      "kr": "off",              // off | ksx1001
      "tw": "off"               // off | big5
    },
    "cjkFont": "bundled"        // bundled | imported:<fileName>
  }
}
```

缺省 = `dynamic` + 内置字体（四级 ladder 全开，动态模式按内容决定实际加载档）。设置面板在「字体现状」附近新增一块：模式、每语种等级（fixed 时可用）、内置/导入字体选择、当前档位统计（命中档/字节）。

### 3.4 协议变更（W3，安全敏感）

`InitializeMessage` 增加两个字段（`worker-protocol.ts`）：

- `tiers: string[]`：本次下发的档位 id，升序、去重、≤ `maxTiers`（如 32）。
- `assets`：从「必须等于 25 项全集」改为「**核心集必选 + 档位集精确匹配**」。

校验规则（替代 [worker-runtime.ts:315-330](../../src/typst/worker-runtime.ts#L315-L330) 的集合相等判断）：

1. 每个 `asset.path` 必须存在于 Worker 内置的**锁全集**，`size/sha256` 必须与锁一致（拒绝任何未锁定字节）。
2. 核心集（2 wasm + 非 CJK 字体）必须全部到齐。
3. `tiers` 中每个 id 必须在该 Worker 内置的 `tier-index` 里，且其 `path` 恰好出现一次；`assets` 里不得出现未声明的 CJK 档文件。
4. 无重复 path；总量 ≤ `maxTotalResourceBytes`（现 128 MiB 预算不变）。
5. `engine.fontDigest` 改为**实际下发字体集的摘要**（按 path 排序拼接后 sha256）；`resourceLockDigest` 同理。`sameEngine` 语义不变，但不同档位集合自然得到不同 identity → 缓存与 worker 会话不会串味。

负向测试必须覆盖：未锁定资产、错误 sha、档位 id 与文件不匹配、重复 path、核心集缺失、`tiers` 超限。

### 3.5 持久化渲染缓存（W5）

新增 `src/renderer/persistent-cache.ts`（IndexedDB）：

```ts
export type PersistentRenderCache = {
  get(key: string): Promise<string | null>;
  put(key: string, presentedSvg: string): Promise<void>;
  clear(): Promise<void>;
  stats(): Promise<{ entries: number; bytes: number }>;
};
```

- 库 `typst-render-cache`、store `records`，值 `{ key, svg, bytes, createdAt, lastUsedAt, schema: 1 }`。
- 上限 12 MiB / 2048 条，写入时 LRU 淘汰；单条 > 1 MiB 拒写。
- 读取时机：`render_key` 算出后、`lru_cache` 检查之前；命中后仍走 `mountSanitizedSvg`（存储的是已净化字符串，读取时再跑一次 `secureExistingSvg` 作纵深防御）。
- 写入时机：呈现提交成功后（与 [index.ts:2787](../../src/index.ts#L2787) 同一处），用 `requestIdleCallback`/微任务批处理，绝不阻塞渲染。
- 失效：`render_key` 已含模板/引擎/预设/主题/后处理/资产摘要/字体栈/宏/preamble → 不需要额外版本；值里带 `schema` 以便将来整体作废。
- 开关：设置项 `cache.persistentRender`（默认开）；设置面板提供「清空渲染缓存」按钮。

### 3.6 用户指定 CJK 字体的子集化（W4，带门禁）

- 新增 `src/features/fonts/subset/hb-subset.ts`：`harfbuzzjs` 的 `harfbuzz-subset.wasm`（683 KB，pin 版本 + sha）绑定，暴露 `subsetFont(bytes, codepoints, flags)`。**门禁**：先修 S4 的 OOB 崩溃（建议：实例化后调用 `_initialize()`；用 `hb.memory.grow` 后重建视图；保持 blob/face 存活到 subset 结束；用 1k/5k/20k 码点回归），并证明输出在 Chrome/Electron 与 Node 下一致。
- 触发点：字体导入时（`features/fonts/custom.ts` 之后），用 [ttf.ts](../../src/features/fonts/ttf.ts) 的 `readFontCoverage` 取 cmap → 按 §3.2 的档位切分 → 子集化 → 存 Cache API（按 sha 寻址）+ `fonts.json` 只留元数据（不再内联 base64）。
- 失败降级：子集器不可用/失败 → 保留今日行为（整字体下发，受 `maxSingleBytes` 16 MiB 限制）；设置面板明确提示原因。
- 存储预算：源字体最大 40 MiB（只读一次），产物按档位存缓存；`fonts.json` 体积从 O(字体) 降到 O(档位数)。
- 若门禁不过：W4 降级为「离线 CLI 预处理」——`scripts/font-subset/cli.mjs --font <path> --out <dir>` 让用户在本机生成档位文件，再通过现有导入入口安装（带锁校验）。计划不因此阻塞 W1–W3/W5。

### 3.7 构建与 CI（W2/W6）

- `scripts/font-subset/`：`standards.mjs`、`cmap.mjs`、`generate.mjs`、`cli.mjs`；`package.json` 增 `build:fonts` / `build:fonts:check`，并接入 `build` 与 `build:offline` 流水线（紧跟 `fetch-assets` 之后）。
- `fetch-assets.mjs`：并发 4–6 + 单资产重试 2 次；顺序语义不变（失败项汇总照旧）。
- CI：`actions/cache` 缓存 `public/fonts` + `public/wasm`，key = `hashFiles('scripts/assets-lock.json','scripts/font-subset/*.mjs')`；`test.yml`/`release.yml` 三个 job 共用。首跑之后 CDN 请求从 72 次/162 MB 降到 0。
- 私有 JSON 读取并行化（[index.ts:488](../../src/index.ts#L488)、[index.ts:886](../../src/index.ts#L886)、[index.ts:1468](../../src/index.ts#L1468)）：启动阶段彼此独立的 `getFile` 改 `Promise.all`。
- 写回批量化：仅在确认 `/api/transaction` 语义与权限后接入；否则维持逐块，但改为受控并发（≤4）以减少串行往返。

---

## 4. 工作分解

> 估算按「1 名熟悉本仓库的工程师」计；每项都必须带单测 + 证据文件。

| ID | 工作 | 关键文件 | 接纳标准（必须可复现） | 估算 |
|---|---|---|---|---|
| **W1** | 资产持久缓存 + 并行取数 + 单次摘要 | `src/typst/asset-cache.ts`(新)、`worker-client.ts`、`worker-service.ts`、`index.ts` | 同页刷新后 `snapshot().assetFetchCounts` 为空；CDP 过滤 `/plugins/<name>/(wasm\|fonts)` 二次加载 0 请求；首次加载请求数 25→25（未分档时） | 3–4 d |
| **W2** | 分档生成 + 锁 + cmap/不变量校验 | `scripts/font-subset/*`、`public/fonts/cjk/tier-index.json`、`scripts/assets-lock.json` | `build:fonts:check` 通过；档位两两不相交、并集 == 源 cmap；体积 ≤1.25×；GB2312/JIS/KS 计数精确 | 4–6 d |
| **W3** | 档位选择 + 协议子集 + 池键 + 设置 | `src/typst/tier-selection.ts`(新)、`worker-protocol.ts`、`worker-runtime.ts`、`document-worker-pool.ts`、`index.ts`、设置面板 | 中文公式只取 T0 档；跨档文档并行取多档；`engine identity` 随档位变化；负向协议用例全绿 | 5–7 d |
| **W4** | 用户字体子集化（门禁） | `src/features/fonts/subset/*`、`custom.ts`、`imported-store.ts`、`settings` | 门禁通过（1k/5k 码点无崩溃、输出 cmap 正确、渲染 A/B 一致）；失败则按 §3.6 降级 | 5–8 d |
| **W5** | 持久化渲染缓存 | `src/renderer/persistent-cache.ts`(新)、`index.ts`、设置面板 | 重开笔记同公式 0 次 Worker 编译；LRU 上限生效；清空按钮可用 | 3–4 d |
| **W6** | 构建/CI/API 往返 | `fetch-assets.mjs`、`.github/workflows/*`、`index.ts` | 第二次 CI 跑 0 次 CDN 下载；启动 `getFile` 并行；失败可回退 | 1–2 d |
| **W7** | 观测与验收工具 | `index.ts` 调试面、`tests/**` | `window.__typstCacheStats` 可读；测试矩阵 §5 全绿 | 1–2 d |

依赖：W1 可与 W2 并行；W3 依赖 W2 的 `tier-index.json` 与 W1 的缓存；W4 依赖 W2 的分档定义；W5 独立；W6 独立。

---

## 5. 测试矩阵

| 编号 | 类型 | 内容 | 通过条件 |
|---|---|---|---|
| T-1 | **兼容性**（防上游变更） | 两个同族、互斥子集字体编译 `"AB"`，断言两个真实字形路径都出现、且与全量字体输出逐字节一致 | 与 §2 S1 相同；上游升级使该行为变化时 CI 红 |
| T-2 | 单测 | `AssetCache`：Cache API 命中/未命中/写失败/配额异常/并发单飞；Cache API 不可用时降级 IndexedDB | 假 `CacheStorage`/`IDBFactory` 下全绿 |
| T-3 | 单测 | `selectTiers`：GB2312 L1/L2、GBK 扩展、JIS、KS、Big5、Ext A/B、标点、空文档、fixed 模式 | 档位集合与预期一致；键稳定 |
| T-4 | 单测 | 档位生成不变量：不相交、并集、计数、体积门禁、`--check` 幂等 | 全绿 |
| T-5 | 协议负向 | 未锁定资产 / 错 sha / 档位不匹配 / 重复 path / 核心缺失 / 超限 | 全部 `assets-mismatch` 类失败，不进入编译 |
| T-6 | 单测 | `PersistentRenderCache`：读写、上限淘汰、schema 不符作废、IndexedDB 不可用降级 | 全绿 |
| T-7 | 端到端（宿主） | 首开含中文公式的文档 → 记录请求清单；刷新 → 断言 0 次资产请求、0 次 Worker 初始化（渲染缓存命中） | CDP Network + `__typstCacheStats` 证据文件 |
| T-8 | 保真 | 分档字体 vs 全量字体：CJK 语料（含 `酉`、`阈`、扩展 A/B 字、标点）SVG 逐字节比较 | 完全一致；不一致即阻断 |
| T-9 | 性能 | 冷启 ready、首编、首传字节（brotli）、峰值内存 | 不低于基线；记录到 `docs/engineering/OPT/bench/` |

所有证据落在 `docs/engineering/evidence/<任务号>/`，格式沿用现有 JSON+md 约定。

---

## 6. 里程碑

| 里程碑 | 内容 | 出口条件 |
|---|---|---|
| **M1** | W1 + W7（+W6 的 CI 缓存） | 二次加载 0 资产请求；冷启不回归；CI 0 次 CDN 下载 |
| **M2** | W2 + W3 | 分档随包；动态选档；跨档并行；T-1/T-3/T-4/T-5/T-8 全绿 |
| **M3** | W5 + W6 收尾 | 重开笔记 0 次 Worker 编译；私有 JSON 并行读取 |
| **M4** | W4（门禁） | spike 修复并过 T-2 同类回归 + 渲染 A/B；否则按 §3.6 降级发布 CLI |

---

## 7. 风险与未决问题

| ID | 风险 | 影响 | 缓解 |
|---|---|---|---|
| R-1 | 同族多文件合并覆盖是**实测行为**而非上游契约 | 上游升级可能变 | T-1 兼容性测试；`tier-index` 内置 `requiresSameFamilyMerge: true`；升级 typst.ts 时先跑 T-1 |
| R-2 | 分档后子集文件总和可能超过全量（CFF 子程序复制） | 包体积上涨 | 体积门禁 ≤1.25×；超限合并小档；兜底方案 B（全量 + 仅 L1/L2） |
| R-3 | GBK/Big5 计数与公开值差 20/7 | 档位边界与文档不一致 | 锁里记录 WHATWG 版本与实测计数；文档标注；必要时引入显式码表 |
| R-4 | Cache API 需安全上下文/配额被清 | 缓存失效 | IndexedDB 降级；任何失败都回退网络；不改变正确性 |
| R-5 | Worker 因档位集合变化频繁重建 | 冷启抖动 | 池化 + `maxScopes`；同文档通常只有 1–2 种档位集合 |
| R-6 | 协议放宽被滥用 | 安全回退 | 只允许「锁全集子集 + 档位精确匹配」；T-5 负向用例；预算上限不变 |
| R-7 | hb-subset 绑定不稳（S4） | W4 失败 | 门禁 + CLI 降级；W1–W3/W5 不依赖它 |
| R-8 | 持久化缓存带来陈旧 SVG | 显示错误 | 键已含全部身份字段；读取时重新净化；提供清空入口 |
| R-9 | `fonts.json` 去 base64 的迁移 | 老用户字体丢失 | 迁移时一次性读旧格式 → 转档位/整字体 → 回读校验；失败保留旧数据并只读 |

未决：

1. 默认档位是否应为 `fixed: cn/gb2312`（更保守）而非 `dynamic`？建议 `dynamic`，因为选择规则在构造上等价于今日覆盖（§3.3），但需要 T-8 先行。
2. 是否顺带移除 5 个零引用字体（Inria×4、Roboto，brotli 338 KB）？属独立决策，不并入本计划。
3. 分档文件是否再压缩（wasm 用 gzip 可 21.7→8.6 MB）：属独立优化，需先有持久缓存，否则每次解压抵消费用。

---

## 8. 回滚

| 变更 | 回滚开关 |
|---|---|
| W1 资产缓存 | 设置 `assets.cache = "off"`（默认 on）；代码路径退化为现行为 |
| W2/W3 分档 | 设置 `fontTiers.mode = "fixed"` + `fixed = "all"`（锁里保留一个 `all` 档 = 原全量字体的等价并集，或直接回退到上一个版本的字体资产） |
| W5 渲染缓存 | 设置 `cache.persistentRender = false` |
| W4 用户字体子集 | 设置 `fontTiers.cjkFont = "bundled"` |

每个 W 独立 commit；`build:fonts:check`、`verify-assets`、`check-release` 三层门禁保持可用。

---

## 9. 与既有文档的关系

- 本计划实现 [DEVELOPMENT_PLAN](../DEVELOPMENT_PLAN.md) M2-4（Cache Storage）与 [DECISION-20261207](OPT/DECISION-20261207-ENGINE-ROADMAP.md) R6（字体按需 + 持久化渲染缓存），并把 [FONT-LOADING-ANALYSIS](OPT/bench/FONT-LOADING-ANALYSIS.md) 的「按需」从「整字体要不要」细化为「按标准档位取哪几档」。
- 与 [ENGINE-MATRIX](OPT/research/ENGINE-MATRIX.md) 记录的「typst.ts 默认回退会联网」互不冲突：本计划不改 `assets:false` 现状，W2 额外用构建期断言锁住「产物里不出现可触发的 CDN 默认值」。

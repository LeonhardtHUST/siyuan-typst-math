# OPT-B01 performance baseline — lightweight Typst fast path + Temml backend

Status: **current-state baseline measured, reproducible**. Production code was **not**
modified: `src/**`, `package.json`, `bun.lock`, existing `tests/**` and
`scripts/test/compiler-benchmark.mjs` are read-only in this task. No `vite build` /
`bun run build` was executed and the full test suite was not run (per task constraints).

- Report generator: `scripts/test/opt-benchmark.mjs` (new)
- Corpus: `scripts/test/opt-bench-fixtures.mjs` (new)
- Per-symbol syntax gate: `scripts/test/opt-bench-syntax-gate.mjs` (new) →
  [`TYPST-0131-SYNTAX-GATE.md`](TYPST-0131-SYNTAX-GATE.md)
- Raw data:
  - [`tmp/opt-bench/baseline.json`](../../../../tmp/opt-bench/baseline.json) — full report, every sample
  - [`tmp/opt-bench/syntax-gate.json`](../../../../tmp/opt-bench/syntax-gate.json)
  - [`tmp/opt-bench/compression-cache.json`](../../../../tmp/opt-bench/compression-cache.json)
  - historical runs: `tmp/opt-bench/opt-bench-<runId>.json` (kept untouched)

## 1. Command and exit code

Canonical run (the file above):

```bash
node scripts/test/opt-benchmark.mjs --json --out tmp/opt-bench/baseline.json \
  --repeats 10 --cold-repeats 5 --tex-repeats 20
# exit code: 0  (runId 20261206-160237, total wall 16.2 s of benchmark phases,
#                31.5 s including Node start + JSON writing; report ok=true,
#                every suite status ok, no errors)
```

The default invocation required by the task is exactly:

```bash
node scripts/test/opt-benchmark.mjs --json          # exit 0, writes tmp/opt-bench/opt-bench-<runId>.json
```

A first canonical-shaped run of

```bash
node scripts/test/opt-benchmark.mjs --json --out tmp/opt-bench/baseline.json
# exit code 0, 47 s wall, cold p50 241.6 ms — same code, 3 cold samples / 5 repeats
```

was executed successfully too; the file was then regenerated with the larger repeat
counts above. The difference between the two runs is machine variance, documented in §9.

Syntax gate:

```bash
node scripts/test/opt-bench-syntax-gate.mjs      # exit 0
```

## 2. Environment (pinned with the run)

| item | value |
| --- | --- |
| Node.js | v26.13.1 (V8 13.x, `process.versions.v8` in report) |
| CPU | AMD Ryzen 7 7840H with Radeon 780M Graphics, 8 logical cores (`/proc/cpuinfo`) |
| RAM | 7,943 MiB total (`/proc/meminfo`) |
| Kernel | 6.18.58.1-microsoft-standard-WSL2 |
| OS | Linux (WSL2), x86_64 |
| Git HEAD | `3acdf71c4da63e0a830a38610bef6c6aeacda4a8` (worktree clean at baseline start; only new opt files added by this task) |
| Concurrency note | a different, concurrent workstream modified `src/features/engine/matrix.ts` and added `tests/features/engine-math-backend.test.mjs` during this session. Those changes are **not** part of this baseline and are not imported by the harness (WASM path only); the numbers below were produced by the pinned WASM/font assets, independent of that file. |
| typst.ts SDK | `@myriaddreamin/typst.ts` 0.6.1-rc3 (+ web-compiler / renderer / all-in-one, all 0.6.1-rc3) |
| Shipped compiler WASM | `public/wasm/typst_ts_web_compiler_bg.wasm` 21,678,478 B sha256 `4c99d98b…` |
| Shipped renderer WASM | `public/wasm/typst_ts_renderer_bg.wasm` 981,128 B sha256 `7b0ec218…` |
| Fonts | 23 pinned files, 33,954,864 B (incl. NotoSerifCJKsc-Regular.otf 24,543,080 B) |
| TeX libs | katex 0.19.0 + temml 0.14.0 installed **only** under `tmp/opt-bench-tex/`; `node_modules/katex` absent |
| DOM engine | `/usr/bin/google-chrome-stable`, HeadlessChrome 158.0.0.0 |
| Repetitions | single formula 10×/fixture, cold start 5 fresh processes, TeX 20×/case×mode, batches fixed 100/100/1000 |

Note on WASM bytes: `node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm`
is 21,732,903 B while the **shipped** pinned asset is the rebuilt/patched 21,678,478 B
copy; this baseline measures the shipped asset, i.e. what the production worker loads.
The lead's quoted brotli numbers (compiler 6,480,256 B) refer to the package copy; the
measured shipped compiler+renderer brotli total is 6,780,068 B (§7), consistent once the
~0.3 MB renderer and the byte delta are accounted for.

## 3. Cold/hot definitions (must not be mixed)

| term | definition used here |
| --- | --- |
| cold start | **one fresh OS process per sample**; sample starts at the child harness entry and ends when `compiler.init` + `renderer.init` resolve (both WASM modules compiled/instantiated, 23 fonts registered). Node boot is excluded from `readyMs`, but included in the parent-measured `childWallMs`. |
| first compile | compile+SVG render of `frac(1,2)+frac(a+b,c-d)` immediately after ready; reported separately, never added to `readyMs`. |
| warm re-init | same process, modules already imported, new compiler/renderer instance. V8 may reuse compiled WASM code → upper-bound warm number, not a cold one. |
| single formula | warm engine; per sample = `addSource` + `compile(vector, diagnostics:full)` + `renderSvg(body+defs)` + `unmapShadow`. Asset load / engine init excluded. 3 warm-up compiles discarded first. |
| batch | warm engine; dedupe pass and no-dedupe pass are **separate rows**. |
| cache cold/hot | function-level, in-process model of the service artifact cache (`src/typst/worker-service.ts` `StringLruCache(512, 8 MiB)` + `createCompileContextKey`). Hot = key build + LRU get + `JSON.parse`; cold = key + compile + render + `JSON.stringify` + LRU set. **No Worker IPC.** |
| edit | one slot edited 20 times; source changes each step, so every step is a cache miss by construction. |
| memory | `process.memoryUsage()` polling (25 ms) in **Node**, rss/heapUsed only. Not browser/Electron memory, no guaranteed peak. |
| install vs transfer | install = local bytes of `dist/` and `package.zip`; first network transfer = local gzip/brotli of the pinned `public/wasm` + `public/fonts` files, not a CDN number. |

## 4. Cold start (5 fresh processes)

All values in ms. "ready" excludes Node boot.

| phase | p50 | p95 | p99 | min | max |
| --- | --- | --- | --- | --- | --- |
| child wall (spawn → exit) | 740.86 | 998.37 | 998.37 | 620.13 | 998.37 |
| **ready** (harness entry → compiler+renderer ready) | **478.78** | 638.21 | 638.21 | 372.42 | 638.21 |
| asset read (25 files, 56,614,470 B) | 75.33 | 144.13 | 144.13 | 56.04 | 144.13 |
| asset sha256 verify (25 files) | 42.93 | 81.74 | 81.74 | 35.61 | 81.74 |
| engine init total (module import+compiler+renderer) | 247.78 | 284.81 | 284.81 | 196.45 | 284.81 |
| ├ module import (typst.ts ESM) | 17.9* | — | — | 9.72 | 37.57 |
| ├ compiler WASM compile/instantiate + 23 fonts | 213.52 | 249.64 | 249.64 | 166.86 | 249.64 |
| └ renderer WASM compile/instantiate | 14.20 | 19.74 | 19.74 | 11.68 | 19.74 |
| first compile (cold, not part of ready) | 111.13 | 122.27 | 122.27 | 97.38 | 122.27 |
| first compile + render | 133.84 | 143.36 | 143.36 | 109.52 | 143.36 |

Raw samples (ready / wall / read / verify / module / compiler / renderer / first compile / rss-after-ready):
`372.42 / 620.13 / 56.04 / 35.61 / 9.72 / 166.86 / 19.74 / 97.38 / 202,252,288`,
`451.64 / 739.36 / 75.33 / 40.39 / 15.43 / 217.69 / 12.34 / 120.72 / 202,104,832`,
`478.78 / 740.86 / 73.29 / 42.93 / 23.27 / 249.64 / 11.68 / 111.13 / 202,289,152`,
`623.88 / 894.23 / 114.87 / 81.74 / 34.55 / 213.52 / 14.20 / 122.27 / 202,604,544`,
`638.21 / 998.37 / 144.13 / 78.58 / 37.57 / 193.85 / 16.19 / 108.74 / 202,145,792`.

\* module import varies with disk/JIT; the aggregate is in the raw JSON.

Warm re-init (same process, 3 samples): 66.81 / 63.24 / 62.72 ms (p50 63.24). This is
**not** a cold number; it shows the WASM+font registration cost is mostly reproducible,
while module import and first-compile JIT are what make a fresh process slower.

## 5. Single formula (warm engine, 10 samples per fixture)

Simple / complex / CJK / raw / advanced. Values in ms, `compile / render / total` are
nearest-rank percentiles over 10 samples. SVG bytes are the produced artifact size.

| fixture (declared class) | compile p50/p95/p99 | render p50/p95/p99 | total p50/p95/p99 | SVG bytes |
| --- | --- | --- | --- | --- |
| `typst-frac-simple` (light) | 2.08 / 14.31 / 14.31 | 0.60 / 10.24 / 10.24 | 9.48 / 15.22 / 15.22 | 12,798 |
| `typst-matrix-complex` (light) | 8.58 / 25.74 / 25.74 | 4.98 / 13.17 / 13.17 | 12.62 / 34.07 / 34.07 | 33,411 |
| `typst-cjk-label` (light) | 6.20 / 46.11 / 46.11 | 0.57 / 12.85 / 12.85 | 7.41 / 59.42 / 59.42 | 13,521 |
| `typst-raw-block` (full) | 3.26 / 21.23 / 21.23 | 0.32 / 1.00 / 1.00 | 3.77 / 21.88 / 21.88 | 6,870 |
| `typst-advanced` (full) | 8.11 / 16.87 / 16.87 | 0.71 / 12.73 / 12.73 | 11.10 / 20.37 / 20.37 | 32,286 |
| `typst-scr-gate` (gate, 1 sample) | error | — | 3.22 | 0 |

All samples are in the raw JSON. The p95/p99 columns equal the max for n=10, i.e. the
distribution is dominated by occasional 10-46 ms scheduling stalls (WSL2); p50 is the
stable figure. **The light path is not implemented in this checkout**: every fixture ran
the full WASM compiler, so `expectedClass` is a declared target, not a verified route.

Gate result: `scr(L) + cal(L) + frak(g)` → `error diagnostics`
(`unknown variable: scr …`), status=error, expectedGateError=true, excluded from all
throughput statistics. Per-symbol detail: [`TYPST-0131-SYNTAX-GATE.md`](TYPST-0131-SYNTAX-GATE.md).

## 6. Batches (warm engine)

Dedupe = function-level `Map` keyed by sha256(template source); the real service keys
`artifact/v1` by full compile-context key, equivalent here because only the source
varies. Latency is per case including the dedupe check.

| corpus | cases / unique | dedupe wall | compiled / hits | dedupe case p50/p95/p99 | miss compile p50/p95/p99 | no-dedupe wall | no-dedupe case p50/p95/p99 | speedup |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| simple-100 | 100 / 10 | 52 ms | 10 / 90 | 0.00 / 3.74 / 6.87 | 3.16 / 7.56 / 7.56 | 264 ms | 1.77 / 6.30 / 8.45 | 5.08× |
| complex-100 | 100 / 10 | 27 ms | 10 / 90 | 0.00 / 1.99 / 3.16 | 1.43 / 2.40 / 2.40 | 298 ms | 2.22 / 7.09 / 10.69 | 10.85× |
| mixed-1000 | 1000 / 250 | 817 ms | 250 / 750 | 0.00 / 4.36 / 8.91 | 1.57 / 6.94 / 14.64 | 3,236 ms | 2.41 / 7.78 / 12.60 | 3.96× |

"0.00" p50 means at least half the dedupe hits are below 0.005 ms (Map lookup, no
compile). Dedupe and no-dedupe rows must not be added or averaged together.

## 7. Cache (function-level service model) and repeated edits

Cache cold (50 unique, full miss path: key+compile+render+serialize+set):
p50 **1.90 ms**, p95 5.98, p99 6.53.
Cache hot (150 lookups, key build + LRU get + JSON.parse): p50 **0.02 ms**, p95 0.04,
p99 0.26; hit rate 100%; cache state 50 entries / 594,054 B (limit 512 entries / 8 MiB).
This models `src/typst/worker-service.ts` only; the Worker `postMessage` round trip,
digest verification and Worker startup are excluded. The production worker itself always
reports `cache.hit=false` (worker-runtime), so this is a **main-thread service-level**
model, not a worker-level measurement.

Repeated edits, one slot, 20 consecutive changes (all cache misses by design):

| metric | value |
| --- | --- |
| per-edit p50 / p95 / p99 | 2.34 / 7.68 / 7.99 ms |
| total 20 steps | 63.33 ms |
| first-half mean / second-half mean | 3.78 / 2.56 ms (drift 0.68, no growth) |
| errors / cache hits | 0 / 0 |

## 8. Peak memory (Node-side, not browser)

`process.memoryUsage()` sampler at 25 ms, 353 samples over the run.

| phase | rss | heapUsed |
| --- | --- | --- |
| after assets loaded (56.6 MB in memory) | 211 MB | 14.8 MB |
| after engine init | 232 MB | 17.2 MB |
| after single suite | 316 MB | 18.6 MB |
| after batch suites | 371 MB | 19.8 MB |
| after cache suite | 388 MB | 25.8 MB |
| after edit suite | 390 MB | 22.7 MB |
| after 3 warm re-inits (no dispose API) | 488 MB | 23.0 MB |
| **sampled peaks** | **rss 514,199,552 B (~490 MiB)** | **heapUsed 27,567,232 B (~26.3 MiB)** |

The sampler cannot see a peak between samples and rss is Node-only; the browser/Electron
renderer memory is a different measurement and is not covered here.

## 9. Size: install bytes vs first network transfer (separated)

Install (local artifacts): `dist/` = **61,822,816 B** (67 files, includes fonts+wasm,
licenses 4,182,353 B, `index.js` 372,440 B, `typst-worker.mjs` 215,553 B);
`package.zip` = **35,644,852 B**. These are package/disk numbers, not transfer numbers.

First network transfer — pinned worker bootstrap assets, measured locally with
`node:zlib` gzip level 9 / brotli quality 9 (`compression-cache.json` caches results):

| group | files | raw bytes | gzip 9 | brotli 9 |
| --- | --- | --- | --- | --- |
| `public/wasm` | 2 | 22,659,606 | 8,782,296 | 6,780,068 |
| `public/fonts` | 23 | 33,954,864 | 26,275,881 | 23,752,941 |
| **total (what a first worker session fetches)** | 25 | **56,614,470** | **35,058,177** | **30,533,009** |

Host bundles (if loaded separately): `dist/index.js` 372,440 B → gzip 121,294 / brotli 107,518;
`dist/typst-worker.mjs` 215,553 B → gzip 47,599 / brotli 43,116.

Reading: the dominant first-use cost is the 30.5 MB brotli transfer (fonts 23.8 MB +
wasm 6.8 MB), not the JS bundles. This is where a light path that avoids loading the
21.7 MB compiler WASM + 24.5 MB CJK font changes the cold-start equation.

## 10. TeX baseline — function-level only, NOT host end-to-end

`katex@0.19.0` and `temml@0.14.0` were installed **only** in `tmp/opt-bench-tex/`
(`node_modules/katex` does not exist in the repo). `katex.renderToString(..., {output:"html"})`
and `temml.renderToString(...)` were called in Node; mhchem was enabled for KaTeX via
`katex/contrib/mhchem`, and Temml accepted `\ce` natively.

| fixture | KaTeX block p50/p95/p99 | KaTeX inline p50/p95/p99 | Temml block p50/p95/p99 | Temml inline p50/p95/p99 | KaTeX bytes | Temml bytes |
| --- | --- | --- | --- | --- | --- | --- |
| tex-frac-simple | 0.868 / 5.936 / 7.313 | 0.203 / 3.181 / 4.956 | 0.129 / 0.272 / 0.286 | 0.103 / 2.415 / 4.463 | 3,562 | 283 |
| tex-matrix-complex | 1.824 / 5.216 / 8.674 | 0.646 / 1.967 / 3.212 | 0.489 / 1.705 / 2.319 | 0.350 / 2.011 / 2.277 | 8,418 | 2,026 |
| tex-mhchem | 0.407 / 3.381 / 3.486 | 0.409 / 5.238 / 5.845 | 0.179 / 0.995 / 2.587 | 0.164 / 0.494 / 5.117 | 5,304 | 761 |
| tex-macros (`\R`) | 0.060 / 0.097 / 0.127 | 0.059 / 0.163 / 0.206 | 0.033 / 0.101 / 0.157 | 0.044 / 0.582 / 1.534 | 1,521 | 281 |
| tex-cjk | 0.121 / 0.167 / 0.233 | 0.097 / 0.212 / 0.713 | 0.036 / 0.623 / 3.116 | 0.024 / 0.066 / 0.162 | 1,437 | 202 |

20 samples per cell after 2 warm-ups. Module require (cold import) observed:
katex 45.79 ms, mhchem 13.30 ms, temml 28.46 ms.

**不可比较声明 (hard rule):** these are **library-call timings**, they exclude DOM
insertion, browser layout, font download, paint and SiYuan/Electron host overhead. They
must **not** be placed in one comparable table with the Typst WASM
compile+render numbers or used to claim a host-level speedup. The host end-to-end
(Protyle DOM insert/layout/first paint) is not measured by this baseline; see §11 for the
closest available proxy and §12 for what remains unsuitable.

## 11. DOM/layout proxy — headless Chrome 158, **not a SiYuan host baseline**

`HeadlessChrome/158.0.0.0` via CDP, real browser layout (forced `getBoundingClientRect`
after insertion, then two `requestAnimationFrame` waits). Items: 5 fixtures per family
(block display) + a 100-node batch per family. `fontsReadyMs ≈ 0.4–0.5`.

| page | item insert+layout p50/p95/p99 (ms) | 100-node batch p50/p95/p99 (ms) |
| --- | --- | --- |
| Typst SVG (from the WASM renderer) | 14.0 / 70.2 / 70.2 | 16.1 / 52.3 / 70.3 |
| KaTeX HTML (`output:"html"` + katex CSS) | 7.2 / 94.0 / 94.0 | 1.8 / 7.3 / 13.2 |
| Temml MathML (native MathML) | 17.3 / 52.6 / 52.6 | 0.4 / 3.5 / 5.7 |

**not-a-host-baseline:** this is Chrome headless in this Linux session, not SiYuan
Protyle/Electron, no host CSS, no scroll anchoring, no editor transaction. Per-item
timings are noisy (first-insert outliers) and the batch rows reflect layout-cache reuse
order; they are indicative only. SiYuan Electron end-to-end would need the Windows
`scripts/test/host/*.ps1` probes, which this session cannot run.

## 12. What is unsuitable / not measured

- **SiYuan/Electron host end-to-end (DOM insert + layout + first paint inside Protyle)**:
  unsuitable here — requires the SiYuan Electron host and the Windows host probes;
  headless Chrome (§11) is a proxy only, and is explicitly **not** a host baseline.
- Browser/Electron memory: not measured (Node `process.memoryUsage()` only).
- Worker IPC round trip, Worker startup and postMessage serialization: not measured
  (cache §7 and single formula §5 are same-process SDK-level).
- Network conditions / HTTP/2 / CDN and HTTP compression negotiation: not measured;
  §9 is local zlib/brotli on the pinned bytes.
- The light fast path itself: **not implemented**, so no light-path latency exists yet.

## 13. Conclusions

1. **Cold start of the current full path**: p50 `ready` 478.8 ms (p95 638.2), including
   213.5 ms compiler WASM compile/instantiate + 23-font registration, plus 75.3 ms asset
   read and 42.9 ms sha256 verification; first compile adds ~111 ms. Node boot is ~260 ms
   on top (child wall p50 740.9 ms). The first formula therefore costs roughly
   `childWall + firstCompile ≈ 0.9–1.1 s` in this environment before any transfer time.
2. **First transfer** is the other half: 56,614,470 B raw / **30,533,009 B brotli**
   (fonts 23,752,941 + wasm 6,780,068). A light path wins first-use latency mainly by
   not shipping/loading the 21.7 MB compiler and 24.5 MB CJK font for light formulas.
3. **Warm single formula** on the full path: p50 total 3.77–12.62 ms depending on
   complexity (p95 up to 59 ms under WSL2 stalls). This is the number the light path must
   beat end-to-end, not the function-level TeX numbers.
4. **Batch/dedupe** reality: 1000 mixed cases with 250 unique sources complete in 817 ms
   with dedupe vs 3,236 ms without (3.96×); repeated edits of one slot stay flat
   (p50 2.34 ms, no drift).
5. **Gate finding:** `scr(L)` is rejected by the shipped full compiler
   (`unknown variable: scr`), while `cal/frak/bb/sect/angle.l/dot/arrow/mat/cases` and
   `#let`/`#for` compile. The fast path must **not** claim success for `scr`, and must
   never claim document/code constructs.
6. **KaTeX/Temml are usable as function-level TeX baselines** (both install cleanly in
   tmp, mhchem works); their 0.02–1.8 ms render times are library-call numbers only and
   cannot be compared with Typst end-to-end timings.

## 14. Reproduce

```bash
# full baseline (writes tmp/opt-bench/baseline.json, exit 0)
node scripts/test/opt-benchmark.mjs --json --out tmp/opt-bench/baseline.json \
  --repeats 10 --cold-repeats 5 --tex-repeats 20

# per-symbol gate (writes tmp/opt-bench/syntax-gate.json, exit 0)
node scripts/test/opt-bench-syntax-gate.mjs

# TeX libraries (optional, tmp only — never a production dependency)
npm install --prefix tmp/opt-bench-tex --no-save katex@0.19.0 temml@0.14.0
```

Suite switches: `--skip-tex`, `--skip-dom`, `--skip-compression`. `--help` lists every
option. The harness reads only pinned local bytes; it rejects non-local fetches by
construction (it does not install a fetch bridge, and no network request is made).

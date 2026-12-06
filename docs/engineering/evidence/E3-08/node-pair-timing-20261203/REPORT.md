# E3-08/task-66 — Local paired engine timing

**Status: measured; not an acceptance gate.** In these six matched blocks, the candidate’s **first whole-PDF compile** was slower in all six (+17.01 ms median paired delta; 36.40 → 51.98 ms side medians). This was the first invocation of PDF **after one math compile/render**, not the first engine call. Compiler WASM initialization alone was slower in 5/6 (+7.85 ms paired median); total engine initialization did not show a consistent slowdown (3/6 higher, −0.97 ms paired median). Warm workloads do not show a consistent slowdown across blocks. These are observations on two fixtures; no inference about release, devices, Worker/UI latency, mobile, or sustained use.

## Exact inputs and correctness

The Node process rehashed its selected compiler, the frozen renderer, and all 23 font files against prior evidence **before initializing**. An independent `sha256sum` check reproduced all six [engine digests](run02/engine.sha256). The two frozen WASMs match the [asset lock](../../scripts/assets-lock.json#L121-L130); the candidate matches the [build receipt](../../docs/engineering/evidence/E5-02/wasm-range-abi-20261203/build/outputs.sha256#L6-L7). The glue is the exact local unbundled ESM from [task-56](../../docs/engineering/evidence/E3-08/compiler-parity-20261203/REPORT.md#L9-L17), not a Worker bundle. The frozen renderer here means identical bytes/configuration, instantiated independently in each fresh process. Direct byte-fed init, no SDK, candidate shim, module substitution, or fallback.

| Selection | Glue SHA-256 (bytes) | WASM SHA-256 (bytes) |
|---|---|---|
| Old locked warning compiler | `13873a6012252c5363ad2dacf1790d0b542eec3d2752917cc9e4ff8b4859fb25` (47,666) | `4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295` (21,678,478) |
| Task-17 candidate compiler | `76ce52d377ece9a2f0c4db6da558f9115ef6215353a70419a84934d562136ff0` (49,091) | `050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f` (21,779,129) |
| Shared renderer | `d63f94417c70a038b12202c099aa6be40b755c260b7ed1a11b7ec60cfaa2ec29` (94,823) | `7b0ec2183bb6a68d830b169d71febf8c501c320d5a4d90944211b309ec224aa2` (981,128) |

Fonts: 23 files, 33,954,864 bytes, lock-file order and verified size/hash; ordered `{path,size,sha256}` list digest `3904ca202be78e6cfa9aa76a84a1a6a378de9f13ac49ca77ad70917a3564a2c9`. The [raw records](run02/01-old.json) include exact paths, sizes, digests and per-file I/O/hash timings.

- Math SVG: the integral/fraction fixture (248 B); all 192 SVGs matched task-56’s 21,378 B and SHA-256 `0db78dfcdb7ff5cda0c220753928b9885e343246be328723bed19dcada8f2661`.
- Full PDF: two-page, 144×96 pt, fixed-date fixture (214 B); all 192 PDF results matched task-56’s 6,868 B and SHA-256 `05fc70627cde71a8501a0633a41b5caf11b85e14ef8e915eec0c6b16078ec7e0`. This times PDF generation, not PDF readback. The diagnostic envelope also matched on all 384 compile calls.
- **Raw vector mismatch disclosed:** the [initial probe](run01/01-old.json) aborted when the second old math vector was incorrectly required to equal the task-56 *first-call* vector. The SVG matched on that call. The measured series preserves and checks the side-specific first-call pin but records all repeat vector hashes without requiring first-call identity. All repeat vectors were 5,672 bytes; both sides’ raw hashes changed on repeats, reproducibly by repeat index across the six processes per side, and differed across sides at every matched index. Exact SVG parity does not imply vector byte parity. No observable SVG/PDF hash mismatch or host refusal in the measured series. No new PDF reader or general correctness suite run.

## Run protocol

- Linux x86-64 WSL2 (`6.18.58.1-microsoft-standard-WSL2`), AMD Ryzen 7 7840H, 8 guest CPUs visible; shared host, not CPU-pinned, OS page cache not flushed or claimed cold. Node `v24.22.3`. No browser, SiYuan, DOM, UI, or released CSP path exercised.
- [Launcher](run.sh) ran six sequential blocks (`old/new`, `new/old`, repeated three times), 12 distinct processes, one compiler and one renderer per process. Process-cold = fresh Node/WASM process only. Explicit asset file reads and hashes measured independently of import, WASM init, registration and builder calls. ESM import includes the loader’s separate file read and JS work. Engine init totals exclude explicit input reads and hashes and include small JS/checkpoint overhead. No claim that disk or kernel caches are cold.
- [Harness](measure.mjs) maps the same virtual sources before each compile, unmaps afterward, and frees each render session. Per-process pass 0 is reported separately; passes 1–3 warm up; passes 4–15 give 12 warm timings per fixture per process (72 per side). Same compiler/renderer and repeated sources in each process; engine-internal reuse not disabled, no harness output cache. PDF includes export in the compile call. Math render includes fresh session/reset/SVG serialization/free. Compile timings exclude source mapping, hashing, checks and cleanup. The `compile + render` measure is the sum of the two intervals, not end-to-end.
- Cleared environment, `TZ=UTC`, JS wall clock fixed to `2025-01-02T03:04:05.000Z` plus the document’s explicit PDF date. Durations use monotonic `performance.now()`. Scoped Node permission allow-list for local reads, no Node filesystem writes or child/worker/addon grant; shell captures reports only in scratch. Dirty worktree/frozen inputs not changed. Common browser-style and Node JS network/client/listener entry points replaced with deny-and-count stubs before import; **zero attempts** across measured processes. This is not an OS-level air-gap proof. No fetch bridge/registry, no offline namespace wrapper. Existing [compiler benchmark](../../scripts/test/compiler-benchmark.mjs) read as evidence, not run.
- Per process: 12 s wall deadline (+1 s kill grace), 8 s soft/9 s hard CPU, 256 MiB V8 old-heap setting, 1.5 GiB `RLIMIT_DATA`, 2 TiB virtual address-space cap (V8/WASM reservations; **not** an RSS cap), 1 MiB/file and no core dump. Aggregate: 12 sequential bounded processes, 75 s wall deadline (+2 s kill grace). These are scratch safeguards, not product thresholds. HOME and TMPDIR are isolated under this scratch directory.

## Results

Time values below are **median / nearest-rank p95** in ms. Warm matched comparison uses each process’s median across its 12 measured repeats, not 72 independent processes. With six process values per side, nearest-rank p95 is the maximum. Last column is the median of blockwise `candidate − old` deltas and block count with positive delta; it need not equal the difference of side medians.

| Metric | Old | Candidate | Paired Δ (higher blocks) |
|---|---:|---:|---:|
| Explicit asset file reads | 78.00 / 84.64 | 71.54 / 120.21 | −4.71 (2/6) |
| Explicit asset SHA-256 | 54.36 / 64.81 | 53.09 / 55.30 | −1.13 (1/6) |
| Compiler import | 4.75 / 7.61 | 4.68 / 6.04 | −0.44 (2/6) |
| Compiler WASM init | 98.61 / 151.56 | 112.07 / 131.79 | +7.85 (5/6) |
| Register fonts | 112.06 / 156.55 | 109.92 / 163.30 | −7.88 (2/6) |
| Compiler build | 1.86 / 4.98 | 1.88 / 2.74 | +0.02 (3/6) |
| Compiler init total | 218.12 / 326.03 | 229.96 / 311.71 | −0.77 (3/6) |
| Renderer init total | 27.38 / 35.88 | 29.78 / 37.25 | +0.82 (3/6) |
| Engine init total | 244.97 / 364.91 | 259.52 / 359.62 | −0.97 (3/6) |
| First math compile | 144.77 / 161.57 | 152.97 / 174.36 | +4.29 (3/6) |
| First math render | 20.45 / 26.88 | 19.45 / 20.53 | −1.27 (3/6) |
| First math compile + render | 164.34 / 183.92 | 172.15 / 194.75 | +4.56 (4/6) |
| **First whole PDF** | **36.40 / 44.13** | **51.98 / 58.82** | **+17.01 (6/6)** |
| Warm math compile | 0.925 / 1.073 | 0.940 / 1.058 | +0.000 (3/6) |
| Warm math render | 0.729 / 0.795 | 0.719 / 0.760 | −0.002 (3/6) |
| Warm math compile + render | 1.635 / 1.950 | 1.721 / 1.835 | +0.011 (4/6) |
| Warm whole PDF | 0.534 / 0.690 | 0.609 / 0.684 | +0.003 (3/6) |

For descriptive context only, the pooled-repeat p95s (72 correlated repeats per side) were 2.976 → 3.098 ms for math compile + render and 1.105 → 0.881 ms for PDF. The [summary JSON](run02/summary.json) contains full-precision blockwise values, paired deltas, per-stage max/median/p95, pooled warm values, vector hashes by pass, and ordered raw-record names. [Order log](run02/order.tsv) confirms the launch sequence and exits. For first PDF the ordered old/candidate pairs in ms were `38.55/58.82, 44.13/56.45, 31.57/47.51, 27.56/45.65, 41.37/44.22, 34.25/58.42`.

### Memory

| Per-process quantity (MiB) | Old median / p95 (= max) | Candidate median / p95 (= max) |
|---|---:|---:|
| RSS immediately after both builds | 136.21 / 139.93 | 136.47 / 159.84 |
| Maximum of phase-boundary RSS samples | 195.92 / 196.03 | 196.35 / 196.50 |
| **Kernel-reported process peak RSS** | **216.37 / 216.82** | **216.74 / 217.45** |
| Compiler WASM linear size, largest sampled | 42.250 / 42.250 | 42.313 / 42.313 |
| Renderer WASM linear size, largest sampled | 1.313 / 1.313 | 1.375 / 1.375 |

Phase samples use `process.memoryUsage.rss()` after input verification, initialization milestones, each fixture call, and disposal (plus startup). They can miss transients inside synchronous WASM. `process.resourceUsage().maxRSS` is the Linux process high-water value in KiB up to the end-of-test read before report serialization; it is not their maximum. Separate WASM measurements read only the exported `WebAssembly.Memory.buffer.byteLength` from each glue’s init return; no copying, growth, or mutation. Linear capacity is not resident bytes and must not be added to RSS. The candidate observed one extra 64-KiB page in each engine under this workload. This does not test memory retention or mobile budgets.

## Replay

From repository root, use a fresh series name. The analysis step is read-only except for the redirected report.

```bash
/usr/bin/env -i PATH=/usr/bin:/bin /bin/bash tmp/e308-engine-performance-pair/run.sh replay1
base="$(pwd -P)/tmp/e308-engine-performance-pair"
(set -o noclobber; /usr/bin/env -i PATH=/usr/bin:/bin HOME="$base/home" TMPDIR="$base/tmp" TZ=UTC LANG=C /usr/bin/python3 -IB "$base/summarize.py" replay1 > "$base/replay1/summary.json")
```

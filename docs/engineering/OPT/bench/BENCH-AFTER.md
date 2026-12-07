# BENCH-AFTER — OPT-B02 fast path (Typlet 0.2.0) vs full Worker path

Status: **measured, same machine / same methodology as OPT-B01**. Production code,
the renderer and the fast path module were **not modified**. Raw data:
[`tmp/opt-bench/after.json`](../../../../tmp/opt-bench/after.json).

- Harness: [`scripts/test/opt-bench-fastpath.mjs`](../../../../scripts/test/opt-bench-fastpath.mjs) (new)
- Fast path under test: `src/renderer/fastpath/` (read-only import) +
  `tmp/opt-research/unpacked/typlet-0.2.0/package/dist/mathml.js` (real module, injected
  via loader; `TYPST_FASTPATH_TYPLET` can point elsewhere)
- Full-path reference: OPT-B01 [`baseline.json`](../../../../tmp/opt-bench/baseline.json),
  run `20261206-160237` on the same host (Node v26.13.1, AMD Ryzen 7 7840H 8C, WSL2
  kernel 6.18.58.1, git HEAD `3acdf71`)
- Command / exit code: `node scripts/test/opt-bench-fastpath.mjs` → **exit 0**
  (also `--json`, exit 0). One fresh fast-path child process per cold sample.

## 1. Does the fast path really skip WASM/Worker initialization? (proof)

`createTypstCompileService` from the real `src/typst/worker-service.ts` was constructed
with a `workerFactory` spy that increments a counter and throws. All fast-path cold and
warm renders ran while the counter was observed.

| observation | value |
| --- | --- |
| `workerFactory` calls during the entire fast-path phase | **0** |
| positive control: one `service.compileSvg(...)` attempt after that phase | **1** (error `Cannot create Worker`) |
| fast-path cold process rss after preload | 127–133 MB (full path: ~202 MB after engine ready) |
| fast-path imports/inits compiler or renderer WASM | **no** |

The positive control proves the counter is live; the 0 proves the fast path never
constructs a Worker and never initializes the compiler/renderer WASM.

## 2. Cold start (fresh process per sample, 3 samples)

| metric | p50 | samples |
| --- | --- | --- |
| fast path: process wall (spawn→exit, includes Node boot) | 1,238 ms | 1,238 / 1,403 / 937 |
| fast path: **ready** (harness entry → module loaded + preload) | **140.5 ms** | 141 / 152 / 123 |
| ├ fast path module import (`src/renderer/fastpath` + typst.ts-free) | 101.7 ms | — |
| └ Typlet `dist/mathml.js` dynamic import (240,049 B) | rest of ready | — |
| first visible result: first `render()` after ready | **21.9 ms** (first call includes Typlet lazy glyph/metric init) | 21.9 / 22.1 / 13.7 |
| **ready + first render** | **≈162 ms** | — |

Full-path baseline on the same host: cold `ready` p50 **478.8 ms** + first compile p50
**111.1 ms** (WASM compile/instantiate + 23-font registration). Fast path reaches a first
visible result in **≈162 ms vs ≈590 ms**, and requires a **70,427 B** Typlet script
instead of the **30,533,009 B** (brotli) forced worker bootstrap transfer. Both cold
numbers exclude/incl Node boot differently: the fast-path wall row is spawn→exit, the
ready row excludes Node boot; the full-path `ready` also excludes Node boot, so
**162 ms vs 590 ms is apples-to-apples**.

## 3. Hot single formula (fast path, backend render only, 10 samples after 1 warm-up)

| fixture | class | status | fast p50 / p95 / p99 (ms) | MathML bytes |
| --- | --- | --- | --- | --- |
| typst-frac-simple | light | rendered | 1.363 / 8.091 / 8.091 | 440 |
| typst-matrix-complex | light | rendered | 2.153 / 10.914 / 10.914 | 1,276 |
| typst-cjk-label | light | rendered | 0.675 / 2.833 / 2.833 | 698 |
| typst-advanced | full | rendered | 1.239 / 5.224 / 5.224 | 1,249 |
| typst-scr-gate | gate | rendered by backend, but classifier = **uncertain** → routed to full compiler | 0.238 | 273 |
| typst-raw-block | full | **needs-full-compiler(unsupported)** | — | — |

Raw Typlet control in the same child process (10 warm-up + 100 calls, no fastpath
wrapper): `renderToString` p50 0.208/0.154/0.192 ms; `renderToResult` p50
**0.085/0.115/0.142 ms**. The wrapper's own p50 (0.675–2.153 ms) is higher because it maps
warnings, builds diagnostic objects and was measured under WSL2 scheduling noise; the raw
control matches the 0.098–0.611 ms/op figure reported by the lead. Report both, do not
mix them.

Full-path warmth reference (OPT-B01): compile+render p50 total 3.77–12.62 ms.

## 4. Batches (same corpora as OPT-B01, fast path render-only)

| corpus | cases / unique | fast dedupe wall | fast no-dedupe wall | full path dedupe / no-dedupe (baseline) | speedup vs full (dedupe) |
| --- | --- | --- | --- | --- | --- |
| simple-100 | 100 / 10 | **10.46 ms** (90 hits) | 13.55 ms | 52.03 / 264.37 ms | 5.0× |
| complex-100 | 100 / 10 | **5.18 ms** (90 hits) | 57.89 ms | 27.45 / 297.68 ms | 5.3× |
| mixed-1000 | 1000 / 250 | **77.76 ms** (750 hits) | 212.14 ms | 817.15 / 3,236.23 ms | 10.5× |

Comparability: fast-path rows are `render()` only; full-path rows include
`addSource + compile + renderSvg + unmapShadow`. Output kind differs (MathML vs SVG), so
these are latency/route comparisons, not pixel-equivalent work.

## 5. Cache hot and output bytes

- Cache hot (function-level `Map` keyed by sha256(displayMode:source), 50 entries × 3
  rounds): p50 **0.0025 ms**, p95 0.0039 ms, 150/150 hits. Cold render p50 0.101 ms.
- Output bytes, same sources (`after.json.outputBytes.pairs`):

| pair | MathML bytes | full SVG bytes | MathML / SVG |
| --- | --- | --- | --- |
| ab-frac | 376 | 9,196 | 4.1% |
| ab-matrix-cases | 855 | 24,625 | 3.5% |
| ab-advanced | 709 | 18,016 | 3.9% |
| ab-cjk-words | 262 | 7,342 | 3.6% |
| ab-cjk-label | 425 | 9,116 | 4.7% |

- Typlet bundle (measured here): raw **240,049 B**, gzip9 84,163 B, brotli9 77,406 B,
  brotli11 **70,427 B** (= the declared `transferBytesEstimate`, verified). Compiler WASM
  shipped = 21,678,478 B / brotli 6,780,068 B; total first transfer = 30,533,009 B
  brotli (OPT-B01). Typlet is ~0.23% of the current first transfer.

## 6. Route frequency table (fixed corpus, classify-first router)

Corpus: 40 simple + 20 complex + 10 CJK + 15 edge cases = **85** entries; every entry and
reason is in `after.json.routing.entries`.

| category | count |
| --- | --- |
| rendered-no-warning | **71** |
| rendered-with-warning | **0** |
| needs-full-compiler(unsupported) | **4** |
| needs-full-compiler(invalid) | **2** |
| needs-full-compiler(uncertain) | **8** |
| failed(runtime) | **0** |

Non-rendered entries (id → category → reason):

| id | category | reason |
| --- | --- | --- |
| edge-scr | uncertain | version skew: Typlet (self-described 0.15.1) accepts `scr(`, production core 0.13.1 rejects it |
| edge-cal | uncertain | version skew: `cal(` |
| edge-frak | uncertain | version skew: `frak(` |
| edge-sect | uncertain | backend `unknown variable: sect` |
| edge-sym-arrow | uncertain | `#sym` cannot be confirmed across 0.13.1 / Typlet target |
| edge-for | unsupported | loops need the full compiler (`Typlet does not support loops`) |
| edge-let | unsupported | `#let` is a document/code capability |
| edge-import | unsupported | imports need module resolution |
| edge-context | unsupported | context expressions need document state |
| edge-unclosed-mat | invalid | unclosed delimiter |
| edge-unclosed-frac | invalid | unclosed delimiter |
| edge-link-warning | uncertain | `#link` cannot be confirmed → routed full before the backend |
| edge-binomial | uncertain | backend `unknown variable: binomial` |
| edge-color | uncertain | backend `unknown variable: color` |

**Rendered-with-warning = 0 is a routing consequence, not a missing capability:** the only
warning-producing backend case found is `#link(...)[y]` (`mathml-fallback: Typlet left out
a link …`), and the classifier independently marks `#link` uncertain, so it never reaches
the fast path. If the router order changed (backend before classify), this would become a
rendered-with-warning row and the safety property would be lost.

## 7. Browser A/B fidelity (headless Chrome 158; **not a SiYuan host baseline**)

Same formula inserted twice in one page: full-path SVG vs fast-path MathML, both display
math, inline in a 640 px text line; narrow container 240 px. Baseline measured from a
zero-size inline-block probe. Mismatch rule (given): width or height relative diff >15%,
or height == 0.

| pair | SVG w×h (px) | MathML w×h (px) | width diff | height diff | mismatch | 240px overflow | baseline above/below (SVG / MathML) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ab-frac | 57×27 | 66.5×32.8 | 14.2% | **17.7%** | **yes** | no / no | 27/0 vs 21.8/11.0 |
| ab-matrix-cases | 155×49 | 241.0×53.7 | **35.7%** | 8.8% | **yes** | no / **yes (+1.0px over 240)** | 49/0 vs 30.9/22.8 |
| ab-advanced | 161×35 | 199.5×44.2 | **19.3%** | **20.8%** | **yes** | no / no | 35/0 vs 26.0/18.2 |
| ab-cjk-words (`"酉空间" + "阈值"`) | 81×11 | 99.5×17 | **18.6%** | **35.3%** | **yes** | no / no | 11/0 vs 14/3 |
| ab-cjk-label (`"速度" v = …`) | 72×27 | 84.7×32.8 | 15.0% | **17.7%** | **yes** | no / no | 27/0 vs 21.8/11.0 |

- **5/5 pairs mismatch** by the stated rule. The SVG is flush at the baseline
  (`above = height, below = 0`); MathML distributes above/below and is consistently wider
  and taller (built from browser fonts vs Typst's Libertinus/NewCM math layout), so this
  is both a **size** and an **inline-baseline policy** difference.
- **CJK absence-of-glyph check:** MathML text content contains the requested characters
  (`酉空间`, `阈值`, `速度` present = true) and the headless host has CJK fonts
  (`document.fonts.check('16px "Noto Serif CJK SC"', '酉阈值') === true`, same for
  Noto Sans CJK). The advance-uniformity heuristic returned "suspected" for CJK words, but
  **full-width CJK glyphs legitimately share one advance**, so that heuristic is
  inconclusive — no missing-glyph claim is made. The real risk stands: SVG carries glyph
  outlines, MathML depends on host-installed CJK fonts.
- Narrow 240 px: matrix/cases MathML overflows (+1 px content width 241 px) while SVG does
  not; other pairs do not overflow.
- **This is headless Chrome 158, not SiYuan Protyle/Electron**: no host CSS, no editor
  transaction, no scroll anchoring. It is a proxy, not a host end-to-end baseline.

## 8. Conclusion / recommendation

**Data supports a conditional GO for entering the default route, but not an
unconditional default today.** Measured benefits are large and repeatable: no
WASM/Worker initialization (0 factory calls, ~127–133 MB vs ~202 MB rss), cold-to-first
result ≈162 ms vs ≈590 ms, warm single p50 0.67–2.15 ms vs full-path 3.77–12.62 ms,
mixed-1000 batch 78 ms vs 817 ms, MathML payload 3.5–4.7% of SVG size, and a 70 KB
script instead of a 30.5 MB first transfer.

**Risks that must be closed before default routing:**

1. **Fidelity gate fails 5/5** under the given >15% rule (size and inline baseline).
   Either fix the fast-path presentation/layout (font stack, math sizing, inline baseline
   emulation) or change the gate criterion with product sign-off; do not ship while the
   measured rule says mismatch.
2. **Narrow-column overflow** for matrices/cases (241 px in a 240 px container).
3. **CJK font dependence**: MathML relies on host CJK fonts while SVG embeds outlines;
   must be verified in real SiYuan/Electron, and a CJK fallback decision made.
4. **Version skew is real**: `scr/cal/frak` succeed in Typlet but are rejected by the
   0.13.1 full compiler. The current classify-first router (uncertain → full compiler)
   must be inviolable, with a regression test pinning it; the warning category is
   currently unreachable (see §6), so a router-order regression would silently hide
   warnings.
5. **Host-side integration is unproven**: the module is not wired; the DOM A/B here is
   headless Chrome, not SiYuan. Cache-key identity, refresh INV-11 (`typlet@0.2.0` +
   `mathml`) and the Protyle path still need real-host validation.

Recommended next action: enable behind a flag (canary), keep classify-first routing and
full-compiler fallback, fix the 5/5 fidelity + 240 px overflow findings, then re-run this
same script for a pass/fail A/B gate before default. The data does **not** support "no
benefit"; it does not yet support "safe default" either.

# Typst 0.13.1-compatible syntax gate (per symbol)

Scope: OPT-B01 benchmark engineer. **Read-only measurement** — no production file was
modified. Purpose: decide, per construct, whether the fast path may accept it or must
defer to the full WASM compiler.

- Generated: 2026-12-06 (Asia/Shanghai)
- Raw data: [`tmp/opt-bench/syntax-gate.json`](../../../../tmp/opt-bench/syntax-gate.json)
- Harness: [`scripts/test/opt-bench-syntax-gate.mjs`](../../../../scripts/test/opt-bench-syntax-gate.mjs)
- Command: `node scripts/test/opt-bench-syntax-gate.mjs` → exit 0
- Engine identity: pinned `@myriaddreamin/typst.ts` **0.6.1-rc3**; shipped compiler WASM
  `public/wasm/typst_ts_web_compiler_bg.wasm` = 21,678,478 B, sha256 `4c99d98b…`;
  renderer WASM 981,128 B. Init is the production `src/typst/worker-runtime.ts`
  `createSdkEngine` sequence: `preloadRemoteFonts(23 fonts)` +
  `disableDefaultFontAssets` + deny-all access model + empty package registry.
- Warm-up: 1 simple compile before the gate cases (acceptance is not a timing test).
- Each case compiled exactly once; **excluded from throughput statistics**.

The lead's label "Typst 0.13.1" is the upstream revision assumed by the OPT plan. The
pin itself is `typst.ts 0.6.1-rc3`; the internal Typst revision string is not exposed by
the wasm. Note that the package copy
`node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm`
is 21,732,903 B, while the **shipped** asset is the rebuilt/patched 21,678,478 B copy.
Both were accepted as true by different observers; the gate below was run against the
shipped asset, i.e. what the production worker actually loads.

## Per-construct results

Math cases use the production block-math template (page auto / 13pt / font stack /
`#show math.text`). Code cases (`#let`, `#for`) are compiled as a raw document with
only page/text setup.

| construct | mode | result | error first line | SVG bytes |
| --- | --- | --- | --- | --- |
| `scr(L)` | math | **error** | unknown variable: scr, hints: if you meant to display multiple letters as is, try adding spaces between each letter: `s c r`, or if you meant to display this as text, try placing it in quotes: `"scr"` | — |
| `cal(L)` | math | ok | — | 2,298 |
| `frak(g)` | math | ok | — | 2,199 |
| `bb(R)` | math | ok | — | 2,588 |
| `sect` | math | ok | — | 1,924 |
| `angle.l` | math | ok | — | 1,850 |
| `dot` | math | ok | — | 1,688 |
| `arrow(v)` | math | ok | — | 2,944 |
| `mat(1, 2; 3, 4)` | math | ok | — | 6,246 |
| `cases(x &"if" x > 0, -x &"otherwise")` | math | ok | — | 12,116 |
| `#let f(x) = x; f(1)` (raw doc: `#let f(x) = x` newline `#f(1)`) | raw | ok | — | 1,591 |
| `#for i in range(3) [#i]` | raw | ok | — | 2,545 |

Summary from the run: **12 cases, 11 accepted, 1 rejected** (`scr`).

## Interpretation / gate rule

1. `scr` is **not defined** in the shipped full compiler (no user-defined `scr`, no
   package). A fast path that accepts `scr(L)` would diverge from the authoritative
   renderer. Per the lead's rule: **`scr(...)` must be rejected/deferred to the full
   compiler; the fast path may not present it as success.**
   This also means a light Typst→Temml translation mapping `scr` to `\mathscr` would
   produce output the full compiler cannot reproduce — treat it as a compatibility risk,
   not a supported construct.
2. `cal`, `frak`, `bb` are available (calligraphic/fraktur/blackboard variants), so those
   can be handed to a fast path only if the fast path reproduces the same glyph variant
   selection; otherwise defer.
3. `sect`, `angle.l`, `dot`, `arrow(v)` compile; symbol availability is not a blocker for
   those (Temml handle/rendering quality is a separate question).
4. `mat` and `cases` compile in the full path, so a light path that claims them must match
   matrix/cases layout semantics or be gated.
5. Code constructs `#let` and `#for` compile as documents: the fast path must never claim
   documents, they belong to the full compiler by construction.

## Reproduce

```bash
node scripts/test/opt-bench-syntax-gate.mjs
# stdout: markdown table + {"total":12,"accepted":11,"rejected":1,...}
# writes: tmp/opt-bench/syntax-gate.json
```

No network is used; the harness reads the pinned local WASM/fonts, compiles in-process,
and writes only `tmp/opt-bench/syntax-gate.json`.

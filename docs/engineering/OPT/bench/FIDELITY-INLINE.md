# FIDELITY-INLINE — production inline SVG vs Typlet HTML/MathML (WP-03a / task-11)

Status: **measured**; production code untouched (no `src/**`, `package.json`, `bun.lock`,
existing tests changed). Raw data: [`tmp/opt-bench/fidelity-inline.json`](../../../../tmp/opt-bench/fidelity-inline.json)
(every row: production baseline metadata, ink boxes, baseline deltas, ink mismatch, bytes,
240 px narrow rows, screenshot sha256).

- Harness: [`scripts/test/opt-bench-fidelity-inline.mjs`](../../../../scripts/test/opt-bench-fidelity-inline.mjs) (new)
- Command / exit code: `node scripts/test/opt-bench-fidelity-inline.mjs` → **exit 0**
- Chrome 158 headless (proxy only, **not** the SiYuan host). 6 inline fixtures:
  pure symbols `alpha + beta + gamma`; scripts `x_i^2 + a_(n+1)`; fraction; sqrt;
  CJK label `"速度" v = frac(dif x, dif t)`; long operator formula (also 240 px narrow).
- Host line font-size: **16 px** (explicitly recorded; the anchor answer scales with it).

## Production inline artifact (like-for-like, no block-SVG scaling)

For every fixture the SVG comes from the real inline path:

1. `prepareMathSource({content, raw:false, display:"inline"})` (13 pt page, inline
   pin/measure machinery) → compile (vector) + render SVG.
2. `compiler.query({..., selector:"<label>"})` → `parseInlineBaselineQuery` → **baselinePt**
   (15.38 pt for all fixtures here).
3. Presented exactly like `src/index.ts apply_inline_svg_size()`:
   `width = dataWidth / 11 em`, `height = dataHeight / 11 em`,
   `vertical-align = -(dataHeight − baselinePt) / 11 em`
   (`unitsPerEm = 11` = `defaultSvgLayoutUnitsPerEm`).
4. `inlineBaselineEm = baselinePt / 11` recorded per fixture (1.39818).

All six inline artifacts: `dataWidth 20–138`, `dataHeight 22–23`, so the production
presentation box is `width/height in em` with **no block-style rescaling**.

## The correct inline em anchor (answer for D1)

Derivation from the two production constants:

- the inline template lays out at **13 pt** text; in Typst SVG units 1 pt = 1 unit, so the
  formula has **13 units per em**;
- the production presentation divides data units by **11** (`unitsPerEm = 11`) to obtain
  the CSS `em` size, so the rendered typographic em = **13/11 × host font-size**.

**Anchor = 1.1818 × host font-size** (`13/11`):

| host font-size | inline fast-path font-size to match production SVG |
| --- | --- |
| 16 px | **18.909 px** |
| 17.333 px (13 pt) | **20.480 px** |
| CSS form | `font-size: 1.1818em` |

The DOM sweep over `1.00…1.40 × host` (10 values) selected a **median best ratio of 1.35**,
but that number is *not* the typographic anchor: see the width deficit below (over-scaling
partly compensates Typlet's narrower operator spacing and would make heights worse). The
typographic anchor from the production constants is **13/11 = 1.1818**; that is the value
D1 should wire for inline (18.909 px at the recorded 16 px host).

## Results at the theoretical anchor (HTML at 18.909 px vs production inline SVG)

`boxDeltaPct` = |ink bbox A − B| / max, per width/height; `baselineDeltaPx` = distance
between the two arms' ink bottoms relative to the same text baseline; `inkMismatchPct` =
fraction of ink with no match within ±1 px after baseline/left alignment (max of both
directions). Ink is measured from one full-page screenshot (780×3916, sha256 in JSON) on
neighbour-free rows.

| fixture | ink width Δ | ink height Δ | baseline Δ px | ink mismatch | verdict |
| --- | --- | --- | --- | --- | --- |
| inl-symbol | 48.75 % | 5.56 % | **0.44 px** | 94.2 % | width fails badly |
| inl-scripts | 36.84 % | 8.70 % | 3.44 px | 87.4 % | width fails |
| inl-frac | 7.41 % | 11.11 % | 3.44 px | 55.1 % | close but >5 % / >0.5 px |
| inl-sqrt | **3.85 %** | **0.00 %** | 0.56 px | 73.4 % | layout passes, baseline 0.56 px |
| inl-cjk | 15.31 % | 22.22 % | 4.44 px | 72.4 % | fails (font fallback) |
| inl-long | 50.25 % | 22.58 % | 3.44 px | 90.1 % | width fails badly |

Element-box deltas (production SVG element box `2 em` tall incl. `#box` inset vs Typlet's
`.f` em box) are ~60 % on height for every fixture; they are **not** a like-for-like
comparison and are excluded from the gate — only ink boxes are compared.

**Gate result at the theoretical anchor: layout `<5 %` = 1/6 (sqrt only);
baseline `<0.5 px` = 1/6 (symbol only, 0.44 px).** Inline does **not** pass the
`<5 % / <0.5 px` gate as a class.

## Why the widths fail: real layout difference, not the anchor

Sweeping the HTML font-size does not rescue the operator/sequence fixtures. Best values
over the whole sweep:

| fixture | best ratio | ink width Δ | ink height Δ | baseline Δ | ink mismatch |
| --- | --- | --- | --- | --- | --- |
| inl-symbol | 1.40 (edge of sweep) | 41.25 % | 5.56 % | 1.72 px | 83.0 % |
| inl-scripts | 1.35 | 28.95 % | 0.00 % | 2.58 px | 79.8 % |
| inl-frac | 1.35 | 6.90 % | 0.00 % | 2.58 px | 68.5 % |
| inl-sqrt | 1.182 | 3.85 % | 0.00 % | 0.56 px | 73.4 % |
| inl-cjk | 1.30 | 7.14 % | 11.11 % | 3.52 px | 70.9 % |
| inl-long | 1.40 (edge) | 42.64 % | 9.68 % | 1.72 px | 85.3 % |

At the sweep maximum (1.4) symbol/long are still **41–43 % narrower** while their heights
already match within ~10 %: scaling cannot fix width without breaking height. The residual
is a **horizontal spacing difference** (Typlet omits/compresses Typst's operator spacing for
binary operator sequences), not a wrong em anchor. Fractions and sqrt are within
3.9–7.4 % width at the anchor; pure-symbol and long operator chains are not.

## CJK inline residual (explicit)

- At the best ratio (1.30): width **7.14 %**, height **11.11 %**, baseline **3.52 px**,
  ink mismatch **70.9 %**; at the theoretical anchor: width 15.31 %, height 22.22 %,
  baseline 4.44 px, ink 72.4 %.
- Typlet HTML emits the approximation warning: `Typlet drew "速度" with the browser's fonts,
  an em per character, as New Computer Modern Math has none for it` (1 warning).
- Text content is present, but CJK remains fallback-font approximation — **CJK inline must
  force the full compiler**, same decision as block CJK.

## MathML control arm (at the theoretical anchor)

| fixture | ink width Δ | ink height Δ | ink mismatch |
| --- | --- | --- | --- |
| inl-symbol | 3.17 % | 43.75 % | 82.2 % |
| inl-scripts | 1.31 % | 29.64 % | 60.3 % |
| inl-frac | 14.13 % | 27.00 % | 58.4 % |
| inl-sqrt | 1.77 % | 22.66 % | 45.0 % |
| inl-cjk | 7.04 % | 26.51 % | 42.5 % |
| inl-long | 2.67 % | 13.17 % | 35.4 % |

MathML widths are often closer than HTML (symbol/long) but heights and ink mismatch are
worse; it is not the inline layout channel either.

## 240 px narrow column

`inl-long` at the theoretical anchor: SVG presentation width **200.72 px**, HTML ink width
**203.53 px**, both inside the 240 px container; **no overflow** for either arm
(`scrollWidth == clientWidth == 240`). So the inline width deficit does not translate into
overflow risk for this fixture — it translates into a *narrower* formula.

## Layout consistency vs pixel consistency (explicit)

- **Layout (bbox)**: sqrt passes (3.85 % / 0 %); frac is 7.4 % / 11.1 % (near);
  symbol/scripts/long fail (29–50 % width). CJK fails (font fallback).
- **Pixel-level**: ink mismatch is **35–95 %** for every arm at every ratio measured.
  Even in the passing sqrt case it is **73.4 %**. Therefore **no inline arm is
  pixel-level consistent**; report these numbers as ink coverage, never as
  "pixel-identical".

## Verdict

1. **Inline `<5 % / <0.5 px` gate: NOT passed.** Layout `<5 %` for 1/6 fixtures (sqrt),
   baseline `<0.5 px` for 1/6 (symbol). Fractions are close (7.4 %/11.1 %); operator
   sequences (symbol, long) fail with a real 29–50 % width deficit that survives the anchor
   sweep; CJK fails due to font fallback. Inline must **not** be enabled in D1 by default
   for the general case.
2. **Correct inline em anchoring value: 13/11 × host font-size = 1.1818 em**
   (18.909 px at a 16 px host, 20.480 px at 13 pt/17.333 px). The sweep's median "best"
   1.35 is a compensation for the spacing deficit, not the typographic anchor.
3. **Residual causes**: (a) Typlet HTML compresses Typst's operator spacing (dominant,
   symbol/long/scripts); (b) inline baseline shift differs by 0.4–4.4 px; (c) CJK font
   fallback (approx, 1 em/char); (d) ink level glyph/pixel differences everywhere.
4. Recommended: if inline must ship, gate by **fixture class**: fractions/sqrt-only may be
   candidates after a stricter re-check; operator-sequence and CJK inline stay on the full
   compiler. Do not claim pixel fidelity for any inline arm.

## Limitations

- Headless Chrome 158, host font 16 px only; not SiYuan/Electron.
- Production inline baseline is the same 15.38 pt for all fixtures (pin measurement); it is
  used as production does, not re-derived.
- Ink bbox from screenshot threshold luminance < 240 with ±10 px crop and 1 px tolerance;
  glyph shape/anti-aliasing differences inflate ink mismatch (explicitly not a pixel gate).
- Element boxes are recorded for transparency but the 2 em production box (with `#box`
  inset) is not like-for-like; the gate uses ink boxes.
- One run; geometry deterministic within the run.

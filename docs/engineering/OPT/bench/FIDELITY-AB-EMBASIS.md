# FIDELITY-AB-EMBASIS — controlled `1em = 32px` retest of the Typlet arms

Question: was the previous **8/8 mismatch** a real layout difference, or a
measurement-basis artifact? Raw data: [`tmp/opt-bench/fidelity-embasis.json`](../../../../tmp/opt-bench/fidelity-embasis.json)
(every row: bbox, above/below baseline, ink mismatch, em cross-check, screenshot hash).

- Harness: [`scripts/test/opt-bench-fidelity-embasis.mjs`](../../../../scripts/test/opt-bench-fidelity-embasis.mjs) (new)
- Command / exit code: `node scripts/test/opt-bench-fidelity-embasis.mjs` → **exit 0**
- Same 8 fixtures as OPT-FID-01; read-only (no `src/**`, `package.json`, `bun.lock`,
  existing tests changed). Headless Chrome 158, **not the SiYuan host**; proxy only.

## Protocol deviation (must be read before the numbers)

The task protocol said SVG scaling factor `k = 32 / 17.3333 ≈ 1.846` (13 pt = 17.333 CSS px).
Executed as written, that produced a fresh **24.4–26.9 %** systematic gap on every block
fixture — the same magnitude as the previous round — which is what made the old 8/8 look
like a layout failure. The reason is a unit mismatch:

- the production SVG has **unitless** `width`/`height` (`width="57.000"`), so the browser
  renders 57 user units as **57 CSS px**, not 76 px;
- inside that SVG the Typst layout uses **13 user units per em** (13 pt text with 1 pt = 1
  user unit).

Typlet's own em box proves it: `frac` HTML box is **4.3469 em** wide, and 4.3469 × 13 =
56.5 ≈ SVG width 57. Across the fixtures the measured `svgNativeWidth / emWidth` is
**12.67–13.11 units/em** (block fixtures, see `measurements.emChecks`). Therefore the
DOM-correct calibration is **k = 32 / 13 = 2.4615**, not 1.846. Both routes are reported;
the physical route (k = 1.846) yields widths 105.2/123.7/… that are ~24 % smaller than the
`em × 32` expectation (last column of the em table), which is exactly the previous
"mismatch".

**Deviation recorded:** protocol k was verified to be inconsistent with the SVG's rendered
em basis and replaced by the empirically calibrated k = 32/13; the physical route k = 32/17.3333
is still reported as a separate column and as the explanation of the old 8/8.

Independent horizontal cross-check (no DOM): Typlet `.f { width: Nem } × 32` vs scaled SVG
width:

| fixture | em width | em×32 expected px | SVG scaled px | ratio |
| --- | --- | --- | --- | --- |
| fid-frac | 4.3469 | 139.10 | 140.30 | 0.991 |
| fid-matrix3 | 4.2630 | 136.42 | 132.92 | 1.026 |
| fid-cases | 6.5510 | 209.63 | 209.22 | 1.002 |
| fid-integral | 5.2135 | 166.83 | 164.92 | 1.012 |
| fid-advanced | 7.9265 | 253.65 | 248.61 | 1.020 |
| fid-inline | 1.9835 | 63.47 | 164.92 | **0.385** (inline SVG template, see below) |
| fid-cjk-words | 3.0000 | 96.00 | 96.00 | 1.000 |
| fid-cjk-sub | 3.7504 | 120.01 | 120.61 | 0.995 |

`html-32` DOM width equals `em×32` to <0.02 px on every fixture, so the HTML arm really is
`1em = 32px`; the cross-check agrees with the SVG scaled width to **within 2.6 %** on all
five block non-CJK fixtures.

## Results: HTML arm vs scaled SVG (1em = 32px), with ink coverage

Ink = both arms rasterized into the page screenshot (780×4082 px, sha256 in JSON), cropped
to each element bbox, ink = luminance < 240; mismatch = fraction of one arm's ink without
the other arm's ink within ±1 px (both directions, max reported).

| fixture (category) | SVG scaled w×h | HTML-32 w×h | Δw | Δh | above/below SVG → HTML | ink mismatch max |
| --- | --- | --- | --- | --- | --- | --- |
| fid-frac (分式) | 140.3×66.5 | 139.1×66.2 | **0.86 %** | **0.42 %** | 66.5/0.0 → 43.9/22.3 | 6.2 % |
| fid-matrix3 (3×3 矩阵) | 132.9×120.6 | 136.4×119.3 | **2.55 %** | **1.13 %** | 120.6/0.0 → 67.6/51.6 | 29.8 % |
| fid-cases (cases) | 209.2×78.8 | 209.6×76.8 | **0.19 %** | **2.50 %** | 78.8/0.0 → 46.4/30.4 | 9.2 % |
| fid-integral (积分/大运算符) | 164.9×81.2 | 166.8×79.8 | **1.14 %** | **1.71 %** | 81.2/0.0 → 45.4/34.4 | 14.2 % |
| fid-advanced (根式/大运算符) | 248.6×83.7 | 253.6×82.4 | **1.98 %** | **1.53 %** | 83.7/0.0 → 46.9/35.5 | 18.3 % |
| fid-inline (inline 基线) | 164.9×54.1 | 63.5×21.8 | 61.52 % | 59.65 % | 54.1/0.0 → 21.8/0.0 | 99.5 % |
| fid-cjk-words (`"酉空间"`) | 96.0×24.6 | 96.0×32.0 | 0.00 % | **23.10 %** | 24.6/0.0 → 28.2/3.8 | 29.7 % |
| fid-cjk-sub (`x_"阈值"`) | 120.6×29.5 | 120.0×32.7 | 0.51 % | **9.70 %** | 29.5/0.0 → 21.3/11.4 | 5.1 % |

**HTML-32 bbox pass (<5 % width and height): 5/8.** All five **non-CJK block fixtures**
pass with max width diff **2.55 %** and max height diff **2.50 %**. The three failures:

- **fid-inline**: the SVG arm uses `prepareMathSource(..., display:"inline")`, whose
  embedded pin/measure machinery makes the SVG artifact ~2.6× wider than the content
  (em cross-check ratio 0.385, `svgNativeUnitsPerEm = 33.8` vs 13 elsewhere). This is a
  **measurement template artifact, not layout evidence**; inline needs its own like-for-like
  artifact before any verdict.
- **fid-cjk-words**: width exact, **height +23.1 %**; Typlet warns it draws CJK with
  browser fonts "an em per character" (no CJK coverage in Typlet NewCM Math) — the height
  difference is the fallback-font em box, consistent with "CJK is approximation-only".
- **fid-cjk-sub**: width 0.5 %, height +9.7 % (same font-fallback cause, smaller because the
  subscript glyph is smaller).

## Results: MathML arm vs scaled SVG

| fixture | Δw | Δh | ink max |
| --- | --- | --- | --- |
| fid-frac | 8.10 % | 1.29 % | 43.8 % |
| fid-matrix3 | **26.49 %** | 10.04 % | 89.9 % |
| fid-cases | **20.20 %** | 0.97 % | 64.4 % |
| fid-integral | 3.53 % | 1.02 % | 26.9 % |
| fid-advanced | 0.51 % | 0.06 % | 11.2 % |
| fid-inline | 0.21 % | **39.05 %** | 67.1 % |
| fid-cjk-words | 0.00 % | 25.43 % | 29.9 % |
| fid-cjk-sub | 0.49 % | 13.14 % | 5.1 % |

MathML bbox passes 2/8; matrix/cases remain structurally wider (**+20–26 %**) and there the
alignment CSS did not help (OPT-FID-01). **HTML is clearly the better layout channel**:
5/8 vs 2/8, and on matrix/cases HTML is 2.55 %/0.19 % vs MathML 26.5 %/20.2 %.

## Control: production basis (HTML 17.3333 px/em vs native 13pt SVG)

All 8/8 still mismatch at the production basis: mean width **28.4 %**, mean height
**30.0 %**, max 48.7 %/46.2 %, ink mean 58.1 %. The cause is arithmetic, not layout:
the native SVG renders 1 em ≈ 13 px while the HTML arm at 17.3333 px/em is 1.333× larger
(the measured ratio is 17.3333/13 = 1.333). **Implication for production:** if the fast path
is wired with the host's default font-size, its glyphs will be ~33 % larger than the
current SVG output; the plugin must either set the fast-path container to the SVG's
rendered em (13 px at the 13pt template) or scale the SVG by 4/3.

## Verdict (answers required)

1. **Was the previous 8/8 real layout failure? No — as a layout claim it does not hold.**
   With the arms on the same `1em = 32px` basis, the five non-CJK block fixtures land within
   **0.19–2.55 % width and 0.42–2.50 % height**, i.e. the earlier 18–40 % gaps were almost
   entirely the unaligned em basis (k = 32/17.333 vs the SVG's real 13 units/em) plus the
   16 px default page. The previous report's conclusion "Typlet 排版不达标" is overturned
   for block non-CJK formulas.
2. **Can the Typlet layout channel enter the <5 % gate now? Partially.**
   - Non-CJK block formulas: **yes, 5/5 under 5 % bbox** (max 2.6 %). This is the category
     that can be released first (fractions, matrices, cases, integrals, roots/operators).
   - Whole-fixture gate: **no** (5/8) — inline is a measurement artifact and CJK heights are
     +23.1 %/+9.7 % from font fallback. CJK remains full-compiler-only, as already decided.
   - Ink is **not uniformly small** (matrix 29.8 %, advanced 18.3 %): bbox agreement is
     strong but pixel-level ink equality is not proven for matrices; do not claim pixel
     fidelity until an ink-specific acceptance criterion is agreed.
3. **MathML vs HTML:** HTML wins decisively on the categories that matter (matrix/cases);
   MathML should not be the fast-path layout channel.

## Limitations

- Headless Chrome 158 only; not SiYuan/Electron.
- SVG scaling calibrated empirically from Typlet's own em box (12.67–13.11 units/em across
  fixtures); the residual 0.4–2.6 % may come from this calibration, not layout.
- Ink comparison uses bbox top-left alignment, 1 px tolerance, luminance < 240; antialiasing
  and glyph-shape differences (Typlet NewCM Math vs Typst NewCM/Libertinus) inflate it.
- The inline fixture's SVG artifact is not like-for-like (inline template wrapper); it should
  be re-measured with an inline-specific artifact before being used for gating.
- One run; geometry deterministic within the run.

# FIDELITY-AB — three/four-arm fidelity A/B (SVG vs Typlet MathML vs MathML+alignment CSS vs Typlet HTML)

Status: **measured**; production code untouched (no `src/**`, `package.json`, `bun.lock`,
existing tests changed). Raw data: [`tmp/opt-bench/fidelity.json`](../../../../tmp/opt-bench/fidelity.json)
(every raw value: bbox, baseline, narrow overflow, text, fonts, bytes, per-page
isolation probes, server request log).

- Harness: [`scripts/test/opt-bench-fidelity.mjs`](../../../../scripts/test/opt-bench-fidelity.mjs) (new)
- Command / exit code: `node scripts/test/opt-bench-fidelity.mjs` → **exit 0**
  (`--json` also exit 0). Chrome 158 headless was available; no fallback was needed.
- Real modules: `node_modules/typlet` (added by the lead): MathML arm =
  `dist/mathml.js`; HTML arm = `dist/index.js`; CSS = `fonts/typlet.css`; fonts =
  19 woff2 chunks / 545,348 B served locally.
- SVG baseline: pinned compiler+renderer WASM (production init sequence), production
  block template; inline fixture uses `prepareMathSource(..., display:"inline")`.
- **Headless Chrome 158 is a proxy, NOT the SiYuan/Electron host** (no Protyle, no host
  CSS, no editor transaction). Fonts/layout in the real host may differ.

## Arms

1. **SVG** — full Worker path (baseline).
2. **MathML** — Typlet semantic MathML, inserted directly.
3. **MathML + alignment CSS** (arm ④, lead request) — Typlet MathML inside an **open
   shadow root** with only the post-`@font-face` "Alignment" segment of `typlet.css`
   (ported from Typst's HTML export), all `@font-face` removed.
4. **HTML** — Typlet layout-engine HTML (`output:"html"`), full `typlet.css` inside the
   same open shadow root; font URLs rewritten to the local static server.
   - Diagnostic variant **HTML + document-level `@font-face`** (fonts hoisted to
     document head, layout CSS still in shadow) is measured too, to answer whether the
     shadow-only `@font-face` case is font-limited.

## Continuous difference table (vs SVG; width/height in px, diff in %)

| fixture (category) | SVG w×h | MathML w×h (Δw/Δh) | MathML+CSS w×h (Δw/Δh) | HTML w×h (Δw/Δh) | HTML+doc-fonts w×h (Δw/Δh) |
| --- | --- | --- | --- | --- | --- |
| fid-frac (分式) | 57.0×27.0 | 66.5×32.8 (14.2 / **17.7**) | 68.8×32.8 (17.2 / **17.7**) | 69.5×33.1 (18.0 / **18.4**) | same as HTML |
| fid-matrix3 (3×3 矩阵) | 54.0×49.0 | 90.4×53.7 (**40.3** / 8.8) | 90.4×53.7 (**40.3** / 8.8) | 68.2×59.6 (20.8 / **17.8**) | same |
| fid-cases (cases) | 85.0×32.0 | 131.0×38.0 (**35.1** / 15.8) | 105.5×38.0 (19.4 / 15.8) | 104.8×38.4 (18.9 / **16.6**) | same |
| fid-integral (积分 `integral_0^infinity`) | 67.0×33.0 | 79.5×40.2 (15.8 / **17.9**) | 79.5×40.2 (15.8 / 17.9) | 83.4×39.9 (19.7 / 17.3) | same |
| fid-advanced (根式/大运算符 `sum`, `sqrt`) | 101.0×34.0 | 124.9×41.9 (19.1 / 18.8) | 124.9×41.9 (19.1 / 18.8) | 126.8×41.2 (20.4 / 17.5) | same |
| fid-inline (inline 基线) | 67.0×22.0 | 82.7×17.0 (18.9 / **22.7**) | 82.7×17.0 (18.9 / 22.7) | 31.7×10.9 (**52.6 / 50.4**) | same |
| fid-cjk-words (`"酉空间"`) | 39.0×10.0 | 48.0×17.0 (18.8 / **41.2**) | 48.0×17.0 (18.8 / 41.2) | 48.0×16.0 (18.8 / **37.5**) | same |
| fid-cjk-sub (`x_"阈值"`) | 49.0×12.0 | 60.0×16.9 (18.3 / **29.2**) | 60.0×16.9 (18.3 / 29.2) | 60.0×16.3 (18.3 / **26.6**) | same |

Baseline (above/below a zero-size inline probe, px) — SVG is flush-bottom
(`above = height, below = 0`), Typlet distributes descender space:

| fixture | SVG above/below | MathML above/below | MathML+CSS | HTML | HTML+doc-fonts |
| --- | --- | --- | --- | --- | --- |
| fid-frac | 27.0 / 0.0 | 21.8 / 11.0 | 21.8 / 11.0 | 21.9 / 11.1 | same |
| fid-matrix3 | 49.0 / 0.0 | 30.9 / 22.8 | 30.9 / 22.8 | 33.8 / 25.8 | same |
| fid-cases | 32.0 / 0.0 | 23.0 / 15.0 | 23.0 / 15.0 | 23.2 / 15.2 | same |
| fid-integral | 33.0 / 0.0 | 23.0 / 17.2 | 23.0 / 17.2 | 22.7 / 17.2 | same |
| fid-advanced | 34.0 / 0.0 | 23.7 / 18.2 | 23.7 / 18.2 | 23.5 / 17.8 | same |
| fid-inline | 22.0 / 0.0 | 15.0 / 2.0 | 15.0 / 2.0 | 10.9 / 0.0 | same |
| fid-cjk-words | 10.0 / 0.0 | 14.0 / 3.0 | 14.0 / 3.0 | 14.1 / 1.9 | same |
| fid-cjk-sub | 12.0 / 0.0 | 11.0 / 5.9 | 11.0 / 5.9 | 10.7 / 5.7 | same |

**Mismatch rule (frozen): width or height relative difference > 15 %, or height = 0.**
Result: **MathML 8/8, MathML+CSS 8/8, HTML 8/8, HTML+doc-fonts 8/8.** No arm passes; the
value of the table is the size of the residual, not a PASS.

240 px narrow container: no arm overflows on these fixtures (all overflow flags false;
the earlier matrix/cases overflow seen with MathML at 40 px host font was an artifact of
the hostile-style page and is not reproduced on the neutral page).

## Answers to the required questions

### Q1 — How many HTML mismatches vs SVG, compared with MathML's 5/5?

On this fixture set (8 fixtures, wider than the previous 5): **MathML 8/8** and **HTML
8/8**; adding Typlet's alignment CSS does not change the count (**8/8**), and hoisting
fonts to the document does not change it either (**8/8**). Counts are equal, but the
distribution differs: the alignment CSS removes the worst MathML outlier (`cases`
35.1 % → 19.4 % width), while the HTML channel is more uniform (width 18–21 % on block
fixtures) but has its own outliers (matrix height +17.8 %, inline box 52.6 %). **No arm is
within the frozen ±15 % threshold on all fixtures.**

### Q2 — Where does the remaining difference concentrate?

- **A systematic ~18–20 % width/height inflation** appears on almost every block fixture
  in all Typlet arms, while the SVG baseline is flush-bottom. This is a **scale/metrology
  mismatch first** (HTML line font-size context and em-based boxes vs Typst's 13 pt
  baseline), not a per-fixture layout bug. Until that systemic offset is fixed, category
  gating cannot be evaluated fairly.
- **Matrix is the worst per-category outlier**: MathML width +40.3 % (alignment CSS
  does not touch it), HTML width +20.8 % / height +17.8 %. `mat(`/`cases(` are the
  strongest candidates for forced full-compiler routing.
- **cases** improves with the alignment CSS (width 35.1 % → 19.4 %) and HTML is comparable
  (~18.9 % width, 16.6 % height).
- **Fractions, integrals, roots/operators** are all at **15.8–20.4 % width / 17.3–18.8 %
  height** in every Typlet arm — i.e. above threshold but in the same systemic band.
- **Inline** is worst for HTML (52.6 % width / 50.4 % height; box 31.7×10.9 vs 67×22) —
  the HTML channel's inline layout does not match the inline SVG template at all.
- **CJK** fails mostly by height (MathML 41.2 % / 29.2 %, HTML 37.5 % / 26.6 %) and is
  also subject to an approximation warning (see Q3).

### Q3 — Is CJK still approximation-only in the HTML channel?

**Yes.** Typlet's own render warnings for `"酉空间"` and `x_"阈值"` in the **HTML arm**:

> `Typlet drew "酉空间" with the browser's fonts, an em per character, as New Computer Modern Math has none for it`
> `Typlet drew "阈值" with the browser's fonts, an em per character, as New Computer Modern Math has none for it`

Facts:
- HTML text content is correct (`textPresent: true`; `酉空间`, `𝑥阈值+1`).
- The computed font family is `"Typlet NewCM Math"`, but the injected Typlet fonts are
  New Computer Modern Math and have **no CJK coverage** (19 woff2 chunks, no CJK range),
  so CJK falls back to **browser/host fonts at one em per character** (Typlet's warning
  says exactly that). `document.fonts.check('16px "Typlet NewCM Math"', '酉阈值')`
  returning true does not imply glyphs exist — it only reflects a face being usable.
- The SVG baseline embeds CJK glyph outlines, so it does not depend on host fonts.
- Consequence: CJK in the fast path is **approximate even in the HTML channel**; it
  cannot be made faithful without shipping a CJK font (huge) — this independently
  confirms the lead's decision that **CJK formulas must force the full compiler**.

## Shadow-root mount: isolation and font URL behavior

- **CSS isolation works**: hostile host page rules `#hostile .typlet{font-size:40px;
  color:rgb(1,2,3)}` applied to the light-DOM control (`outsideColor rgb(1,2,3)`,
  `outsideFontSize 40px`) but the shadow-mounted Typlet artifact computed
  `font-size 16px` and `color rgb(11,22,33)` → **host selectors did not pierce the shadow
  root** (`hostSelectorPiercedShadow: false`). Shadow CSS did not alter the host element
  outside it (outside keeps the host rule's color).
- **Font URLs inside shadow CSS**: absolute URLs (`url("/fonts/typlet-*.woff2")`) fetched
  **200**; relative URLs (`url(typlet-*.woff2)`) resolve against the **document base URL**,
  not the shadow root — with the page at `/page/fidelity-relative.html` they resolved to
  `/page/typlet-newcm-math-main.woff2` and returned **200** once the path was served.
  Practical rule: shadow CSS must use absolute URLs or a document base that contains the
  font files; relative paths "work" only by accident of the page location.
- **Font loading in shadow roots**: the main chunk was fetched when `@font-face` was
  hoisted to the document head (diagnostic arm); with `@font-face` only inside the shadow
  root no additional font requests were attributable to it. Treat document-level
  `@font-face` registration as the reliable option; keep layout CSS in the shadow root.
- Server log (all pages): `/fonts/typlet-newcm-math-main.woff2` 200,
  `/page/typlet-newcm-math-main.woff2` 200, no font 404s in the final run.

## Per-category routing recommendation (from this data)

Because **every** arm is above the frozen threshold on **every** category, the data does
**not** support per-category release yet. The correct next step is to fix the systemic
~18–20 % scale/baseline offset (font-size context + inline baseline policy) and re-run
this same harness:

- If after the fix frac/integral/root/operators fall inside ±15 % while matrix/cases/inline
  stay above, then release those categories and **force `mat(`/`cases(` and inline mode to
  the full compiler** (matching the lead's proposed gating).
- CJK is already decided: **always full compiler** (approximation warning + no CJK font).
- HTML arm must not enter production on this data: 8/8 mismatch, inline 52.6 %, and the
  HTML markup carries inline `style` attributes (which the project's MathML sanitizer
  rejects), plus a larger main-entry bundle (446,841 B raw / 125,919 B brotli per lead).
  Arm ④ (MathML + alignment CSS) is the safer lever: static CSS we control, no inline
  styles, no third-party HTML; but it is 8/8 today mostly due to the systemic offset.

## Limitations

- Headless Chrome 158, not SiYuan/Electron; no host CSS, no Protyle, no editor transaction.
- SVG baseline uses the Typst block template (or inline template for `fid-inline`); the
  comparison is bbox/latency-class, not pixel-diff; font substitution is part of the
  measured difference.
- HTML arm box measured on the layout engine's `.typlet-html .f` box; wrapper line-box
  heights are not used.
- One run, 8 fixtures; WSL2 scheduling noise affects timings, not geometry (geometry is
  deterministic within a run).

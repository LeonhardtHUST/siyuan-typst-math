# SiYuan Typst Math

[简体中文](./README.md)

Experimental Typst math rendering for SiYuan Note.

- Package ID: `siyuan-typst-math`
- Marketplace display name: **Typst Math**

## Quick start

### Marketplace install (when listed)

Search for Typst Math in the marketplace. If it is not listed or the marketplace has not synced the latest version, install it manually from GitHub Releases as described below.

### Manual install (latest release)

**Requirements:** SiYuan **3.8.10 or newer**. Tested paths include Windows Store desktop, Linux desktop and desktop Web on Linux/Docker; see below for feature coverage. **macOS, Android and iOS (including iPadOS) support is experimental; no real-device testing was performed.** The mobile browser frontend is also experimental. The HarmonyOS backend and detached desktop document windows are not declared.

1. **Download** `package.zip` from the [latest release](https://github.com/LeonhardtHUST/siyuan-typst-math/releases/latest).
2. (Optional) Verify it with the matching `SHA256SUMS`: run `sha256sum -c SHA256SUMS`; it should print `package.zip: OK`.
3. **Extract** it into `{workspace}/data/plugins/siyuan-typst-math/` so that `plugin.json` and `index.js` sit directly in that folder — do not add another directory level.
4. **Restart SiYuan**, then open **Settings → Marketplace → Downloaded** and enable **Typst Math**. A new workspace first asks you to trust third-party packages: accept it, because while `bazaar.trust` is false the kernel loads no plugins and that list stays empty.
5. **Render something**: write inline `$\t{a^2 + b^2 = c^2}$`, or a math block containing `\t{...}`. An explicit `\t{}` renders with Typst regardless of the document's default engine. Switch the top-bar button to `typst-first` to use Typst by default. Explicit formula, block and document settings still take precedence.

Before updating, export a backup from the plugin's **Presets** settings. Quit SiYuan, replace the plugin's installation folder, then restart and make sure the plugin is enabled. Private settings live outside the installation folder. Before rolling back, back up your current settings; avoid editing presets until you've verified the update, then install the older package the same way if needed. To uninstall, disable the plugin and delete `data/plugins/siyuan-typst-math/`.

Disable the original `clouder0/siyuan-typst-plugin` before enabling this one: both packages can coexist, but they must not render the same document. Browser access needs a secure context (`https://` or `http://localhost`); on `http://<lan-ip>` the plugin falls back to KaTeX and explains why.

## Desktop formula editor

Select `a+b` and type a full-width `（` to get `(a+b)`. Type it again to keep full-width parentheses. Quoted text stays as typed. Try `inf` for contextual completion, hover over a wavy underline for details, or right-click Format to choose spacing and line breaks.

Hold `Ctrl` and hover over a keyword to open **Documentation preview** (`⌘` also works on Mac), with usage notes and formula examples rendered in the matching Typst or KaTeX syntax. The **Documentation** link has no underline, and available actions use a pointer cursor. By default, hold `Ctrl` and click the keyword to view its documentation; the card's hint follows the trigger selected in plugin settings. Existing plain-hover preferences are preserved.

Open **Editor appearance** to preview font size, line height, padding and indent guide spacing. Search across categories at the top. In narrow windows, use the dropdown below the search box to switch categories.

Under **Typst notation**, choose how to write symbols such as `oo` and `infinity`. Scanning open notebooks can fill unset preferences. To change existing notes, close affected documents, pause sync and preview the selected changes. The plugin keeps one local backup per workspace (up to 16 MiB). Restore only reverts verified writes that still match. Concurrent edits can still conflict. See the [backup and restore instructions in Chinese](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.19/docs/USAGE.md#2d-统一公式写法).

## Formula history and image export in 0.1.13

When restoring an inline formula from a draft or the plugin settings, compare the current source with the saved version before confirming. If you added, removed or moved formulas in the same paragraph, the plugin may no longer be able to identify the original formula. In that case, or for older entries without location data, choose **Copy source**, check the target and paste manually. In SiYuan's native editor, selecting a restorable entry replaces the input immediately. Press `Ctrl/Cmd + Z` to undo it. See the [formula history guide in Chinese](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.19/docs/USAGE.md#3d-公式历史记录检查点).

With experimental lightweight math rendering enabled, simple formulas can use MathML for previews. SVG, PNG and WebP exports use the full Typst compiler, so the layout may differ from the preview. You cannot export an empty formula's placeholder or an old preview left on screen after a compilation error.

## 0.1.1

- **Two render modes**: use the top-bar button or `window.__typstNextRenderMode.set("typst-first")`. `katex-first` is the default; `custom-typstmath=1` opts a document into Typst, and `custom-katexmath=1` opts it back into KaTeX. Explicit `\t{}` / `\traw{}` content keeps its existing meaning. The legacy `<!-- typst-math -->` marker remains readable.
- **Block layout**: preserve visible SVG ink when it extends beyond the original viewport; remove excess block minimum-height only after a measured mathematical result. Raw Typst cropping and inline baseline behaviour remain separate.
- **CJK text**: self-host the bundled math/text fonts and full Noto Serif CJK SC. No runtime CDN is needed for those bundled assets.
- **Rendering reliability**: serialize compiler/query/render operations, release temporary sources in `finally`, bound the successful-render cache by entries and UTF-8 bytes, reject stale results, and present diagnostics as bounded text rather than HTML.
- **Static SVG preview**: request body/definitions without SDK JavaScript or CSS, reject event attributes before XML parsing, rebuild a narrow SVG allowlist with isolated IDs, and import validated nodes instead of assigning SVG HTML. Invalid geometry cannot replace the last good preview. This is not general SVG support: custom stylesheets, selection/interactive layers, links and embedded/external images are outside this preview profile.

## Migration and release status

Next uses a different plugin directory and settings namespace from the original plugin. Existing `\t{}` / `\traw{}` formulas and document attributes do not require rewriting; old plugin settings are not automatically copied, renamed or deleted.

See the [platform compatibility notes](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.19/docs/engineering/PLATFORM-PLAN-MACOS-MOBILE.md) for the selectors, source evidence, and verification levels. On mobile, use SiYuan’s math toolbar to insert formulas and tap a formula to edit and save it in SiYuan. Desktop-only keyboard, clipboard, and formula-editor enhancements are not enabled on mobile. The plugin keeps the KaTeX path when secure-context, WebCrypto or module Worker/WASM requirements are not met. Do not use untrusted Typst input in a sensitive workspace.

**SiYuan's native PDF / HTML (SiYuan):** Use the regular document menu, *Export → PDF* or *Export → HTML (SiYuan)*. The plugin embeds matched, successfully compiled Typst formulas as SVG images without changing SiYuan or replacing its preview, export options, or save flow. Save your document first; unmatched formulas, compile failures, and items above the export budget are left to SiYuan. The switch is on by default under the plugin's export settings; reload the plugin or restart SiYuan after toggling. Native PDF and HTML were saved and inspected on both the Windows Store and Linux desktop builds of SiYuan 3.8.12. On desktop Chrome the host-generated HTML ZIP was read back; automatic browser saving was not verified. See [E5-09](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.19/docs/engineering/evidence/E5-09/REPORT.md) for saved-artifact and platform coverage. Android and iOS apps also prepare Typst images before handing the document to native Print; no device printout or PDF was tested. Mobile browsers have no native SiYuan Print entry. macOS shares the Electron export path and was not tested on a device. HTML (Markdown) is not verified; Word and Markdown ZIP are unchanged, and Markdown ZIP retains the source. Live-document printing is separate: [E5-08](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.19/docs/engineering/evidence/E5-08/REPORT.md) records the successful Windows print and the pre-takeover comparison.

**Preset backup and restore:** settings → presets has *Export preset backup* and *Restore from backup…*. The backup file is this plugin's `presets.json` itself, so a restore replaces every preset layer, including document- and formula-scoped ones. A restore reports success only after SiYuan acknowledges the save **and** the normalized readback matches the backup; otherwise the current rendering is left untouched. The symbol library is derived from those presets and has no separate backup. Read/write and scoping were checked against a real kernel; this was not an end-to-end settings UI test.

**Offline document export:** save the note and open its title menu → **Plugins**. Look for **Portable HTML** or **Compact ZIP** with the **(Typst)** suffix. On desktop Web, both are in the **Document export (Typst)** submenu. Portable HTML is self-contained. Extract Compact ZIP before opening `index.html`, keeping the resource directories in place. Neither command writes to the note.

**Desktop Web PDF (since 0.1.10):** in the same **Document export (Typst)** submenu, choose **Export PDF (browser print)** and use the browser’s **Save as PDF**, or choose **Download PDF (fixed layout)** and click **Download**. Both process one saved note locally without sending it to a PDF service. Direct download does not reproduce the editor theme; try browser printing when layout matters more. SiYuan’s native Export menu is unchanged. The provider suffix distinguishes these commands from those of other plugins.

## Usage

> See the [usage guide](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.19/docs/USAGE.md) (in Chinese) for render modes, editor shortcuts, conversion, presets, and troubleshooting.

Just write using normal Math Block, but wrap it with `\t{typst content}`, for example:

```
Some inline $\t{"typst content" a + b / c}$, and some display block:

$$ \t{
mat(a,b,c;d,e,f;) + mat(1,2,3;4,5,6) \
integral _1 ^n 1 / x "d" x  = ln n
} $$
```

You'll get:

![Original-project showcase](./asset/typst_showcase.png)

Original-project illustration by Clouder0; attribution retained.

Use `\traw{raw typst content}` for raw Typst text/geometry rather than a math environment. Raw cropping is retained, but the static SVG preview limits still apply; this does not promise every Typst resource, graphic or interactive feature.

For example:

```
\traw{
#let my_math = $ cases(
(a + (sqrt(c/(1 + b) + x))/(c + d + 1 + f) = 2)/(d) \
(a + (sqrt(c/(1 + b) + x))/(c + d + 1 + f) = 2)/(d)) $

#show math.frac: f => math.display(f)

#my_math
}
```

Functions, variables or whatever you like!

This should be limited to Block Level Math. Though it's possible to use in Inline Math, alignment issues may occur.


## Caveats

[Offline package tests](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.19/docs/engineering/evidence/E3-07/locked-universe-examples-r222.json) verified six Typst Universe archives and passed seven cases, including CeTZ 0.3.4, Fletcher 0.5.8 and Lilaq 0.3.0. Other packages or versions may be incompatible with the bundled compiler.

Typst uses inline style for inline math. Complex expressions can look too small.

You can use `display()` function to wrap your typst content to display block.

Example:

```
Some sum $\t{sum _(i=0) ^n 1  / i}$ and display sum $\t{display(sum _(i=0) ^n 1  / i)}$, and matrix $\t{display(mat(1,2,3;4,5,6))}$
```

Versus KaTeX:

```
Some sum $\sum _{i=0} ^n \frac{1}{i}$ and display sum $\displaystyle \sum _{i=0}^n \frac{1}{i}$, and matrix $\begin{pmatrix} 1 & 2 & 3 \\ 4 & 5 & 6 \end{pmatrix}$and display matrix $\displaystyle \begin{pmatrix} 1 & 2 & 3 \\ 4 & 5 & 6 \end{pmatrix}$
```

![Original-project display-style showcase](./asset/display-style.png)

Original-project illustration; see [CREDITS](./CREDITS.md).

# SiYuan Typst Math

[简体中文](./README.md)

Experimental Typst math rendering for SiYuan Note, maintained by [LeonhardtHUST](https://github.com/LeonhardtHUST).

- Package ID: `siyuan-typst-math`; marketplace display name: **Typst Math**.
- Repository: [LeonhardtHUST/siyuan-typst-math](https://github.com/LeonhardtHUST/siyuan-typst-math).
- Derived from [Clouder0/siyuan-typst-plugin](https://github.com/Clouder0/siyuan-typst-plugin). The original authors and notices are retained in [CREDITS](./CREDITS.md); the project remains [GPL-3.0-only](./LICENSE).

**This is an experimental continuation, not an official Typst or SiYuan plugin. The repository is being prepared for a new marketplace listing; a local candidate is not proof of publication or full platform support. Keep backups and test in a disposable workspace.**

## Quick start

The plugin is **not listed in the SiYuan marketplace yet**, so searching the Bazaar will not find it. Install the release build manually:

**Requirements:** SiYuan **3.8.10 or newer**, with the **Linux desktop** or **Docker** backend and a **desktop / desktop-browser** frontend. Windows, macOS, mobile and other backends are not declared, and SiYuan refuses to load the plugin there.

1. **Download** `package.zip` from the [latest release](https://github.com/LeonhardtHUST/siyuan-typst-math/releases/latest). The same release carries `SHA256SUMS`; in the download folder `sha256sum -c SHA256SUMS` should print `package.zip: OK`.
2. **Extract** it into `{workspace}/data/plugins/siyuan-typst-math/` so that `plugin.json` and `index.js` sit directly in that folder — do not add another directory level.
3. **Restart SiYuan**, then open **Settings → Marketplace → Downloaded** and enable **Typst Math**. A new workspace first asks you to trust third-party packages: accept it, because while `bazaar.trust` is false the host loads no plugins and that list stays empty.
4. **Render something**: write inline `$\t{a^2 + b^2 = c^2}$`, or a math block containing `\t{...}`, in any note. An explicit `\t{}` renders with Typst regardless of the document's default engine; to send every formula to Typst, switch the top-bar button to `typst-first`.

To update, quit SiYuan, replace the folder with the newer `package.zip`, and enable the plugin again — its settings live in the plugin's private storage and survive the replacement. To uninstall, disable the plugin and delete `data/plugins/siyuan-typst-math/`.

Disable the original `clouder0/siyuan-typst-plugin` before enabling this one: both packages can be installed side by side, but they must not render the same document. Browser access needs a secure context (`https://` or `http://localhost`); on `http://<lan-ip>` the plugin falls back to KaTeX and says so.

## 0.1.1

- **Two render modes**: use the top-bar button or `window.__typstNextRenderMode.set("typst-first")`. `katex-first` is the default; `custom-typstmath=1` opts a document into Typst, and `custom-katexmath=1` opts it back into KaTeX. Explicit `\t{}` / `\traw{}` content keeps its existing meaning. The legacy `<!-- typst-math -->` marker remains readable.
- **Block layout**: preserve visible SVG ink when it extends beyond the original viewport; remove excess block minimum-height only after a measured mathematical result. Raw Typst cropping and inline baseline behaviour remain separate.
- **CJK text**: self-host the bundled math/text fonts and full Noto Serif CJK SC. No runtime CDN is needed for those bundled assets.
- **Rendering reliability**: serialize compiler/query/render operations, release temporary sources in `finally`, bound the successful-render cache by entries and UTF-8 bytes, reject stale results, and present diagnostics as bounded text rather than HTML.
- **Static SVG preview**: request body/definitions without SDK JavaScript or CSS, reject event attributes before XML parsing, rebuild a narrow SVG allowlist with isolated IDs, and import validated nodes instead of assigning SVG HTML. Invalid geometry cannot replace the last good preview. This is not general SVG support: custom stylesheets, selection/interactive layers, links and embedded/external images are outside this preview profile.
- **Optional patched-host integration**: [siyuan-patch](https://github.com/LeonhardtHUST/siyuan-patch) can provide the renderer registry. Stock SiYuan uses DOM takeover. No claim of zero KaTeX loading is made for untested hosts, fallback paths, mixed documents or third-party plugins.

## Migration and release status

Next uses a different plugin directory and settings namespace from the original plugin. Existing `\t{}` / `\traw{}` formulas and document attributes do not require rewriting; old plugin settings are not automatically copied, renamed or deleted.

A local build is still a candidate: build and check it, then install it with the manual steps in [Quick start](#quick-start) in a disposable workspace. Do not describe this repository as listed on the marketplace until the new listing has been accepted. Developer submission steps and the remaining release gates are in [MARKETPLACE](./MARKETPLACE.md).

The manifest declares the measured floor only: `minAppVersion` 3.8.10, `backends` Linux and Docker and `frontends` desktop and browser-desktop. That is not a blanket compatibility promise. The two tested host paths are stock SiYuan 3.8.12 on Linux Electron (DOM takeover) and the frozen SiYuan 3.8.10 patched desktop Web build (renderer registry). On the tested packed Worker path, valid formulas compile with `wasm-unsafe-eval` allowed and JavaScript `unsafe-eval` denied. This does not cover CSP policies that also block WebAssembly, every proxy or browser, or mobile platforms. The [legacy SDK report](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/main/docs/compatibility/legacy-sdk-csp.md) describes older behaviour, not this result. Do not use untrusted Typst input in a sensitive workspace.

**Preset backup and restore:** settings → presets has *Export preset backup* and *Restore from backup…*. The backup file is this plugin's `presets.json` itself, so a restore replaces every preset layer, including document- and formula-scoped ones. A restore reports success only after the host acknowledges the save **and** a fresh read matches the restored bytes exactly; otherwise the current rendering is left untouched. The symbol library is derived from those presets, so it is covered by the same backup — there is no separate library store. Not yet verified on a real host.

**Browser access needs a secure context.** Typst's worker assets are verified with WebCrypto, which browsers only expose on `https://` or on `http://localhost`. Opening a Docker/LAN deployment as `http://<lan-ip>:6806` is an insecure context: the plugin then falls back to KaTeX and says so. Use `https://`, an SSH tunnel to `localhost`, or the desktop client.

**Formula PNG numbering (opt-in):** the formula PNG options dialog can bake the equation number into the exported image. It is off by default, only selectable when the formula has a unique number in the current view, and it re-reads the outline before every copy/download/insert — if the numbering changed since the dialog opened, the export is cancelled instead of drawing a stale number. The on-screen preview and the cached SVG are never modified. Not yet verified on a real host.

**Offline document export:** open the document title menu → Plugins → Typst document math export. Portable HTML is self-contained. Extract Compact ZIP before opening `index.html`; keep its relative resource directories in place. These commands render a saved document snapshot and report unsupported items or failed formulas without writing to the note. They are separate from SiYuan’s native export, PDF/print and mobile workflows.

## Usage

> Full usage guide (render modes, editor shortcuts, conversion, presets, troubleshooting): [docs/USAGE.md](docs/USAGE.md) — currently written in Chinese.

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

Original-project illustration by Clouder0; retained for attribution, not a Next acceptance screenshot.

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


## Current Limitations

- The verified offline document export is the plugin’s own command. Native PDF/print, mobile, arbitrary interactive content and custom browser extensions are not covered by it.
- Typst package imports and external resources are limited to what the plugin provides and authorizes; arbitrary remote packages are not supported.

## Caveats

Typst use Inline Style for inline math, sometimes it may look to small for complex expressions.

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

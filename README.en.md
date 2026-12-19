# SiYuan Typst Math

[简体中文](./README.md)

Write Typst in SiYuan’s native math editor. Use it for one expression, an entire document or all new formulas while keeping KaTeX available for existing notes.

[User guide](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.3.3/docs/USAGE.md) · [Copilot setup](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.3.3/docs/COPILOT.md) · [Release notes](./RELEASE_NOTES.md) · [Credits](./CREDITS.md)

## Quick start

Use **SiYuan 3.8.10 or later**. Disable other math renderers, including `clouder0/siyuan-typst-plugin`, to avoid conflicts.

1. Find **Typst Math** in the marketplace and enable it. If it is missing, install it manually as described below.
2. Type `$\t{a^2 + b^2 = c^2}$` in a note. Inside the math editor, omit the outer dollar signs.
3. To use Typst throughout a note, open the document title menu and select Typst under math rendering. You can now enter `a^2 + b^2 = c^2` directly in the math editor.

### Manual installation

Download `package.zip` from the [latest GitHub release](https://github.com/LeonhardtHUST/siyuan-typst-math/releases/latest). To verify it, download `SHA256SUMS` alongside it and run `sha256sum -c SHA256SUMS`. Look for `package.zip: OK`.

Extract the archive into `{workspace}/data/plugins/siyuan-typst-math/`. Both `plugin.json` and `index.js` should sit directly in that directory. Restart SiYuan and enable Typst Math under Settings → Marketplace → Downloaded. New workspaces require you to trust third-party plugins first.

## Mix Typst and KaTeX

The initial default is KaTeX. Choose Typst first in plugin settings to change it. Document settings override the global preference, and math block settings override the document. Explicit `\t{…}` and `\traw{…}` wrappers always select Typst.

```markdown
Inline math $\t{"typst content" a + b / c}$

$$
\t{
mat(a,b,c;d,e,f;) + mat(1,2,3;4,5,6) \
integral _1 ^n 1 / x "d" x = ln n
}
$$
```

![Inline math, matrices and an integral by Clouder0](./asset/typst_showcase.png)

Try `\t{display(sum _(i=1)^n 1/i)}` for larger inline sums. For Typst content outside math mode, use a math block with a raw wrapper such as `\traw{#let x = 2; $x^2$}`.

![Inline and display styles by Clouder0](./asset/display-style.png)

## Edit and reference equations

- Switch between Inline Math and Block Math at the top left. Select math blocks in a list and press Tab or Shift+Tab to change their level.
- Formula panels handle plugin shortcuts first, then pass unused commands to SiYuan. By default on Windows and Linux, Ctrl+F searches the formula and Ctrl+R opens SiYuan’s Replace dialog.
- Reopen a formula in the same session to continue undoing or redoing edits. Adjust history limits in settings.
- Press Ctrl+Z (⌘Z on macOS) immediately after replacing text to undo the change. Replace All takes one undo step.

- **Desktop editor** — Type `inf` for completions. Hold Ctrl (or ⌘ on Mac) and hover for help. Hover over a function or variable to see definitions, calls and references. Ctrl-click to jump to its definition. Right-click the code formatter to choose formatting rules.
- **Long formulas** Drag the editor border to resize it. The scrollbar updates as you drag. Switching between numbering and references keeps the panel on the same side of the editor.
- **Editor colors** Under Formulas → Editor colors, assign VS Code Light+, Dark+, IntelliJ IDEA Classic Light or Darcula to each SiYuan appearance. By default the editor follows SiYuan with Light+ and Dark+. Highlight current source line is on by default and covers the entire logical line, including wrapped text.
- **Drag the title bar** and keep typing at your previous caret or selection. If you have not placed the caret, typing starts at the end. Hover over Syntax Check for separate error and warning counts.
- **Long equations** Turn off Word wrap to scroll horizontally. The status bar shows syntax problems, the current line and column, and total lines and characters.
- **Folding** Bracket pairs can fold if they span lines or contain at least 24 characters. Click the arrow on the opening line to fold eligible groups together. Click a placeholder to expand that group and move the caret inside.
- **Animation duration** Set the multiplier from 0× to 2× in appearance settings. The default is 1×. Set it to 0× or enable Reduce Motion to turn animations off.
- **History** — Copy retrieves source. Fill replaces the editor contents. Both restore escaped characters. Undo with Ctrl/Cmd + Z. Check the surrounding text if inline formulas have moved.
- **Numbering** Click **#** in the block editor to open Numbering and references, then save the label. Numbers start at (1) and follow document order by default. You can also number by chapter or section, or use Roman numerals, circled digits or letters. Clear the label and save to remove the number.
- **Number selected rows** Right-click a line number or long-press it on a touchscreen, choose a style and save. Click the number to select the entire source line. The editor can generate the label for you. A single block number aligns with the last row. Adjust its right inset in the reference settings.
- **Find citations** Click the reference count beside a numbered equation or open the References tab in Numbering and references. Click a paragraph to jump to it.
- **Insert an equation reference** by typing `((=` or choosing Insert equation reference from the `/` menu. Search the current document, notebook or all notebooks by formula, label, path, `#number` or `@symbol`. Use ↑↓ to preview and Enter to insert. You can also copy a reference from the References tab and paste it directly into a paragraph. Numbers follow the order of equations.
- **Reference formats** default to “Eq. (1)” within a document, “Vectors › Eq. (1)” within a notebook and “Math › Vectors › Eq. (1)” across notebooks. Matching titles get extra path detail. Set a template for each scope in settings or hover over a reference to edit its format. For example, `{sourcePath}Eq. {number}` gives “Math/Vectors/Eq. (1)”.
- **Follow a reference** by hovering to preview the full path and formula, then clicking to jump. Use the return button to go back. Numbers follow the order in the target document. Right-click a broken reference and choose **Relink equation** to select a new target.
- **Copy a whole formula** to get Markdown in plain text. Inline math uses `$…$`, and block math uses `$$` on separate lines. Copying part of the source leaves that selection unchanged.
- **SiYuan Copilot** Chat starts with the global math engine. The toolbar shows a t for Typst or TeX for KaTeX. Click the icon to switch temporarily. Changing the global engine resets chat to match. Copilot can append a display equation to a note. Reading, creating and editing formulas includes automatic syntax checks. Use `formula_debug` to compile Typst or KaTeX in the target note. Inline errors show a ✕ and a brief explanation. Copilot receives local reference counts and guidance on checking backlinks. Edit previews show which equation labels change. The assistant can trace functions and variables, check references, export formulas and preview edits. These tools require a build with kernel tools. See [setup and permissions](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.3.3/docs/COPILOT.md).

## Structure tags

Select one or more blocks and choose **Structure tags** from the block menu. Group a theorem with its equations and label the proof separately. The first block shows the label and number. A line marks the other blocks in the group. After a hard refresh, the plugin restores these markers from the saved block attributes.

Use the document title menu to find a group, jump to it or edit its members. The plugin settings include 93 built-in tags. Edit full English names, abbreviations, Chinese names, notes and numbering, add or remove custom tags, or import, export and reset the catalog.

Choose a regular or bold preset such as **Theorem 1.1**, **Thm. 1.1** or **定理 1.1**, or compose a custom template. Typst and KaTeX remember separate templates. The global engine controls which one appears. Choose heading-based numbering for nested labels such as Theorem 1.2.3.

## Export

| Goal | Steps |
| --- | --- |
| Formula image | Export SVG, PNG or WebP. PNG can include a unique equation number. The full compiler may produce a different layout from the lightweight preview. |
| Tags and equation numbers | Native Markdown exports include a linked table of contents. Direct Typst PDF downloads include bookmarks. Browser printing adds an in-page index. |
| Native PDF or HTML | Save first, then use Export → PDF or HTML (SiYuan). Matched formulas that compile become SVG images. SiYuan handles the rest. |
| Offline note | Open the document title’s plugin menu and choose portable HTML or compact ZIP. Extract the entire ZIP before opening `index.html`. |
| Desktop browser PDF | Under document export (Typst), print through the browser or download a fixed-layout PDF. |

## Compatibility and maintenance

The [development target](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/master/siyuan-target.json) tracks the official SiYuan release behind the latest stable siyuan-patch build. The minimum supported version is maintained separately.

Selected features have been tested on the Windows Store and Linux desktop editions and in desktop browsers with Linux/Docker servers. **macOS, Android and iOS (including iPadOS) are experimental, with no real-device testing.** Mobile browsers are also experimental. Use SiYuan’s math toolbar on mobile and tap a formula to edit it.

Use `https://` or `http://localhost` in a browser. Plain HTTP over a LAN address prevents resource verification and triggers a KaTeX fallback. The plugin bundles fonts including Chinese glyphs. Static SVG previews omit interactions and external images. Some Typst packages may be incompatible. Avoid untrusted Typst input in sensitive workspaces.

Before upgrading or rolling back, export a preset backup in settings. Quit SiYuan, replace the plugin directory, restart and check that the plugin is enabled. Restoring replaces all presets, including document and formula overrides. Settings from the old plugin do not migrate automatically. To uninstall, disable the plugin and delete its directory.

Before normalizing notation such as `oo` and `infinity` in bulk, close affected notes, pause sync and review the preview. Each workspace keeps only the latest local batch backup. See the [recovery guide](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.3.3/docs/USAGE.md#2d-统一公式写法).

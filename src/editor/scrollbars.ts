// Restrict styling to scrollable plugin surfaces. In particular, neither the
// surrounding Protyle pane nor arbitrary host dialogs should inherit our colors.
const scrollports = `:is(
  .protyle-util__scroll:has(.typst-ide-surface), [data-typst-formula-toolbar], .typst-editor-status, textarea:has(~ [data-typst-highlight]),
  [role="listbox"][id^="typst-math-editor-"], .typst-assist-folded,
  .typst-assist-popup, .typst-assist-exit, .typst-help-preview, .typst-find-widget,
  [data-typst-keywords], [data-typst-tool-popup], [data-typst-tool-popup] [data-equation-locations],
  [data-typst-tool-popup] [data-history-confirm] pre, .typst-equation-card__math,
  [data-typst-preview], [data-typst-block-preview], .typst-formula-editor__input,
  .typst-formula-editor__suggestions, .typst-formula-editor__panel,
  .typst-conversion-modal__panel, .typst-conversion-preview > section,
  .typst-formula-png-options, .typst-formula-png-options textarea,
  [data-typst-document-export], [data-typst-formula-index],
  [data-typst-formula-index] [data-index-results], [data-typst-formula-index] [data-agent-query-result],
  .typst-settings-browser > nav, .typst-settings-pages, .typst-toolbar-preview > div,
  .typst-settings-control :is(textarea, pre, [data-history-browser-panel]),
  textarea.typst-settings-leaf, [data-typst-scroll]
)`;

// Keep a constant hit area. Only the thumb color changes, so hovering cannot
// rewrap text or move the highlighting mirror relative to its textarea.
export const pluginScrollbarCss = `
@media screen and (forced-colors: none) {
  ${scrollports} {
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--b3-theme-on-background, #888) 32%, transparent) transparent;
  }
  @media (hover: hover) and (pointer: fine) {
    ${scrollports}:is(:hover, :focus-within) {
      scrollbar-color: color-mix(in srgb, var(--b3-theme-on-background, #888) 50%, transparent) transparent;
    }
    @media (prefers-reduced-motion: no-preference) {
      ${scrollports} {
        transition: scrollbar-color calc(140ms * var(--typst-motion-factor, 1)) cubic-bezier(.2, 0, 0, 1);
      }
    }
    @supports not (scrollbar-color: red transparent) {
      ${scrollports}::-webkit-scrollbar { width: 6px; height: 6px; }
      ${scrollports}::-webkit-scrollbar-track { background: transparent; }
      ${scrollports}::-webkit-scrollbar-thumb { background: #8888; border-radius: 6px; }
    }
  }
}
`;

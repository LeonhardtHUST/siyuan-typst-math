// SiYuan uses appearance:base-select on some platforms. Its selected text
// participates in flex layout. Keep native pickers and the host's sizing.
export const selectControlsCss = `
:is(.typst-settings-browser, .typst-settings-control, [data-typst-tool-popup],
    .typst-formula-editor, .typst-formula-png-options) select,
select:is(.typst-settings-leaf, .typst-form-select, [data-typst-document-scale]) {
  align-items: center;
}
`;

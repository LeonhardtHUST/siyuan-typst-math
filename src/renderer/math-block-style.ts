// Stock SiYuan 3.8.12 enforces 62px !important on all display math. Match
// its priority only for our measured SVG, never for KaTeX, raw, or errors.
export const typstMathBlockLayoutStyles = `
:is(.protyle-wysiwyg, .table__cell-rich) div.render-node[data-type="NodeMathBlock"][data-render-typst][data-typst-layout="measured"] {
  min-height: 0 !important;
  display: flex;
  align-items: center;
}

:is(.protyle-wysiwyg, .table__cell-rich) div.render-node[data-type="NodeMathBlock"][data-render-typst][data-typst-layout="measured"] > .katex-display {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  margin: 0;
}
`;

/**
 * VS Code Light+ and Dark+ extend light_vs.json and dark_vs.json.
 * Use the stock line-highlight border for the optional line backdrop:
 * both themes leave editor.lineHighlightBackground unset.
 * https://github.com/microsoft/vscode/tree/main/extensions/theme-defaults/themes
 * https://github.com/microsoft/vscode/blob/main/src/vs/editor/common/core/editorColorRegistry.ts
 * https://github.com/microsoft/vscode/blob/main/src/vs/platform/theme/common/colors/editorColors.ts
 *
 * IntelliJ IDEA exposes its Default scheme as Classic Light. Use CARET_ROW_COLOR
 * for the line, LINE_NUMBERS_COLOR for the gutter, and DEFAULT_* for syntax.
 * https://github.com/JetBrains/intellij-community/blob/master/platform/platform-resources/src/DefaultColorSchemesManager.xml
 * https://github.com/JetBrains/intellij-community/blob/master/platform/platform-api/resources/messages/EditorBundle.properties
 *
 * In VS Code themes math symbols use the variable colour. Ordinary variables
 * inherit the foreground, so repeated identifiers and constants do not form
 * a solid band of saturated blue. Commands use keyword colours. Functions use
 * function-name colours. Unstyled punctuation inherits the text foreground.
 */
export const editorPalettes = {
  "vscode-light": {
    name: "VS Code Light+",
    background: "#FFFFFF",
    foreground: "#000000",
    selection: "#ADD6FF",
    // A full-width opaque border colour would outweigh the toolbar.
    activeLine: "rgba(238, 238, 238, 0.35)",
    gutter: "#237893",
    comment: "#008000",
    string: "#A31515",
    command: "#0000FF",
    keyword: "#0000FF",
    symbol: "#001080",
    identifier: "#000000",
    function: "#795E26",
    number: "#098658",
    bracket: "#000000",
    operator: "#000000",
  },
  "vscode-dark": {
    name: "VS Code Dark+",
    background: "#1E1E1E",
    foreground: "#D4D4D4",
    selection: "#264F78",
    activeLine: "#282828",
    gutter: "#858585",
    comment: "#6A9955",
    string: "#CE9178",
    command: "#569CD6",
    keyword: "#569CD6",
    symbol: "#9CDCFE",
    identifier: "#D4D4D4",
    function: "#DCDCAA",
    number: "#B5CEA8",
    bracket: "#D4D4D4",
    operator: "#D4D4D4",
  },
  "idea-light": {
    name: "IntelliJ IDEA Classic Light",
    background: "#FFFFFF",
    foreground: "#000000",
    selection: "#5974AB",
    activeLine: "#FFFAE3",
    gutter: "#999999",
    comment: "#808080",
    string: "#008000",
    command: "#000080",
    keyword: "#000080",
    symbol: "#660E7A",
    identifier: "#000000",
    function: "#000000",
    number: "#0000FF",
    bracket: "#000000",
    operator: "#000000",
  },
  "idea-dark": {
    name: "IntelliJ IDEA Darcula",
    background: "#2B2B2B",
    foreground: "#A9B7C6",
    selection: "#214283",
    activeLine: "#323232",
    gutter: "#606366",
    comment: "#808080",
    string: "#6A8759",
    command: "#CC7832",
    keyword: "#CC7832",
    symbol: "#9876AA",
    identifier: "#A9B7C6",
    function: "#FFC66D",
    number: "#6897BB",
    bracket: "#A9B7C6",
    operator: "#A9B7C6",
  },
} as const;

import { replacePreviewOutput } from "./render-preview.ts";
import type { CompileDiagnostic, CompileOutcome } from "./compile-outcome.ts";
import {packageNameLimit,packageVersionLimit} from "../features/packages/limits.ts";
import { t } from "../i18n/index.ts";

export const diagnosticAttribute = "data-typst-diagnostic";
export const stalePreviewDiagnosticValue = "stale-preview";
export const warningDiagnosticValue = "warning";
export const inlineErrorDiagnosticValue = "inline-error";
export const inlineWarningDiagnosticValue = "inline-warning";
export const maxDiagnosticEntries = 8;
export const maxDiagnosticTextLength = 4096;
/**
 * 行内公式的 shadow root 必须保持行内格式化上下文：块级面板会让公式被撑成整行。
 * 行内标记因此只允许两个诊断条目、总长 500 字符，完整内容仍进草稿对话框。
 */
export const maxInlineDiagnosticEntries = 2;
export const maxInlineDiagnosticTextLength = 500;
export const inlineDiagnosticMarkerText = "⚠";
export const inlineErrorMarkerText = "✕";
/** Hover/aria labels name the engine that produced the diagnostic. */
export const diagnosticRendererName = "typst";
/** 随正文折行，避免长标识符撑宽段落。 */
export const inlineErrorMarkerStyle =
  "display:inline;font-size:.85em;line-height:1;vertical-align:baseline;cursor:help;white-space:normal;overflow-wrap:anywhere;color:var(--typst-math-error, var(--b3-theme-error, #d32f2f));";
export const inlineWarningMarkerStyle =
  "display:inline;font-size:.85em;line-height:1;vertical-align:baseline;cursor:help;color:var(--typst-math-warning, var(--typst-math-warning, var(--b3-theme-warning, #9a6700)));";

const diagnosticPanelStyle =
  "color: var(--typst-math-error, var(--b3-theme-error, #d32f2f)); white-space: pre-wrap;";
const warningPanelStyle =
  "color: var(--typst-math-warning, var(--b3-theme-warning, #9a6700)); white-space: pre-wrap;";

export type DiagnosticDisplay = "block" | "inline";
export type CompileDiagnosticPresentationOptions = {
  readonly display?: DiagnosticDisplay;
};

export type DiagnosticTarget = Pick<
  ShadowRoot,
  "ownerDocument" | "firstElementChild" | "replaceChildren"
>;

export type CompileDiagnosticView = {
  readonly stalePreview: boolean;
  readonly entryCount: number;
  readonly textLength: number;
};

function truncateAtCodePointBoundary(text: string, limit: number): string {
  if (text.length <= limit) {
    return text;
  }
  let end = Math.max(0, limit);
  const lastCodeUnit = text.charCodeAt(end - 1);
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) {
    end -= 1;
  }
  return text.slice(0, end);
}

/**
 * 诊断面板/行内标记的标题行。
 * - compile-error 不额外加“编译失败：N 个错误”前缀：诊断行本身已是
 *   `[error] <位置>: 消息`，用户要求只保留这个格式。
 * - infrastructure-error 只显示原始 `error.name: error.message`，不再加中文前缀。
 */
function describeOutcome(outcome: CompileOutcome): readonly string[] {
  if (outcome.status === "compile-error") {
    return [];
  }
  if (outcome.status === "missing-result") {
    return [t("diagnostic.missingResult")];
  }
  const lines = [outcome.message];
  // A user cannot act on "requires WebCrypto SHA-256"; say what to change.
  if (outcome.message.includes("WebCrypto")) {
    lines.push(t("diagnostic.webCryptoHint"));
  }
  return lines;
}

function describeDiagnostic(diagnostic: CompileDiagnostic): string {
  const truncated = diagnostic.messageTruncated ? "…" : "";
  // 位置映射到用户公式源码时只显示内容相对行列；虚拟路径仍留在诊断数据里，
  // 供 template/unknown 来源沿用原有显示。
  if (diagnostic.origin === "user" && typeof diagnostic.userRange === "string" && diagnostic.userRange.length > 0) {
    return `[${diagnostic.severity}] <${diagnostic.userRange}>: ${diagnostic.message}${truncated}`;
  }
  const location = [diagnostic.package, diagnostic.path, diagnostic.range]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(", ");
  if (location.length === 0) {
    return `[${diagnostic.severity}] ${diagnostic.message}${truncated}`;
  }
  return `[${diagnostic.severity}] <${location}>: ${diagnostic.message}${truncated}`;
}

function selectDiagnostics(outcome: CompileOutcome): readonly CompileDiagnostic[] {
  const errors = outcome.diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error",
  );
  const selected = errors.length > 0 ? errors : outcome.diagnostics;
  return selected.slice(0, maxDiagnosticEntries);
}

function missingPackageInstallHint(diagnostics:readonly CompileDiagnostic[]):string|null {
  for(const item of diagnostics){
    if(item.severity!=="error"||item.messageTruncated)continue;
    const match=/^package not found \(searched for @preview\/([A-Za-z0-9][A-Za-z0-9._-]*):([0-9]+\.[0-9]+\.[0-9]+)\)$/.exec(item.message);
    if(match===null||match[1].length>packageNameLimit||match[2].length>packageVersionLimit)continue;
    const spec=`@preview/${match[1]}:${match[2]}`;
    return t("diagnostic.missingPackage", { spec });
  }
  return null;
}

function diagnosticDisplay(
  options: CompileDiagnosticPresentationOptions | undefined,
): DiagnosticDisplay {
  return options?.display === "inline" ? "inline" : "block";
}

type InlineDiagnosticLabel = {
  readonly text: string;
  readonly entryCount: number;
};

/**
 * 行内标记的 title/aria-label 只保留有界文本：标题行 + 最多 2 条诊断，总长 500。
 * 正文显示首条错误的摘要。完整诊断仍可在草稿对话框查看。
 */
function boundInlineDiagnosticLabel(
  header: readonly string[],
  diagnostics: readonly CompileDiagnostic[],
): InlineDiagnosticLabel {
  const lines: string[] = [];
  let consumed = 0;
  for (const line of header) {
    if (consumed >= maxInlineDiagnosticTextLength) break;
    lines.push(line);
    consumed += line.length + 1;
  }
  let entryCount = 0;
  for (const diagnostic of diagnostics) {
    if (entryCount >= maxInlineDiagnosticEntries) break;
    if (consumed >= maxInlineDiagnosticTextLength) break;
    const line = describeDiagnostic(diagnostic);
    lines.push(line);
    consumed += line.length + 1;
    entryCount += 1;
  }
  const text = `[${diagnosticRendererName}] ${lines.join("\n")}`;
  return {
    text: truncateAtCodePointBoundary(text, maxInlineDiagnosticTextLength),
    entryCount,
  };
}

function inlineErrorSummary(message: string, truncated: boolean) {
  // Typst appends potentially long repair hints to the same message.
  const brief = message.split(/(?:,\s*|\n\s*)hints?:/i, 1)[0].replace(/\s+/g, " ").trim();
  const short = truncateAtCodePointBoundary(brief, 52);
  return short && (brief.length > short.length || truncated && brief === message) ? short + "…" : short;
}

function makeInlineMarker(
  documentRef: Document,
  value: string,
  style: string,
  label: string,
  summary = "",
): HTMLElement {
  const marker = documentRef.createElement("span");
  marker.setAttribute(diagnosticAttribute, value);
  marker.setAttribute("role", "img");
  marker.setAttribute("title", label);
  marker.setAttribute("aria-label", label);
  marker.setAttribute("style", style);
  const icon = value === inlineErrorDiagnosticValue ? inlineErrorMarkerText : inlineDiagnosticMarkerText;
  marker.textContent = summary ? icon + "\u00a0" + summary : icon;
  return marker;
}

/** 行内公式：保留 last-good SVG（若有），只追加行内标记，绝不插入块级元素。 */
function presentInlineDiagnostic(
  target: DiagnosticTarget,
  outcome: CompileOutcome,
): CompileDiagnosticView {
  const previous = target.firstElementChild;
  const previousSvg =
    previous !== null && previous.tagName.toLowerCase() === "svg"
      ? previous
      : null;
  if (previousSvg !== null) {
    previousSvg.setAttribute(diagnosticAttribute, stalePreviewDiagnosticValue);
  }
  const diagnostics = selectDiagnostics(outcome);
  const header = [...describeOutcome(outcome)];
  const recovery = outcome.status === "compile-error" ? missingPackageInstallHint(diagnostics) : null;
  if (recovery !== null) header.push(recovery);
  const label = boundInlineDiagnosticLabel(header, diagnostics);
  const marker = makeInlineMarker(
    target.ownerDocument,
    inlineErrorDiagnosticValue,
    inlineErrorMarkerStyle,
    label.text,
    inlineErrorSummary(diagnostics[0]?.message || header[0] || outcome.message, diagnostics[0]?.messageTruncated ?? false),
  );
  if (previousSvg !== null) {
    replacePreviewOutput(target, previousSvg, marker);
  } else {
    replacePreviewOutput(target, marker);
  }
  return { stalePreview: previousSvg !== null, entryCount: label.entryCount, textLength: label.text.length };
}

/** 行内公式的 warning：同样只加行内标记，不退化成 div 面板。 */
function presentInlineWarnings(
  target: DiagnosticTarget,
  diagnostics: readonly CompileDiagnostic[],
): void {
  const warnings = diagnostics
    .filter(({ severity }) => severity === "warning" || severity === "info")
    .slice(0, maxDiagnosticEntries);
  if (warnings.length === 0) return;
  const previous = target.firstElementChild;
  const previousSvg =
    previous !== null && previous.tagName.toLowerCase() === "svg"
      ? previous
      : null;
  const label = boundInlineDiagnosticLabel([t("diagnostic.warningsHeader")], warnings);
  const marker = makeInlineMarker(
    target.ownerDocument,
    inlineWarningDiagnosticValue,
    inlineWarningMarkerStyle,
    label.text,
  );
  if (previousSvg !== null) {
    replacePreviewOutput(target, previousSvg, marker);
  } else {
    replacePreviewOutput(target, marker);
  }
}

export function presentCompileDiagnostic(
  target: DiagnosticTarget,
  outcome: CompileOutcome,
  options?: CompileDiagnosticPresentationOptions,
): CompileDiagnosticView {
  if (diagnosticDisplay(options) === "inline") {
    return presentInlineDiagnostic(target, outcome);
  }
  const documentRef = target.ownerDocument;
  const previous = target.firstElementChild;
  const previousSvg =
    previous !== null && previous.tagName.toLowerCase() === "svg"
      ? previous
      : null;
  if (previousSvg !== null) {
    previousSvg.setAttribute(diagnosticAttribute, stalePreviewDiagnosticValue);
  }
  const header = [...describeOutcome(outcome)];
  if (previousSvg !== null) header.push(t("diagnostic.stalePreview"));
  const diagnostics=selectDiagnostics(outcome);
  const recovery=outcome.status==="compile-error"?missingPackageInstallHint(diagnostics):null;
  if(recovery!==null)header.push(recovery);
  const { panel, entryCount, textLength } = makePanel(
    documentRef,
    outcome.status,
    diagnosticPanelStyle,
    header,
    diagnostics,
    t("diagnostic.mathRenderingError"),
  );
  if (previousSvg !== null) {
    replacePreviewOutput(target, previousSvg, panel);
  } else {
    replacePreviewOutput(target, panel);
  }
  return { stalePreview: previousSvg !== null, entryCount, textLength };
}

/** Show non-fatal diagnostics beside an already mounted current SVG. */
export function presentCompileWarnings(
  target: DiagnosticTarget,
  diagnostics: readonly CompileDiagnostic[],
  options?: CompileDiagnosticPresentationOptions,
): void {
  if (diagnosticDisplay(options) === "inline") {
    presentInlineWarnings(target, diagnostics);
    return;
  }
  const previous = target.firstElementChild;
  if (previous?.tagName.toLowerCase() !== "svg") return;
  const warnings = diagnostics.filter(({ severity }) => severity === "warning" || severity === "info").slice(0, maxDiagnosticEntries);
  if (warnings.length === 0) return;
  const { panel } = makePanel(target.ownerDocument, warningDiagnosticValue, warningPanelStyle, [t("diagnostic.warningsHeader")], warnings);
  replacePreviewOutput(target, previous, panel);
}

function makePanel(
  documentRef: Document,
  status: string,
  style: string,
  header: readonly string[],
  diagnostics: readonly CompileDiagnostic[],
  title?: string,
) {
  const panel = documentRef.createElement("div");
  panel.setAttribute(diagnosticAttribute, status);
  panel.setAttribute("style", style);
  if (title !== undefined) {
    const heading = documentRef.createElement("div");
    heading.setAttribute("data-typst-error-title", "1");
    heading.setAttribute("style", "font-weight:700;font-size:13px;line-height:18px;letter-spacing:.02em;margin:0 0 4px;color:inherit;");
    heading.textContent = title;
    panel.append(heading);
  }
  let remaining = maxDiagnosticTextLength;
  let textLength = 0;
  const appendLine = (text: string): boolean => {
    if (remaining <= 0) {
      return false;
    }
    const bounded = truncateAtCodePointBoundary(text, remaining);
    if (bounded.length === 0) {
      return false;
    }
    const line = documentRef.createElement("div");
    line.textContent = bounded;
    panel.append(line);
    remaining -= bounded.length;
    textLength += bounded.length;
    return true;
  };
  for (const line of header) appendLine(line);
  let entryCount = 0;
  for (const diagnostic of diagnostics) {
    if (!appendLine(describeDiagnostic(diagnostic))) break;
    entryCount += 1;
  }
  return { panel, entryCount, textLength };
}

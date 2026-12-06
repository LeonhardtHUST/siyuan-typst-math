import type { CompileDiagnostic, CompileOutcome } from "./compile-outcome.ts";
import {packageNameLimit,packageVersionLimit} from "../features/packages/limits.ts";

export const diagnosticAttribute = "data-typst-diagnostic";
export const stalePreviewDiagnosticValue = "stale-preview";
export const warningDiagnosticValue = "warning";
export const maxDiagnosticEntries = 8;
export const maxDiagnosticTextLength = 4096;

const diagnosticPanelStyle =
  "color: var(--b3-theme-error, #d32f2f); white-space: pre-wrap;";
const warningPanelStyle =
  "color: var(--b3-theme-warning, #9a6700); white-space: pre-wrap;";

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

function describeOutcome(outcome: CompileOutcome): string {
  if (outcome.status === "compile-error") {
    return `Typst 编译失败：${outcome.errorCount} 个错误`;
  }
  if (outcome.status === "missing-result") {
    return "Typst 编译未产生可渲染结果";
  }
  const technical = `Typst 编译基础设施错误：${outcome.message}`;
  // A user cannot act on "requires WebCrypto SHA-256"; say what to change.
  if (outcome.message.includes("WebCrypto")) {
    return `${technical}\n当前页面不是安全上下文（常见于 http:// 内网地址），Typst 无法校验 Worker 资源，已退回 KaTeX。请改用 https:// 或 http://localhost 打开，或使用桌面客户端。`;
  }
  return technical;
}

function describeDiagnostic(diagnostic: CompileDiagnostic): string {
  const truncated = diagnostic.messageTruncated ? "…" : "";
  // 位置映射到用户公式源码时只显示内容相对行列；虚拟路径仍留在诊断数据里，
  // 供 template/unknown 来源沿用原有显示。
  if (diagnostic.origin === "user" && typeof diagnostic.userRange === "string" && diagnostic.userRange.length > 0) {
    return `[${diagnostic.severity}] <用户公式 ${diagnostic.userRange}>: ${diagnostic.message}${truncated}`;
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
    return `缺少 ${spec}。在插件设置填写此包名、精确版本和可信归档 SHA-256，选择对应文档或全局，安装本地归档后重新加载。 · Missing ${spec}: install its locked local archive in the matching scope, then reload.`;
  }
  return null;
}

export function presentCompileDiagnostic(
  target: DiagnosticTarget,
  outcome: CompileOutcome,
): CompileDiagnosticView {
  const documentRef = target.ownerDocument;
  const previous = target.firstElementChild;
  const previousSvg =
    previous !== null && previous.tagName.toLowerCase() === "svg"
      ? previous
      : null;
  if (previousSvg !== null) {
    previousSvg.setAttribute(diagnosticAttribute, stalePreviewDiagnosticValue);
  }
  const header = [describeOutcome(outcome)];
  if (previousSvg !== null) header.push("上次成功渲染的预览已过期，当前显示旧内容");
  const diagnostics=selectDiagnostics(outcome);
  const recovery=outcome.status==="compile-error"?missingPackageInstallHint(diagnostics):null;
  if(recovery!==null)header.push(recovery);
  const { panel, entryCount, textLength } = makePanel(documentRef, outcome.status, diagnosticPanelStyle, header, diagnostics);
  if (previousSvg !== null) {
    target.replaceChildren(previousSvg, panel);
  } else {
    target.replaceChildren(panel);
  }
  return { stalePreview: previousSvg !== null, entryCount, textLength };
}

/** Show non-fatal diagnostics beside an already mounted current SVG. */
export function presentCompileWarnings(target: DiagnosticTarget, diagnostics: readonly CompileDiagnostic[]): void {
  const previous = target.firstElementChild;
  if (previous?.tagName.toLowerCase() !== "svg") return;
  const warnings = diagnostics.filter(({ severity }) => severity === "warning" || severity === "info").slice(0, maxDiagnosticEntries);
  if (warnings.length === 0) return;
  const { panel } = makePanel(target.ownerDocument, warningDiagnosticValue, warningPanelStyle, ["Typst 编译提示"], warnings);
  target.replaceChildren(previous, panel);
}

function makePanel(documentRef: Document, status: string, style: string, header: readonly string[], diagnostics: readonly CompileDiagnostic[]) {
  const panel = documentRef.createElement("div");
  panel.setAttribute(diagnosticAttribute, status);
  panel.setAttribute("style", style);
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

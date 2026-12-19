import { Refusal, check, id, optionalChoice, digest } from "./arguments.ts";
import { workspaceSchemas, workspaceTool, isWorkspaceTool } from "./workspace.ts";
import { lookupMathHelp } from "../../editor/math-language.ts";
import { typstGuide } from "./typst-guide.ts";
import { createFormula, createSchema } from "./create.ts";
import { createSyntaxChecker, unchecked } from "./syntax.ts";
import type { DebugJob, DebugResult } from "./debug-bridge.ts";
import { completeSource, previewUsage, symbolOutline, symbolTrace } from "./analysis.ts";
import { searchSymbols } from "../completion/symbol-search.ts";
import { createSettingsTools, settingsSchemas } from "./settings.ts";
import type { ExportJob, ExportResult } from "./export-bridge.ts";
import { saveEquationLabel } from "../equation-reference/attributes.ts";
import { defaultEquationStyle, equationStyleAttribute, equationStyles, formatEquationNumber, parseEquationReference, type EquationStyle } from "../equation-reference/outline.ts";
import { conversionPreview, editReferenceReview, formatPreview, localReferenceCount, numberingIssues, referenceLocations, referenceReview } from "./inspection.ts";
import { editMarkdown, verifyMarkdown } from "./edit.ts";
import { parseSnapshot, type SnapshotRow } from "./snapshot.ts";

type Settings = { globalMode: "typst-first" | "katex-first"; typstPreferences: Record<string, string> };
type Args = Record<string, unknown>;
export interface FormulaHost {
  readSettings?(): Promise<string | null>;
  writeSettings?(text: string): Promise<void>;
  modeChanged?(mode: string): void;
  debugFormula?(job: DebugJob): Promise<DebugResult>;
  exportFile?(job: ExportJob, validate: () => Promise<boolean>): Promise<ExportResult>;
  settings(): Promise<Settings>;
  root(id: string): Promise<string>;
  tree(documentId: string): Promise<unknown>;
  post(path: string, body: Args): Promise<unknown>;
}

// Fixed instructions for both engines, including new notes without formulas.
const referenceGuide = [
  "起草或补全推导时主动核对正文回指，保留已有块引用。提及前式时用 search_equations 定位、resolve_equation_reference 核实唯一目标，使用返回的 reference，不写死式号。子式指定行标签，未编号时先预览 formula_number。",
  "localReferences 只统计本篇指向该块的原生引用和已解析的段落反链。修改被引公式、编号或行标签前，用 formula_references 查本篇，用 get_equation_backlinks 查跨文档来源并记录。localIssueCount 非零时用 formula_audit 定位。",
  "用 inspect_equation_references 检查来源文档，避免重复。段末新增用 insert_equation_reference，修复已有引用用 repair_equation_reference。先预览，仅在授权范围内保存，保存后复查来源。目标不明或工具不可用时说明待核对项，不猜 ID。",
];

const target = {
  documentId: { type: "string", description: "思源文档 ID" },
  blockId: { type: "string", description: "块公式 ID 或行内公式所在块 ID" },
};
const pagination = {
  offset: { type: "integer", minimum: 0 },
  limit: { type: "integer", minimum: 1, maximum: 20 },
};
const slot = { type: "integer", minimum: 0, description: "块内从 0 开始的公式序号" };
const change = {
  ...target,
  revision: { type: "string", description: "从 formula_context 复制目标行的 revision" },
  apply: { type: "boolean", description: "默认 false 仅预览，明确指定 true 才保存" },
};
const documentPage = { documentId: target.documentId, ...pagination };
const position = { type: "integer", minimum: 0, description: "原始源码中的 UTF-16 偏移，从 0 开始" };
const language = { ...target, slot, engine: { type: "string", enum: ["typst", "katex"] } };
const source = { type: "string", maxLength: 8192, description: "公式源码。省略时读取指定块的公式" };
const lang = { type: "string", enum: ["zh_CN", "en_US"] };
export const schemas = {
  formula_context: {
    properties: { ...target, ...pagination,
      query: { type: "string", description: "按源码、标签或编号筛选" } },
    required: [],
  },
  formula_create: createSchema,
  formula_edit: {
    properties: { ...change, slot, engine: { type: "string", enum: ["typst", "katex"] },
      source: { type: "string", description: "完整新源码，保留已有包装，省略外层美元符号" } },
    required: ["documentId", "blockId", "slot", "revision", "engine", "source"],
  },
  formula_number: {
    properties: { ...change, label: { type: "string", description: "例如 eq:energy，清空可取消编号" },
      style: { type: "string", enum: equationStyles } },
    required: ["documentId", "blockId", "revision"],
  },
  formula_convert: {
    properties: { ...target, slot },
    required: ["blockId"],
  },
  formula_format: {
    properties: { ...target, slot, spaces: { type: "boolean" }, lines: { type: "boolean" } },
    required: ["blockId"],
  },
  formula_references: {
    properties: { ...target, ...pagination, label: { type: "string", description: "完整公式标签。同一块有多个编号时，请指定要查询的行标签。" } },
    required: [],
  },
  formula_audit: {
    properties: { documentId: target.documentId, ...pagination },
    required: ["documentId"],
  },
  ...settingsSchemas,
  formula_export: {
    properties: { ...change, slot,
      format: { type: "string", enum: ["source", "markdown", "svg", "png", "webp", "mathml"] },
      scale: { type: "integer", minimum: 1, maximum: 4 },
      background: { type: "string" }, includeNumber: { type: "boolean" },
    },
    required: ["blockId", "format"],
  },
  formula_symbols: {
    properties: { ...target, slot, query: { type: "string" }, limit: pagination.limit },
    required: ["query"],
  },
  formula_outline: {
    properties: { ...documentPage, query: { type: "string" }, kind: { type: "string", enum: ["function", "variable", "parameter"] } },
    required: ["documentId"],
  },
  formula_trace: {
    properties: { ...target, ...pagination, slot, position, name: { type: "string" },
      role: { type: "string", enum: ["definition", "call", "reference"] } },
    required: [],
  },
  formula_usage: { properties: documentPage, required: ["documentId"] },
  formula_complete: { properties: { ...language, source, position, lang, limit: pagination.limit }, required: [] },
  formula_check: { properties: { ...language, source }, required: [] },
  formula_debug: {
    properties: { ...language, source, display: { type: "string", enum: ["block", "inline"] } },
    required: [],
  },
  formula_help: { properties: { ...language, keyword: { type: "string" }, lang }, required: ["keyword"] },
  ...workspaceSchemas,
};
type Tool = keyof typeof schemas;
type Snapshot = ReturnType<typeof parseSnapshot>;

// Bind the whole owner (including surrounding prose), effective policy and displayed number.
async function revision(doc: string, settings: Settings, snapshot: Snapshot, row: SnapshotRow) {
  return digest([doc, settings, row, snapshot.owners.get(row.blockId)], 512 * 1024);
}

function wrapper(source: string) {
  const text = source.trimEnd();
  return !text.endsWith("}") ? "" : text.startsWith("\\traw{") ? "raw" : text.startsWith("\\t{") ? "math" : "";
}

export function createFormulaService(host: FormulaHost) {
  const syntax = createSyntaxChecker();
  const settingsTool = createSettingsTools(host);
  const writing = new Set<string>();
  async function markdown(blockId: string) {
    const result = await host.post("/api/block/getBlockKramdown", { id: blockId }) as Args;
    check(typeof result?.kramdown === "string" && result.kramdown.length <= 512 * 1024, "unsupported-markdown");
    return result.kramdown;
  }
  return async (tool: Tool, args: Args) => {
    let locked: string | undefined;
    let sent = false;
    try {
      const schema = schemas[tool];
      check(schema && args && typeof args === "object" && !Array.isArray(args));
      check(Object.keys(args).every(key => Object.prototype.hasOwnProperty.call(schema.properties, key)));
      check(schema.required.every(key => Object.prototype.hasOwnProperty.call(args, key)));
      if (tool === "formula_settings" || tool === "formula_mode") return await settingsTool(tool, args);
      const blockId = args.blockId === undefined ? undefined : id(args.blockId);
      const doc = args.documentId !== undefined ? id(args.documentId) : blockId ? id(await host.root(blockId)) : undefined;
      check(args.apply === undefined || typeof args.apply === "boolean");
      if (doc && args.apply) {
        check(!writing.has(doc), "busy");
        writing.add(doc);
        locked = doc;
      }
      const settings = await host.settings();
      const { globalMode } = settings;
      if (tool === "formula_create") return await createFormula(args, host, globalMode, () => { sent = true; }, syntax);
      if (isWorkspaceTool(tool)) {
        return await workspaceTool(tool, args, host, globalMode, markdown, () => { sent = true; }, syntax);
      }
      if (tool === "formula_symbols" || tool === "formula_complete" || tool === "formula_check" || tool === "formula_debug" || tool === "formula_help") {
        const { query, limit = 10, slot = 0, lang = "zh_CN", keyword, position } = args;
        check(lang === "zh_CN" || lang === "en_US");
        const requested = optionalChoice(args.engine, "typst", "katex");
        check(typeof limit === "number" && Number.isInteger(limit) && limit > 0 && limit <= 20);
        check(typeof slot === "number" && Number.isSafeInteger(slot) && slot >= 0 && (blockId || args.slot === undefined));
        const snapshot = doc ? parseSnapshot(await host.tree(doc), doc, globalMode) : null;
        const row = snapshot?.rows.find(item => item.blockId === blockId && item.slot === slot);
        check(!blockId || row, "missing-target");
        check(!row || !args.engine || args.engine === row.engine, "unsupported-engine");
        const wrapped = typeof args.source === "string" && /^\\t(?:raw)?\{/.test(args.source);
        const engine = row?.engine ?? requested ?? (wrapped ? "typst" : snapshot?.documentEngine) ?? (globalMode === "typst-first" ? "typst" : "katex");
        if (tool === "formula_help") {
          check(typeof keyword === "string" && keyword.trim() && keyword.length <= 128);
          return { ok: true, engine, help: lookupMathHelp(keyword, lang, engine) };
        }
        if (tool !== "formula_symbols") {
          const source = args.source === undefined ? row?.source : args.source;
          check(typeof source === "string" && source.length <= 8192, "missing-or-oversize");
          check(position === undefined || (typeof position === "number" && Number.isSafeInteger(position) &&
            position >= 0 && position <= source.length));
          const report = await syntax(source, engine, tool === "formula_complete" ? 5 : 100);
          if (tool === "formula_complete") {
            return { ...completeSource(source, engine, typeof position === "number" ? position : undefined,
              lang, limit, settings.typstPreferences), syntax: report };
          }
          if (tool === "formula_check") return { ok: true, engine, ...report };
          const display = optionalChoice(args.display, "block", "inline") ?? row?.kind ?? "block";
          check(!row || display === row.kind);
          check(!wrapped || engine === "typst", "language-mismatch");
          const compilation = doc && host.debugFormula
            ? await host.debugFormula({ documentId: doc, blockId, display, engine, source })
              .catch(() => ({ status: "unavailable", reason: "compiler-unavailable" }))
            : { status: "unavailable", reason: doc ? "frontend-unavailable" : "document-required" };
          return { ok: true, engine, syntax: report, compilation };
        }
        check(typeof query === "string" && query.trim() && query.length <= 80);
        const matches = searchSymbols(query, { limit, dialect: engine }).map(({ entry }) => ({
          typst: entry.typst, latex: entry.latex, typstExample: entry.signature,
          insert: engine === "katex" ? entry.latex : settings.typstPreferences[entry.typst] ?? entry.typst,
        }));
        return { ok: true, engine, matches };
      }
      if (!doc) {
        check(tool === "formula_context" && !Object.keys(args).length);
        return { ok: true, ...settings, referenceGuide, ...typstGuide(globalMode === "typst-first") };
      }
      const snapshot = parseSnapshot(await host.tree(doc), doc, globalMode);
      const rows = snapshot.rows.filter(row => !blockId || row.blockId === blockId);
      const { offset = 0, limit = 10 } = args;
      check(typeof offset === "number" && Number.isSafeInteger(offset) && offset >= 0);
      check(typeof limit === "number" && Number.isInteger(limit) && limit > 0 && limit <= 20);
      const pageInfo = (total: number, size: number) => ({
        total, nextOffset: offset + size < total ? offset + size : null,
      });
      if (tool === "formula_outline") {
        const { query = "" } = args;
        check(typeof query === "string" && query.length <= 128);
        const kind = optionalChoice(args.kind, "function", "variable", "parameter");
        const { symbols: all, truncated } = symbolOutline(rows, query, kind);
        const symbols = all.slice(offset, offset + limit);
        return { ok: true, documentId: doc, symbols, truncated, ...pageInfo(all.length, symbols.length) };
      }
      if (tool === "formula_trace") {
        const { name, position, slot = 0 } = args;
        check(name === undefined || (typeof name === "string" && name.trim() && name.length <= 128));
        const role = optionalChoice(args.role, "definition", "call", "reference");
        check(typeof slot === "number" && Number.isSafeInteger(slot) && slot >= 0);
        const row = blockId ? rows.find(item => item.slot === slot) : undefined;
        if (blockId) {
          check(typeof position === "number" && Number.isSafeInteger(position) && position >= 0);
          check(row && position < row.source.length, "missing-target");
          check(row.engine === "typst", "unsupported-engine");
        } else check(name && args.slot === undefined && position === undefined);
        const result = symbolTrace(snapshot.rows, typeof name === "string" ? name : undefined, row,
          typeof position === "number" ? position : undefined, role);
        check(result, "missing-target");
        const { hits, ...summary } = result;
        const occurrences = hits.slice(offset, offset + limit).map(({ source, ...hit }) => {
          const excerptFrom = Math.max(0, hit.from - 60);
          return { ...hit, excerptFrom, excerpt: source.slice(excerptFrom, excerptFrom + 180) };
        });
        return { ok: true, documentId: doc, ...summary, occurrences, ...pageInfo(hits.length, occurrences.length) };
      }
      if (tool === "formula_usage") {
        const preview = previewUsage(rows, settings.typstPreferences, offset, limit);
        const changes = await Promise.all(preview.changes.map(async change =>
          change.source === undefined || change.target === undefined
            ? { ...change, syntax: unchecked("truncated") }
            : { ...change, syntax: await syntax(change.source, "typst"), targetSyntax: await syntax(change.target, "typst") }));
        return { ok: true, documentId: doc, ...preview, changes, ...pageInfo(preview.total, changes.length) };
      }
      if (tool === "formula_audit") {
        const all = numberingIssues(snapshot);
        const issues = all.slice(offset, offset + limit);
        return { ok: true, documentId: doc, issues, ...pageInfo(all.length, issues.length) };
      }
      if (tool === "formula_references") {
        const label = args.label;
        check(blockId || label !== undefined);
        if (label !== undefined) check(typeof label === "string" && parseEquationReference(label)?.label === label);
        const candidates = snapshot.outline.targets.filter(target =>
          (!blockId || target.blockId === blockId) && (label === undefined || target.label === label));
        check(candidates.length, label === undefined && rows.some(row => row.kind === "block") ? "unnumbered-target" : "missing-target");
        check(candidates.length === 1, label === undefined ? "ambiguous-target" : "duplicate-label");
        const target = candidates[0];
        check(target.state === "unique", "duplicate-label");
        const all = referenceLocations(snapshot, target.blockId, target.label);
        const backlinks = all.slice(offset, offset + limit);
        const anchor = target.line === undefined ? "式" : target.label;
        const formula = rows.find(row => row.blockId === target.blockId)!;
        return { ok: true, syntax: await syntax(formula.source, formula.engine),
          documentId: doc, blockId: target.blockId, label: target.label, number: formatEquationNumber(target.number),
          ...(target.line === undefined ? {} : { line: target.line }),
          reference: '((' + target.blockId + ' "' + anchor + '"))', backlinks, ...pageInfo(all.length, backlinks.length) };
      }
      if (tool === "formula_context") {
        const { query = "" } = args;
        check(typeof query === "string" && query.length <= 256);
        const hits = rows.filter(row => [row.source, row.label, row.number].some(value => value?.includes(query)) ||
          row.lineNumbers?.some(item => item.label.includes(query) || item.number?.includes(query)));
        const page = [];
        let length = 0;
        for (const row of hits.slice(offset, offset + limit)) {
          if (length && length + row.source.length > 16384) break;
          length += row.source.length;
          const truncated = row.source.length > 8192;
          page.push({ ...row, syntax: await syntax(row.source, row.engine),
            ...(row.kind === "block" ? { localReferences: localReferenceCount(snapshot, row.blockId) } : {}),
            ...(truncated ? { truncated, source: row.source.slice(0, 8192) } :
              { revision: await revision(doc, settings, snapshot, row) }) });
        }
        // Use the actual page after filtering and budget limits, even for mixed-language notes.
        const hasMath = page.some(row => row.engine === "typst" && row.reason !== "raw-prefix") ||
          (!blockId && !query && !rows.length && snapshot.documentEngine === "typst");
        const hasRaw = page.some(row => row.reason === "raw-prefix");
        return { ok: true, referenceGuide, localIssueCount: numberingIssues(snapshot).length,
          ...typstGuide(hasMath, hasRaw), documentId: doc, ...settings, documentEngine: snapshot.documentEngine,
          documentReason: snapshot.documentReason, rows: page, ...pageInfo(hits.length, page.length) };
      }

      check(blockId);
      const { slot = 0 } = args;
      check(typeof slot === "number" && Number.isSafeInteger(slot) && slot >= 0);
      const row = rows.find(item => item.slot === slot);
      check(row && row.source.length <= 8192, "missing-or-oversize");
      const observed = await revision(doc, settings, snapshot, row);
      if (tool === "formula_convert" || tool === "formula_format") {
        const { spaces = true, lines = true } = args;
        check(typeof spaces === "boolean" && typeof lines === "boolean");
        const result = tool === "formula_convert" ? conversionPreview(row, settings.typstPreferences)
          : formatPreview(row, spaces, lines);
        check(result.target.length <= 16_384, "over-budget");
        return { ok: true, documentId: doc, blockId, slot, engine: row.engine, source: row.source,
          revision: observed, applied: false, ...result, syntax: await syntax(row.source, row.engine),
          targetSyntax: await syntax(result.target, tool === "formula_convert" && result.status === "converted"
            ? (row.engine === "typst" ? "katex" : "typst") : row.engine) };
      }
      if (tool === "formula_export") {
        const report = await syntax(row.source, row.engine);
        const { format, includeNumber = false, background = "transparent" } = args;
        const textOnly = format === "source" || format === "markdown";
        const image = format === "png" || format === "webp" || format === "svg";
        check(textOnly || image || format === "mathml");
        check(image || (args.scale === undefined && args.background === undefined && args.includeNumber === undefined));
        check(!args.apply || !textOnly);
        if (args.apply || args.revision !== undefined) check(args.revision === observed, "stale");
        if (textOnly) {
          const markdown = row.kind === "block" ? "$$\n" + row.source + "\n$$" : "$" + row.source + "$";
          return { ok: true, applied: false, syntax: report, format, engine: row.engine, text: format === "source" ? row.source : markdown };
        }
        check((row.engine === "typst") === image, "unsupported-engine");
        const scale = args.scale ?? (format === "svg" || format === "mathml" ? 1 : 3);
        check(typeof scale === "number" && Number.isInteger(scale) && scale >= 1 && scale <= 4);
        check(typeof background === "string" && /^(?:transparent|white|#[a-fA-F0-9]{3}(?:[a-fA-F0-9]{3})?)$/.test(background));
        check(typeof includeNumber === "boolean");
        check(!includeNumber || !row.lineNumbers, "line-numbered-block");
        check(!includeNumber || row.number, "unnumbered-target");
        const job: ExportJob = { documentId: doc, blockId, slot, revision: observed, display: row.kind,
          engine: row.engine, source: row.source, format, scale, background: background === "transparent" ? null : background,
          equationNumber: includeNumber ? row.number : null };
        if (!args.apply) return { ok: true, applied: false, syntax: report, ...job };
        check(host.exportFile, "frontend-unavailable");
        const saved = await host.exportFile(job, async () => {
          const current = await host.settings();
          const state = parseSnapshot(await host.tree(doc), doc, current.globalMode);
          const found = state.rows.find(item => item.blockId === blockId && item.slot === slot);
          return !!found && await revision(doc, current, state, found) === observed;
        });
        if (!saved.ok) return saved;
        return { ...saved, applied: true, syntax: report, format, markdown: (image ? "!" : "") + "[formula](" + saved.path + ")" };
      }
      check(args.revision === observed, "stale");
      const recheck = async () => {
        check(await host.root(blockId) === doc, "stale");
        const fresh = parseSnapshot(await host.tree(doc), doc, globalMode);
        const current = fresh.rows.find(item => item.blockId === blockId && item.slot === row.slot);
        check(current && args.revision === await revision(doc, await host.settings(), fresh, current), "stale");
        return fresh;
      };
      if (tool === "formula_edit") {
        const owner = snapshot.owners.get(blockId) as { Type: string };
        check(row.kind === "block" || ["NodeParagraph", "NodeHeading"].includes(owner.Type), "unsupported-markdown");
        const source = args.source;
        check(typeof source === "string" && source.length <= 8192);
        const report = await syntax(source, row.engine);
        if (args.engine !== row.engine || wrapper(source) !== wrapper(row.source))
          return { ok: false, error: "language-mismatch", syntax: report };
        if (args.apply && report.status === "error")
          return { ok: false, error: "syntax-error", applied: false, syntax: report };
        const before = await markdown(blockId);
        const after = editMarkdown(before, rows, row.slot, source);
        const review = editReferenceReview(snapshot, row, source);
        if (!args.apply) {
          const warnings = report.issues.filter(issue => issue.severity === "warning");
          return { ok: true, applied: false, before: row.source, source, engine: row.engine, syntax: report, ...review,
            ...(warnings.length ? { warnings } : {}) };
        }
        await recheck();
        check(await markdown(blockId) === before, "stale");
        if (before !== after) {
          sent = true;
          await host.post("/api/block/updateBlock", { id: blockId, dataType: "markdown", data: after });
          check(verifyMarkdown(after, await markdown(blockId)), "unconfirmed");
          const saved = parseSnapshot(await host.tree(doc), doc, globalMode);
          const current = saved.rows.filter(item => item.blockId === blockId);
          check(current.length === rows.length && current.every((item, i) =>
            item.kind === rows[i].kind && item.engine === rows[i].engine &&
            item.source === (item.slot === row.slot ? source : rows[i].source)), "unconfirmed");
        }
        return { ok: true, applied: true, blockId, slot: row.slot, engine: row.engine, syntax: report, ...review };
      } else {
        check(row.kind === "block", "block-only");
        check(!row.lineNumbers, "line-numbered-block");
        check(args.label !== undefined || args.style !== undefined);
        const label = args.label === undefined ? row.label ?? "eq:b" + blockId : args.label;
        const style = (args.style === undefined ? row.style ?? defaultEquationStyle : args.style) as EquationStyle;
        check(typeof label === "string" && (label ? parseEquationReference(label)?.label === label : args.style === undefined));
        check(equationStyles.includes(style));
        const unique = (state: Snapshot) => !label || !state.outline.targets.some(other => other.blockId !== blockId && other.label === label);
        check(unique(snapshot), "duplicate-label");
        const reference = label ? '((' + blockId + ' "式"))' : null;
        const report = await syntax(row.source, row.engine);
        const review = referenceReview(snapshot, blockId, row.label ? [row.label] : [], label ? [label] : []);
        const affectedReferences = row.label && row.label !== label
          ? (snapshot.outline.backlinks.get(blockId)?.length ?? 0) +
            snapshot.nativeReferences.filter(ref => ref.targetBlockId === blockId && (ref.label === row.label || (!label && !ref.label))).length
          : 0;
        if (!args.apply) return { ok: true, applied: false, label: label || null, style: label ? style : null, reference, affectedReferences, syntax: report, ...review };
        const fresh = await recheck();
        check(unique(fresh), "duplicate-label");
        const owner = fresh.owners.get(blockId) as { Properties?: Record<string, string> };
        await saveEquationLabel(async (path, body) => {
          if (path === "/api/attr/setBlockAttrs") sent = true;
          return { code: 0, data: await host.post(path, body) };
        }, blockId, row.label, label || null, () => true, owner.Properties?.[equationStyleAttribute] ?? null, style);
        const saved = parseSnapshot(await host.tree(doc), doc, globalMode);
        const result = saved.rows.find(item => item.blockId === blockId);
        check(result && result.label === (label || null) && result.style === (label ? style : null) &&
          (!label || result.number), "unconfirmed");
        return { ok: true, applied: true, label: result.label, style: result.style, number: result.number, reference, affectedReferences, syntax: report, ...review };
      }
    } catch (error) {
      // Never echo host errors (which can include paths or note contents) to the model.
      const known = error instanceof Refusal || (error instanceof Error &&
        ["invalid-replacement", "stale-or-ambiguous", "unsupported-markdown", "over-budget"].includes(error.message));
      return { ok: false, error: sent ? "unconfirmed" : known ? (error as Error).message : "read-failed" };
    } finally {
      if (locked) writing.delete(locked);
    }
  };
}

import { createDocumentModeHost } from "../document-mode/host.ts";
import { documentModeAttributes, readDocumentMode, type DocumentMode } from "../document-mode/resolve.ts";
import { privateSettingsMaxBytes } from "../resources/plugin-private-json.ts";
import { pairs, preferences } from "../usage/aliases.ts";
import { parseSnapshot } from "./snapshot.ts";
import type { FormulaHost } from "./service.ts";

type Args = Record<string, unknown>;
const change = {
  apply: { type: "boolean", description: "默认只预览。明确要求保存时才传 true。" },
  revision: { type: "string", description: "使用本工具上次查询或预览返回的 revision" },
};
const usageKeys: Args = {};
for (const [key, alternative] of pairs) usageKeys[key] = { type: "string", enum: [key, alternative, ""] };

export const settingsSchemas = {
  formula_settings: {
    properties: {
      mode: { type: "string", enum: ["typst-first", "katex-first"] },
      lightMath: { type: "string", enum: ["on", "off"] },
      assetSource: { type: "string", enum: ["direct", "jsdelivr"] },
      usage: { type: "object", properties: usageKeys, additionalProperties: false,
        description: "只传要改的符号写法。空字符串清除对应偏好。" },
      ...change,
    },
    required: [],
  },
  formula_mode: {
    properties: {
      documentId: { type: "string", description: "思源文档 ID。只传此 ID 时设置整篇笔记。" },
      blockId: { type: "string", description: "指定块公式 ID 时只调整这条公式。" },
      mode: { type: "string", enum: ["follow", "typst", "katex"] },
      ...change,
    },
    required: [],
  },
};

class Refusal extends Error {}
function check(ok: unknown, reason = "invalid-arguments"): asserts ok {
  if (!ok) throw new Refusal(reason);
}

function record(value: unknown): value is Args {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function digest(value: unknown) {
  const text = JSON.stringify(value);
  const units = new Uint16Array(text.length);
  for (let i = 0; i < text.length; ++i) units[i] = text.charCodeAt(i);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", units.buffer));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

function checkRevision(args: Args, revision: string) {
  if (args.apply || args.revision !== undefined) check(args.revision === revision, "stale");
}

// Goja need not expose Blob or TextEncoder. Match the editor's UTF-8 byte limit.
function checkSize(text: string) {
  let size = 0;
  for (const char of text) {
    const point = char.codePointAt(0)!;
    size += point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4;
    check(size <= privateSettingsMaxBytes, "over-budget");
  }
}

function visible(raw: Args) {
  return {
    mode: raw.mode === "typst-first" ? "typst-first" : "katex-first",
    lightMath: raw.lightMath === "on" ? "on" : "off",
    assetSource: record(raw.assets) && raw.assets.source === "jsdelivr" ? "jsdelivr" : "direct",
    usage: preferences(raw.usage),
  };
}

async function settings(host: FormulaHost, args: Args, sending: () => void) {
  check(host.readSettings, "read-failed");
  const original = await host.readSettings();
  if (original !== null) checkSize(original);
  const raw: unknown = original === null ? {} : JSON.parse(original);
  check(record(raw), "invalid-settings");
  const revision = await digest(["formula_settings", original]);
  const current = visible(raw);
  const editing = args.mode !== undefined || args.lightMath !== undefined || args.assetSource !== undefined || args.usage !== undefined;
  check(!args.apply || editing);
  checkRevision(args, revision);
  if (args.mode !== undefined) {
    check(args.mode === "typst-first" || args.mode === "katex-first");
    raw.mode = args.mode;
  }
  if (args.lightMath !== undefined) {
    check(args.lightMath === "on" || args.lightMath === "off");
    raw.lightMath = args.lightMath;
  }
  if (args.assetSource !== undefined) {
    check(args.assetSource === "direct" || args.assetSource === "jsdelivr");
    const assets = raw.assets === undefined ? {} : raw.assets;
    check(record(assets), "invalid-settings");
    assets.source = args.assetSource;
    raw.assets = assets;
  }
  if (args.usage !== undefined) {
    check(record(args.usage) && Object.keys(args.usage).length > 0);
    const usage = raw.usage === undefined ? {} : raw.usage;
    check(record(usage), "invalid-settings");
    for (const [key, value] of Object.entries(args.usage)) {
      const pair = pairs.find(([name]) => name === key);
      check(pair && (value === "" || value === key || value === pair[1]));
      if (value === "") delete usage[key];
      else usage[key] = value;
    }
    raw.usage = usage;
  }
  const next = visible(raw);
  const changed = JSON.stringify(current) !== JSON.stringify(next);
  const text = JSON.stringify(raw);
  checkSize(text);
  if (args.apply && changed) {
    check(host.writeSettings, "write-unavailable");
    check(await host.readSettings() === original, "stale");
    sending();
    await host.writeSettings(text);
    check(await host.readSettings() === text, "unconfirmed");
    if (current.mode !== next.mode) host.modeChanged?.(next.mode);
  }
  return { ok: true, applied: Boolean(args.apply), current, next, reloadRequired: changed,
    revision: args.apply && changed ? await digest(["formula_settings", text]) : revision };
}

const validId = /^\d{14}-[a-z0-9]{7}$/;
function id(value: unknown) {
  check(typeof value === "string" && validId.test(value));
  return value;
}

async function readTarget(host: FormulaHost, documentId: string, blockId: string | undefined) {
  const tree = await host.tree(documentId);
  const { globalMode } = await host.settings();
  const snapshot = parseSnapshot(tree, documentId, globalMode);
  const owner = blockId ? snapshot.owners.get(blockId) : tree;
  check(record(owner) && (!blockId || owner.Type === "NodeMathBlock"), "block-only");
  const attrs = (owner.Properties ?? {}) as Record<string, string>;
  const mode = readDocumentMode(attrs);
  const row = blockId ? snapshot.rows.find(item => item.blockId === blockId) : undefined;
  const current = { ...mode, engine: row?.engine ?? snapshot.documentEngine, reason: row?.reason ?? snapshot.documentReason };
  const revision = await digest(["formula_mode", documentId, blockId, globalMode, current,
    attrs[documentModeAttributes.typst], attrs[documentModeAttributes.katex], row ?? snapshot.rows]);
  const preview = (target: DocumentMode) => {
    if (blockId) {
      const explicit = row?.reason === "t-prefix" || row?.reason === "raw-prefix";
      return { mode: target, conflict: false,
        engine: explicit ? current.engine : target === "follow" ? snapshot.documentEngine : target,
        reason: explicit ? current.reason : target === "follow" ? snapshot.documentReason : "block-attribute" };
    }
    // A leading legacy marker can take effect when the document override is cleared.
    const properties = { ...attrs };
    delete properties[documentModeAttributes.typst];
    delete properties[documentModeAttributes.katex];
    if (target !== "follow") properties[documentModeAttributes[target]] = "1";
    const projected = parseSnapshot({ ...owner, Properties: properties }, documentId, globalMode);
    return { mode: target, conflict: false, engine: projected.documentEngine, reason: projected.documentReason };
  };
  return { revision, current, preview };
}

async function mode(host: FormulaHost, args: Args, sending: () => void) {
  const blockId = args.blockId === undefined ? undefined : id(args.blockId);
  const documentId = args.documentId !== undefined ? id(args.documentId) : blockId && id(await host.root(blockId));
  check(documentId && (!args.apply || args.mode !== undefined));
  // Keep the runtime allowlist below. With strictNullChecks off, the undefined
  // branch prevents TypeScript from narrowing an unknown value to this union.
  const target = args.mode as DocumentMode | undefined;
  check(target === undefined || target === "follow" || target === "typst" || target === "katex");
  const { revision, current, preview } = await readTarget(host, documentId, blockId);
  checkRevision(args, revision);
  const next = target === undefined ? current : preview(target);
  let confirmed = revision;
  if (args.apply && target !== undefined) {
    const targetId = blockId ?? documentId;
    const adapter = createDocumentModeHost(async (path, body) => {
      if (path === "/api/attr/setBlockAttrs") {
        check(await host.root(targetId) === documentId, "stale");
        check((await readTarget(host, documentId, blockId)).revision === revision, "stale");
        sending();
      }
      return { code: 0, data: await host.post(path, body) };
    });
    const live = await adapter.readMode(targetId);
    check(live.mode === current.mode && live.conflict === current.conflict, "stale");
    await adapter.applyMode(targetId, target);
    const after = await readTarget(host, documentId, blockId);
    check(after.current.mode === target && !after.current.conflict && after.current.engine === next.engine, "stale");
    confirmed = after.revision;
  }
  return { ok: true, applied: Boolean(args.apply), documentId, blockId, current, next, revision: confirmed };
}

export function createSettingsTools(host: FormulaHost) {
  let busy = false;
  return async (tool: keyof typeof settingsSchemas, args: Args) => {
    let sent = false, locked = false;
    const sending = () => { sent = true; };
    try {
      check(record(args) && Object.keys(args).every(key =>
        Object.prototype.hasOwnProperty.call(settingsSchemas[tool].properties, key)));
      check(args.apply === undefined || typeof args.apply === "boolean");
      if (args.apply) {
        check(!busy, "busy");
        busy = locked = true;
      }
      return tool === "formula_settings" ? await settings(host, args, sending) : await mode(host, args, sending);
    } catch (error) {
      return { ok: false, error: sent ? "unconfirmed" : error instanceof Refusal ? error.message : "read-failed" };
    } finally {
      if (locked) busy = false;
    }
  };
}

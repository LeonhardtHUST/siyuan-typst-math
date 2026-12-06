/**
 * 公式渲染表面与文档模式的上下文解析。
 *
 * patched 宿主的 mathRender 会把 surface/docMode/rootID/docAttributes 透传给
 * registry 渲染器；旧补丁只有 element 等字段。本模块只做只读推断，旧上下文
 * （字段全缺）会退回当前的 closest(".protyle-wysiwyg") 语义。
 */

export const renderSurfaceNames = [
  "editor",
  "editor-readonly",
  "doc-title",
  "table-cell",
  "ai-message",
  "popover",
  "preview",
  "mindmap",
  "export-bake",
  "export-image",
  "export-window",
  "unknown",
] as const;

export type RenderSurface = (typeof renderSurfaceNames)[number];

export const renderDocModeNames = ["editable", "readonly", "preview", "detached"] as const;

export type RenderDocMode = (typeof renderDocModeNames)[number];

export type RenderEngine = "katex" | "typst";

export type RenderContextFields = {
  readonly surface?: unknown;
  readonly docMode?: unknown;
  readonly docAttributes?: unknown;
  readonly maxWidth?: unknown;
  readonly signal?: unknown;
  readonly rootID?: unknown;
};

const editableRenderSurfaces: ReadonlySet<RenderSurface> = new Set<RenderSurface>([
  "editor",
  "doc-title",
  "table-cell",
]);

const detachedRenderSurfaces: ReadonlySet<RenderSurface> = new Set<RenderSurface>([
  "export-bake",
  "export-image",
  "export-window",
]);

export function normalizeRenderSurface(value: unknown): RenderSurface | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return (renderSurfaceNames as readonly string[]).includes(normalized)
    ? (normalized as RenderSurface)
    : null;
}

export function normalizeRenderDocMode(value: unknown): RenderDocMode | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return (renderDocModeNames as readonly string[]).includes(normalized)
    ? (normalized as RenderDocMode)
    : null;
}

function attributeOf(element: ElementLike, name: string): string | null {
  if (typeof element.getAttribute !== "function") {
    return null;
  }
  return element.getAttribute(name);
}

function classTokens(element: ElementLike): readonly string[] {
  const raw = attributeOf(element, "class") ?? "";
  return raw.split(/\s+/).filter((token) => token.length > 0);
}

type ElementLike = {
  readonly tagName?: string;
  readonly parentElement?: ElementLike | null;
  readonly isConnected?: boolean;
  readonly children?: ArrayLike<ElementLike>;
  getAttribute?(name: string): string | null;
};

function closestAncestor(
  element: ElementLike,
  predicate: (candidate: ElementLike) => boolean,
): ElementLike | null {
  let candidate: ElementLike | null = element;
  // 防御异常节点，最多上溯 64 层，避免循环父链把页面卡住。
  for (let depth = 0; candidate !== null && depth < 64; depth += 1) {
    if (predicate(candidate)) {
      return candidate;
    }
    candidate = candidate.parentElement ?? null;
  }
  return null;
}

function hasClass(candidate: ElementLike, token: string): boolean {
  return classTokens(candidate).includes(token);
}

function hasClassPrefix(candidate: ElementLike, prefix: string): boolean {
  return classTokens(candidate).some((token) => token.startsWith(prefix));
}

export function inferRenderSurface(element: ElementLike): RenderSurface {
  if (closestAncestor(element, (candidate) => hasClass(candidate, "block__popover") || hasClass(candidate, "block__panel")) !== null) {
    return "popover";
  }
  if (closestAncestor(element, (candidate) => hasClassPrefix(candidate, "document-title")) !== null) {
    return "doc-title";
  }
  if (
    closestAncestor(
      element,
      (candidate) =>
        hasClass(candidate, "table__cell-rich") ||
        ((candidate.tagName ?? "").toUpperCase() === "TD" &&
          attributeOf(candidate, "data-table-cell-rich") !== null),
    ) !== null
  ) {
    return "table-cell";
  }
  if (closestAncestor(element, (candidate) => hasClass(candidate, "agent-chat")) !== null) {
    return "ai-message";
  }
  if (closestAncestor(element, (candidate) => hasClass(candidate, "mindmap-view")) !== null) {
    return "mindmap";
  }
  if (element.isConnected === false) {
    return "export-bake";
  }
  const wysiwyg = closestAncestor(element, (candidate) => hasClass(candidate, "protyle-wysiwyg"));
  if (wysiwyg !== null) {
    if (attributeOf(wysiwyg, "data-readonly") === "true") {
      return "editor-readonly";
    }
    return "editor";
  }
  if (closestAncestor(element, (candidate) => hasClass(candidate, "protyle")) !== null) {
    return "editor";
  }
  return "unknown";
}

export function resolveRenderSurface(
  context: RenderContextFields | null | undefined,
  element: ElementLike,
): RenderSurface {
  return normalizeRenderSurface(context?.surface) ?? inferRenderSurface(element);
}

export function resolveRenderDocMode(
  context: RenderContextFields | null | undefined,
  element: ElementLike,
  surface: RenderSurface,
): RenderDocMode {
  const explicit = normalizeRenderDocMode(context?.docMode);
  if (explicit !== null) {
    return explicit;
  }
  if (isDetachedRenderSurface(surface)) {
    return "detached";
  }
  if (surface === "preview") {
    return "preview";
  }
  if (surface === "editor-readonly") {
    return "readonly";
  }
  if (element.isConnected === false) {
    return "detached";
  }
  const wysiwyg = closestAncestor(element, (candidate) => hasClass(candidate, "protyle-wysiwyg"));
  if (wysiwyg !== null && attributeOf(wysiwyg, "data-readonly") === "true") {
    return "readonly";
  }
  return "editable";
}

export function isEditableRenderSurface(surface: RenderSurface): boolean {
  return editableRenderSurfaces.has(surface);
}

/**
 * Agent/AI 的 assistant 消息使用 `b3-typography` 容器（没有 Protyle 实例）。
 * 契约 B9：插件不认领该表面的公式，避免伪造可见性；用户消息是只读 protyle，
 * 由宿主显式给出 surface，不在这里“纠正”。
 */
export function hasAssistantTypographyAncestor(element: ElementLike): boolean {
  return closestAncestor(element, (candidate) => hasClass(candidate, "b3-typography")) !== null;
}

/** Only the patched host's in-page preview, not an arbitrary typography or export container. */
export function nativePreviewContentOf<T extends ElementLike>(
  element: T,
  context: RenderContextFields | null | undefined,
): T | null {
  if (context?.surface !== "preview" || context.docMode !== "preview" ||
      typeof context.rootID !== "string" || context.rootID.length === 0 || !element.isConnected) return null;
  const typography = closestAncestor(element, (node) => hasClass(node, "b3-typography"));
  const pane = typography?.parentElement;
  const owner = pane?.parentElement;
  // Frozen SiYuan builds .protyle > .protyle-preview > .b3-typography. Both are
  // direct children; nested typography and closed or superseded panes are not eligible.
  if (typography?.isConnected !== true || pane?.isConnected !== true || owner?.isConnected !== true ||
      !hasClass(pane, "protyle-preview") || hasClass(pane, "fn__none") || !hasClass(owner, "protyle") ||
      attributeOf(owner, "data-node-id") !== context.rootID ||
      Array.from(owner.children ?? []).find((node) => hasClass(node, "protyle-preview")) !== pane ||
      Array.from(pane.children ?? []).find((node) => hasClass(node, "b3-typography")) !== typography ||
      closestAncestor(element, (node) => hasClass(node, "agent-chat") || hasClassPrefix(node, "agent-chat__")) !== null ||
      closestAncestor(element, (node) => hasClass(node, "protyle")) !== owner) return null;
  return typography as T;
}

/** A host query result is a projection even when the outer editor is editable.
 * Stop at a nested Protyle so an independently mounted editor is not a result. */
export function queryEmbedResultOf(element: ElementLike): ElementLike | null {
  const boundary = closestAncestor(element, (node) => hasClass(node, "protyle") ||
    (hasClass(node, "protyle-wysiwyg__embed") && node.parentElement != null &&
      attributeOf(node.parentElement, "data-type") === "NodeBlockQueryEmbed"));
  return boundary !== null && !hasClass(boundary, "protyle") ? boundary : null;
}

/** Require the existing preview context to match the nearest source wrapper.
 * Neither a raw DOM id nor a legacy registry context proves document ownership. */
export function queryEmbedSourceRoot(result: ElementLike, context: RenderContextFields | null | undefined): string | null {
  const id = attributeOf(result, "data-root-id");
  return result.isConnected === true && id !== null && /^[0-9]{14}-[a-z0-9]{7}$/.test(id) &&
    context?.surface === "preview" && context.docMode === "preview" && context.rootID === id ? id : null;
}

export function isDetachedRenderSurface(surface: RenderSurface): boolean {
  return detachedRenderSurfaces.has(surface);
}

export function readDocAttribute(attributes: unknown, name: string): string | null {
  if (attributes === null || attributes === undefined || typeof attributes !== "object" || Array.isArray(attributes)) {
    return null;
  }
  const record = attributes as Record<string, unknown>;
  const keys = [name];
  if (name.startsWith("custom-")) {
    keys.push(name.slice("custom-".length));
  } else {
    keys.push(`custom-${name}`);
  }
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      continue;
    }
    const value = record[key];
    if (typeof value === "string") {
      return value;
    }
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
  }
  return null;
}

export function isDocAttributeOn(attributes: unknown, name: string): boolean {
  const value = readDocAttribute(attributes, name);
  return value !== null && value !== "0" && value !== "false";
}

/**
 * 文档 IAL 快照里的引擎覆盖：custom-katexmath 优先于 custom-typstmath，
 * 与现有同步读取顺序保持一致；没有覆盖时返回 null，由 DOM 标记/全局档位决定。
 */
export function docEngineFromAttributes(attributes: unknown): RenderEngine | null {
  if (isDocAttributeOn(attributes, "custom-katexmath")) {
    return "katex";
  }
  if (isDocAttributeOn(attributes, "custom-typstmath")) {
    return "typst";
  }
  return null;
}

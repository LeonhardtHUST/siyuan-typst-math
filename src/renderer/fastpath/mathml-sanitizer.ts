/**
 * OPT-FP-01 · 契约 C（`docs/engineering/OPT/ARCHITECTURE-FREEZE.md` §7）：
 * MathML 净化 profile —— 与 `src/renderer/svg-sanitizer.ts`、以及
 * `src/features/formula-export/export-mathml.ts` 的 `safeExportMathMl` **各自独立**。
 *
 * 独立实现的原因（冻结契约 §7 与 SA-06 `R-04`/`B-05`）：
 * - `svg-sanitizer.ts` 的白名单与命名空间判定是 SVG 专属，混用会整棵丢弃 MathML；
 * - `safeExportMathMl` 抛 `FormulaExportFailure`、用 HTML 解析、零测试引用，
 *   不能直接当渲染期净化器复用（且本模块**不得** import 该文件）。
 *
 * 模型沿用「预检 → 逐节点白名单 → 预算 → 序列化 → 序列化后复检」，
 * 但安全性质来自**重建式序列化**：所有输出字符都由本模块按白名单重新生成
 * （元素名来自闭集、属性名来自闭集、文本与属性值全部转义），因此不依赖上游解析器
 * 是否「看起来安全」——任何未在白名单内的元素/属性只会被丢弃或让整份输入失败。
 *
 * 断言清单对应 SA-06 的 NM-01…NM-16（测试用例名带编号，见
 * `tests/renderer/fastpath/mathml-sanitizer.test.mjs`）：
 * - NM-01 根唯一且命名空间正确（`collectMathRoots` + 命名空间硬门）；
 * - NM-02/03 元素与属性闭集（重建时按闭集输出，越界即丢弃并计数）；
 * - NM-04 事件属性双重拒绝（解析前文本预检 + 重建时白名单）；
 * - NM-05 DTD/实体/PI/XML 声明一律拒绝；
 * - NM-06 解析器：本实现用**惰性 template**（HTML 解析，MathML 由 HTML 解析器
 *   foreign content 规则放进 MathML 命名空间）。这是对审计「用 XML 解析」条目的
 *   有意偏离，理由与残余风险见 `docs/engineering/OPT/reports/FASTPATH-SEMANTICS.md`：
 *   Typlet 的输出带一个 HTML 外层 `<span class="typlet">`，且 `<math>` 没有
 *   `xmlns` 声明 —— 纯 XML 解析会把 `math` 放进 null 命名空间并直接判失败。
 *   由于输出是**重建**的、且序列化后还要再解析复检（NM-12），安全性不依赖解析器类型。
 * - NM-07 `annotation` 仅文本 + 仅允许 `application/x-typst` / `application/x-tex`；
 * - NM-08 `semantics` 只保留第一个 presentation 子节点 + 允许的 annotation；
 * - NM-09 无外部资源（不允许 `href`/`src`/`xlink:*` 等 URL 属性）；
 * - NM-10 无 `<style>`、无内联 `style`；
 * - NM-11 预算：输入 256,000 字符 / 10,000 节点 / 深度 80 / 单元素 32 属性 /
 *   属性值 256 字符 / 输出 1,048,576 字符，超限 fail-closed；
 * - NM-12 序列化后重新解析并复检白名单；
 * - NM-13/14/15 属挂载路径（本模块不接线，只导出独立、版本化的标记名与 profile 版本）；
 * - NM-16 属导出路径（本模块不参与导出）。
 *
 * 本模块不碰 DOM 之外的东西：不写 `window`、不 fetch、不 eval；`sanitizeMathMlFragment`
 * 需要一个 `document` 样对象（Node 单测里无 DOM 时只能跑无 DOM 的
 * `assertMathMlSafeText`，见测试的 skip 说明）。
 */

export const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";

/** profile 版本：升级 profile 时必须 bump（配合 NM-14 的「旧信任标记必须失效」）。 */
export const mathMlSanitizeProfileVersion = "fastpath-mathml-v1";

/**
 * 预留的「已净化」信任标记（NM-14）。挂载路径若要用短路，必须用这个**独立**属性名
 * 并把 `mathMlSanitizeProfileVersion` 编进标记值；不得复用 SVG 的
 * `data-typst-sanitized`。本模块不写 DOM，故只导出常量。
 */
export const mathMlSanitizeMarkerAttribute = "data-typst-mathml-sanitize";

/** 输入上限（架构冻结 §7 / 任务书）。 */
export const MATHML_MAX_INPUT_CHARS = 256_000;
/** 节点上限（元素 + 文本）。 */
export const MATHML_MAX_NODES = 10_000;
/** 深度上限（根为 0）。 */
export const MATHML_MAX_DEPTH = 80;
/** 单元素属性数上限。 */
export const MATHML_MAX_ATTRIBUTES_PER_ELEMENT = 32;
/** 单个属性值长度上限。 */
export const MATHML_MAX_ATTRIBUTE_VALUE_CHARS = 256;
/** 输出字符上限（输入 256k 经转义最多膨胀数倍，这里给一个仍然有界的预算）。 */
export const MATHML_MAX_OUTPUT_CHARS = 1_048_576;

/** 元素闭集（`<math>` 根 + MathML presentation 元素；与架构冻结 §7 逐项一致）。 */
export const mathMlAllowedElements: readonly string[] = Object.freeze(
  (
    "math semantics annotation mrow mi mn mo mtext mspace mfrac msqrt mroot mstyle menclose " +
    "mover munder munderover msup msub msubsup mmultiscripts mprescripts none mtable mtr mtd " +
    "mpadded mphantom"
  ).split(" "),
);

/**
 * 属性闭集：只允许 presentation 类属性。
 *
 * 刻意**不含** `style` / `id` / `name` / `class` / `href` / `xlink:*` / `on*`；
 * `encoding` 只在 `<annotation>` 上按允许值单独输出，`xmlns` 只由本模块给根加。
 */
export const mathMlAllowedAttributes: readonly string[] = Object.freeze(
  (
    "display mathvariant mathsize mathcolor mathbackground scriptlevel displaystyle stretchy " +
    "symmetric largeop movablelimits form separator fence accent accentunder lspace rspace " +
    "minsize maxsize width height depth linethickness bevelled columnalign rowalign " +
    "columnspacing rowspacing columnlines rowlines framespacing frame equalrows equalcolumns " +
    "columnspan rowspan align voffset notation"
  ).split(" "),
);

/** `<annotation encoding>` 的允许值（架构冻结 §7：x-typst 与 x-tex）。 */
export const mathMlAllowedAnnotationEncodings: readonly string[] = Object.freeze([
  "application/x-typst",
  "application/x-tex",
]);

const allowedElementSet: ReadonlySet<string> = new Set(mathMlAllowedElements);
const allowedAttributeSet: ReadonlySet<string> = new Set(mathMlAllowedAttributes);
const allowedEncodingSet: ReadonlySet<string> = new Set(mathMlAllowedAnnotationEncodings);

/** 属性值字符集：与 `safeExportMathMl` 同口径（不放宽），并额外拒绝 `url(`/`var(`。 */
const safeAttributeValuePattern = /^[A-Za-z0-9#.,%+_() -]{1,256}$/;

/** 必须在**解析前**整份拒绝的元素（活动内容 / HTML 集成点 / 命名空间混淆来源）。 */
const forbiddenElements: ReadonlySet<string> = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "foreignobject",
  "annotation-xml",
  "maction",
  "template",
  "base",
  "link",
  "meta",
  "form",
  "input",
  "textarea",
  "select",
  "button",
  "param",
  "applet",
  "frame",
  "frameset",
  "handler",
  "listener",
  "set",
  "animate",
  "animatemotion",
  "animatetransform",
  "use",
  "image",
  "feimage",
  "svg",
  "audio",
  "video",
  "source",
  "track",
  "canvas",
  "noscript",
]);

/** 必须在解析前整份拒绝的属性名（URL / 内联样式 / DOM clobbering）。 */
const forbiddenAttributeNames: ReadonlySet<string> = new Set([
  "href",
  "src",
  "srcdoc",
  "style",
  "id",
  "name",
  "action",
  "formaction",
  "background",
  "poster",
  "dynsrc",
  "lowsrc",
  "data",
  "codebase",
  "xmlns:xlink",
]);

export type MathMlSanitizeErrorCode =
  | "no-document"
  | "malformed-markup"
  | "input-too-large"
  | "markup-declaration-forbidden"
  | "processing-instruction-forbidden"
  | "active-content-forbidden"
  | "annotation-xml-forbidden"
  | "event-handler-forbidden"
  | "url-attribute-forbidden"
  | "dom-clobbering-forbidden"
  | "attribute-budget-exceeded"
  | "node-budget-exceeded"
  | "depth-budget-exceeded"
  | "output-budget-exceeded"
  | "math-root-missing"
  | "math-root-not-unique"
  | "namespace-mismatch"
  | "reparse-verification-failed";

/**
 * 净化失败。`code` 是稳定标识（测试与遥测按它断言），`detail` 是供人看的原因。
 * 所有失败都是 fail-closed：没有「部分净化后返回」的分支。
 */
export class MathMlSanitizeError extends Error {
  // 字段声明带初值是为了让 `node --experimental-strip-types` 下的擦除保持可运行：
  // 初值随后被构造函数覆盖，`readonly` 仍由类型系统保证。
  readonly code: MathMlSanitizeErrorCode = "malformed-markup";
  readonly detail: string = "";
  constructor(code: MathMlSanitizeErrorCode, detail: string) {
    super(`mathml-sanitize:${code}: ${detail}`);
    this.name = "MathMlSanitizeError";
    this.code = code;
    this.detail = detail;
  }
}

/** 最小 DOM 形状：只需要「惰性 template」这一条解析路径（NM-06 的偏离已在文件头说明）。 */
export type MathMlDocumentLike = {
  createElement(tagName: string): MathMlContainerLike;
};

export type MathMlContainerLike = {
  innerHTML: string;
  content?: MathMlNodeLike | null;
  readonly childNodes?: ArrayLike<MathMlNodeLike> | null;
};

export type MathMlAttributeListLike = {
  readonly length: number;
  item?(index: number): MathMlAttributeLike | null;
  readonly [index: number]: MathMlAttributeLike | undefined;
};

export type MathMlAttributeLike = {
  readonly name?: string;
  readonly localName?: string | null;
  readonly value?: string;
  readonly namespaceURI?: string | null;
};

export type MathMlNodeLike = {
  readonly nodeType: number;
  readonly nodeValue?: string | null;
  readonly localName?: string | null;
  readonly namespaceURI?: string | null;
  readonly childNodes?: ArrayLike<MathMlNodeLike> | null;
  readonly attributes?: MathMlAttributeListLike | null;
};

export type MathMlSanitizeResult = {
  readonly profileVersion: string;
  /** 唯一的 `<math>` 根序列化结果（不含 Typlet 的 HTML 外层包装）。 */
  readonly markup: string;
  readonly elements: number;
  readonly textNodes: number;
  readonly removedElements: number;
  readonly removedAttributes: number;
  readonly maxDepth: number;
};

type MutableStats = {
  nodes: number;
  elements: number;
  textNodes: number;
  removedElements: number;
  removedAttributes: number;
  maxDepth: number;
};

type ScannedAttribute = { readonly name: string; readonly value: string };
type ScannedTag = {
  readonly name: string;
  readonly closing: boolean;
  readonly selfClosing: boolean;
  readonly attributes: readonly ScannedAttribute[];
};

const whitespacePattern = /\s/;

function isWhitespaceCharacter(char: string | undefined): boolean {
  return char !== undefined && whitespacePattern.test(char);
}

function escapeXmlText(text: string): string {
  return text.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "\"":
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

/**
 * 无 DOM 前置检查（可在任何运行环境调用，`sanitizeMathMlFragment` 第一步就是它）。
 *
 * 只做**文本级**判定，不试图「证明安全」：真正保证来自后续的重建式序列化。
 * 但它必须在浏览器解析器看到输入之前拦掉 DTD/实体/PI/活动内容/URL 属性，
 * 因为解析本身就可能触发外部实体或把 `on*` 属性带进活 DOM（NM-04 的双重防线）。
 */
export function assertMathMlSafeText(markup: string): void {
  if (typeof markup !== "string") {
    throw new MathMlSanitizeError("malformed-markup", "markup is not a string");
  }
  if (markup.length === 0) {
    throw new MathMlSanitizeError("malformed-markup", "markup is empty");
  }
  if (markup.length > MATHML_MAX_INPUT_CHARS) {
    throw new MathMlSanitizeError(
      "input-too-large",
      `${markup.length} chars exceeds ${MATHML_MAX_INPUT_CHARS}`,
    );
  }
  // NM-05：DTD / 实体声明 / CDATA / 处理指令一律拒绝（含 <?xml-stylesheet）。
  if (/<!\s*(?:doctype|entity)/i.test(markup)) {
    throw new MathMlSanitizeError("markup-declaration-forbidden", "DOCTYPE/ENTITY declaration is forbidden");
  }
  if (/<!\[CDATA\[/i.test(markup)) {
    throw new MathMlSanitizeError("markup-declaration-forbidden", "CDATA section is forbidden");
  }
  if (/<\?/.test(markup)) {
    throw new MathMlSanitizeError("processing-instruction-forbidden", "processing instruction is forbidden");
  }
  // NM-09/NM-04：脚本协议与 HTML 集成点整份拒绝。
  if (/javascript:/i.test(markup)) {
    throw new MathMlSanitizeError("active-content-forbidden", "javascript: scheme is forbidden");
  }
  // annotation-xml 是 MathML 的 HTML 集成点，**显式**拒绝而不是「按未知元素丢弃」。
  if (/annotation-xml/i.test(markup)) {
    throw new MathMlSanitizeError("annotation-xml-forbidden", "annotation-xml is forbidden");
  }

  scanMathMlMarkup(markup, (tag) => {
    const name = tag.name.toLowerCase();
    if (forbiddenElements.has(name)) {
      throw new MathMlSanitizeError("active-content-forbidden", `element <${name}> is forbidden`);
    }
    if (tag.closing) return;
    if (tag.attributes.length > MATHML_MAX_ATTRIBUTES_PER_ELEMENT) {
      throw new MathMlSanitizeError(
        "attribute-budget-exceeded",
        `<${name}> carries ${tag.attributes.length} attributes (max ${MATHML_MAX_ATTRIBUTES_PER_ELEMENT})`,
      );
    }
    for (const attribute of tag.attributes) {
      const attributeName = attribute.name.toLowerCase();
      if (/^on[a-z]+$/.test(attributeName)) {
        throw new MathMlSanitizeError("event-handler-forbidden", `event handler attribute "${attributeName}"`);
      }
      if (attributeName.startsWith("xlink:") || attributeName === "href") {
        throw new MathMlSanitizeError("url-attribute-forbidden", `URL attribute "${attributeName}"`);
      }
      if (attributeName === "style") {
        throw new MathMlSanitizeError("active-content-forbidden", "inline style attribute is forbidden");
      }
      if (attributeName === "id" || attributeName === "name") {
        throw new MathMlSanitizeError("dom-clobbering-forbidden", `attribute "${attributeName}"`);
      }
      if (forbiddenAttributeNames.has(attributeName)) {
        throw new MathMlSanitizeError("url-attribute-forbidden", `attribute "${attributeName}"`);
      }
      if (attribute.value.length > MATHML_MAX_ATTRIBUTE_VALUE_CHARS) {
        throw new MathMlSanitizeError(
          "attribute-budget-exceeded",
          `attribute "${attributeName}" value is ${attribute.value.length} chars`,
        );
      }
      if (/\b(?:url|var)\s*\(/i.test(attribute.value)) {
        throw new MathMlSanitizeError("url-attribute-forbidden", `attribute "${attributeName}" contains url(/var(`);
      }
      if (/javascript:/i.test(attribute.value)) {
        throw new MathMlSanitizeError("active-content-forbidden", `attribute "${attributeName}" contains javascript:`);
      }
    }
  });
}

/**
 * 极简标记扫描器：只够做「预检」与「序列化后复检」用。
 *
 * 它不是 HTML/XML 解析器，也**不**试图复刻解析器语义：只把 `<...>` 区间切成
 * 元素名 + 属性名 + 属性值，供上面的 deny 判定使用。无法成形的标记（未闭合的标签、
 * 带 `<` 的裸文本）一律抛 `malformed-markup` —— 合法 MathML 输出里不可能出现裸 `<`。
 */
function scanMathMlMarkup(markup: string, visit: (tag: ScannedTag) => void): void {
  const length = markup.length;
  let index = 0;
  while (index < length) {
    if (markup[index] !== "<") {
      index += 1;
      continue;
    }
    if (markup.startsWith("<!", index) || markup.startsWith("<?", index)) {
      // 声明/PI/注释：交由调用方的正则先拦；这里兜底。
      throw new MathMlSanitizeError("markup-declaration-forbidden", `markup declaration at offset ${index}`);
    }
    let cursor = index + 1;
    let closing = false;
    if (markup[cursor] === "/") {
      closing = true;
      cursor += 1;
    }
    const nameMatch = /^[A-Za-z][A-Za-z0-9:._-]*/.exec(markup.slice(cursor, cursor + 128));
    if (nameMatch === null) {
      throw new MathMlSanitizeError("malformed-markup", `expected a tag name at offset ${index}`);
    }
    const name = nameMatch[0];
    cursor += name.length;
    if (closing) {
      while (cursor < length && isWhitespaceCharacter(markup[cursor])) cursor += 1;
      if (markup[cursor] !== ">") {
        throw new MathMlSanitizeError("malformed-markup", `malformed closing tag </${name}>`);
      }
      visit({ name, closing, selfClosing: false, attributes: [] });
      index = cursor + 1;
      continue;
    }
    const attributes: ScannedAttribute[] = [];
    let selfClosing = false;
    let closed = false;
    while (cursor < length) {
      while (cursor < length && isWhitespaceCharacter(markup[cursor])) cursor += 1;
      if (cursor >= length) break;
      if (markup[cursor] === ">") {
        cursor += 1;
        closed = true;
        break;
      }
      if (markup[cursor] === "/" && markup[cursor + 1] === ">") {
        cursor += 2;
        selfClosing = true;
        closed = true;
        break;
      }
      const attributeNameMatch = /^[^\s=/>]+/.exec(markup.slice(cursor, cursor + 256));
      if (attributeNameMatch === null) {
        throw new MathMlSanitizeError("malformed-markup", `malformed attribute in <${name}>`);
      }
      const attributeName = attributeNameMatch[0];
      cursor += attributeName.length;
      while (cursor < length && isWhitespaceCharacter(markup[cursor])) cursor += 1;
      let value = "";
      if (markup[cursor] === "=") {
        cursor += 1;
        while (cursor < length && isWhitespaceCharacter(markup[cursor])) cursor += 1;
        const quote = markup[cursor];
        if (quote === "\"" || quote === "'") {
          const end = markup.indexOf(quote, cursor + 1);
          if (end < 0) {
            throw new MathMlSanitizeError("malformed-markup", `unterminated attribute value in <${name}>`);
          }
          value = markup.slice(cursor + 1, end);
          cursor = end + 1;
        } else {
          const start = cursor;
          while (cursor < length && !isWhitespaceCharacter(markup[cursor]) && markup[cursor] !== ">") cursor += 1;
          value = markup.slice(start, cursor);
        }
      }
      attributes.push({ name: attributeName, value });
    }
    if (!closed) {
      throw new MathMlSanitizeError("malformed-markup", `unterminated tag <${name}>`);
    }
    visit({ name, closing, selfClosing, attributes });
    index = cursor;
  }
}

function requireDocument(documentLike: MathMlDocumentLike | null | undefined): MathMlDocumentLike {
  if (documentLike === null || documentLike === undefined || typeof documentLike.createElement !== "function") {
    throw new MathMlSanitizeError("no-document", "a document-like object with createElement() is required");
  }
  return documentLike;
}

/**
 * 惰性解析：`template.innerHTML` 只做解析、不插入文档，因此不会加载被丢弃的
 * `href`/`src`，也不会展开 DTD（DTD 已在预检拒绝）。`template.content` 不可用时
 * 退到**游离** `div`（同样不在文档树里）。
 */
function parseInert(documentRef: MathMlDocumentLike, markup: string): MathMlNodeLike {
  const template = documentRef.createElement("template");
  template.innerHTML = markup;
  if (template.content !== null && template.content !== undefined) return template.content;
  const container = documentRef.createElement("div");
  container.innerHTML = markup;
  return container as unknown as MathMlNodeLike;
}

function toArray(nodes: ArrayLike<MathMlNodeLike> | null | undefined): readonly MathMlNodeLike[] {
  if (nodes === null || nodes === undefined) return [];
  const collected: MathMlNodeLike[] = [];
  const length = typeof nodes.length === "number" ? nodes.length : 0;
  for (let index = 0; index < length; index += 1) {
    const node = nodes[index];
    if (node !== undefined && node !== null) collected.push(node);
  }
  return collected;
}

function attributesOf(element: MathMlNodeLike): readonly MathMlAttributeLike[] {
  const attributes = element.attributes;
  if (attributes === null || attributes === undefined) return [];
  const collected: MathMlAttributeLike[] = [];
  const length = typeof attributes.length === "number" ? attributes.length : 0;
  for (let index = 0; index < length; index += 1) {
    const attribute =
      typeof attributes.item === "function" ? attributes.item(index) : (attributes[index] ?? null);
    if (attribute !== undefined && attribute !== null) collected.push(attribute);
  }
  return collected;
}

function attributeNameOf(attribute: MathMlAttributeLike): string {
  const localName = typeof attribute.localName === "string" && attribute.localName.length > 0 ? attribute.localName : attribute.name;
  return typeof localName === "string" ? localName.toLowerCase() : "";
}

function attributeValueOf(attribute: MathMlAttributeLike): string {
  return typeof attribute.value === "string" ? attribute.value : "";
}

function isMathMlElement(node: MathMlNodeLike, localName?: string): boolean {
  if (node.nodeType !== 1 || node.namespaceURI !== MATHML_NAMESPACE) return false;
  if (localName === undefined) return true;
  return node.localName === localName;
}

function chargeNode(stats: MutableStats): void {
  stats.nodes += 1;
  if (stats.nodes > MATHML_MAX_NODES) {
    throw new MathMlSanitizeError("node-budget-exceeded", `more than ${MATHML_MAX_NODES} nodes`);
  }
}

function chargeDepth(depth: number, stats: MutableStats): void {
  if (depth > MATHML_MAX_DEPTH) {
    throw new MathMlSanitizeError("depth-budget-exceeded", `depth ${depth} exceeds ${MATHML_MAX_DEPTH}`);
  }
  if (depth > stats.maxDepth) stats.maxDepth = depth;
}

function chargeOutput(serialized: string): void {
  if (serialized.length > MATHML_MAX_OUTPUT_CHARS) {
    throw new MathMlSanitizeError("output-budget-exceeded", `output ${serialized.length} chars`);
  }
}

/** 找出容器内所有 MathML 命名空间的 `<math>`（不深入已找到的 math，避免重复计数）。 */
function collectMathRoots(container: MathMlNodeLike): readonly MathMlNodeLike[] {
  const roots: MathMlNodeLike[] = [];
  const walk = (node: MathMlNodeLike): void => {
    for (const child of toArray(node.childNodes)) {
      if (child.nodeType === 1) {
        if (isMathMlElement(child, "math")) {
          roots.push(child);
          continue;
        }
        walk(child);
        continue;
      }
      if (child.nodeType === 9 || child.nodeType === 11) walk(child);
    }
  };
  walk(container);
  return roots;
}

function serializeTextNode(node: MathMlNodeLike, stats: MutableStats): string {
  chargeNode(stats);
  stats.textNodes += 1;
  const value = typeof node.nodeValue === "string" ? node.nodeValue : "";
  return escapeXmlText(value);
}

function serializeAttributes(
  element: MathMlNodeLike,
  tag: string,
  stats: MutableStats,
): { readonly encoded: string; readonly annotationEncoding: string | null } {
  const attributes = attributesOf(element);
  if (attributes.length > MATHML_MAX_ATTRIBUTES_PER_ELEMENT) {
    throw new MathMlSanitizeError(
      "attribute-budget-exceeded",
      `<${tag}> carries ${attributes.length} attributes`,
    );
  }
  let encoded = tag === "math" ? ` xmlns="${MATHML_NAMESPACE}"` : "";
  let annotationEncoding: string | null = null;
  for (const attribute of attributes) {
    const name = attributeNameOf(attribute);
    const value = attributeValueOf(attribute);
    if (name === "") {
      stats.removedAttributes += 1;
      continue;
    }
    // 根上的 xmlns 由本模块统一生成，不接受上游自带值（防命名空间混淆）。
    if (name === "xmlns") {
      if (tag !== "math" || value !== MATHML_NAMESPACE) stats.removedAttributes += 1;
      continue;
    }
    // encoding 只在 annotation 上、且只在允许值里出现（NM-07）。
    if (name === "encoding") {
      const normalized = value.trim().toLowerCase();
      if (tag === "annotation" && allowedEncodingSet.has(normalized)) {
        annotationEncoding = normalized;
      } else {
        stats.removedAttributes += 1;
      }
      continue;
    }
    if (!allowedAttributeSet.has(name) || !safeAttributeValuePattern.test(value)) {
      stats.removedAttributes += 1;
      continue;
    }
    if (/\b(?:url|var)\s*\(/i.test(value)) {
      stats.removedAttributes += 1;
      continue;
    }
    encoded += ` ${name}="${escapeXmlText(value)}"`;
    if (encoded.length > MATHML_MAX_OUTPUT_CHARS) chargeOutput(encoded);
  }
  return { encoded, annotationEncoding };
}

function serializeNode(node: MathMlNodeLike, depth: number, stats: MutableStats): string {
  chargeDepth(depth, stats);
  if (node.nodeType === 3) return serializeTextNode(node, stats);
  if (node.nodeType !== 1) {
    // 注释、CDATA 之类：不进入输出，按「被移除的元素」计数（fail-closed 方向）。
    stats.removedElements += 1;
    return "";
  }
  chargeNode(stats);
  const tag = typeof node.localName === "string" ? node.localName : "";
  if (!isMathMlElement(node) || !allowedElementSet.has(tag)) {
    stats.removedElements += 1;
    return "";
  }
  stats.elements += 1;
  const children = toArray(node.childNodes);

  if (tag === "annotation") {
    // NM-07：annotation 只允许纯文本；含任何元素就整棵丢弃（不尝试改写）。
    for (const child of children) {
      if (child.nodeType === 1) {
        stats.removedElements += 1;
        return "";
      }
    }
    const { encoded, annotationEncoding } = serializeAttributes(node, tag, stats);
    const encodingAttribute = annotationEncoding === null ? "" : ` encoding="${annotationEncoding}"`;
    let text = "";
    for (const child of children) {
      if (child.nodeType !== 3) {
        stats.removedElements += 1;
        continue;
      }
      chargeNode(stats);
      stats.textNodes += 1;
      text += typeof child.nodeValue === "string" ? child.nodeValue : "";
    }
    return `<annotation${encoded}${encodingAttribute}>${escapeXmlText(text)}</annotation>`;
  }

  if (tag === "semantics") {
    // NM-08：只保留第一个 presentation 子节点 + 允许的 annotation。
    const { encoded } = serializeAttributes(node, tag, stats);
    let body = "";
    let presentationSeen = false;
    for (const child of children) {
      if (child.nodeType !== 1) {
        if (child.nodeType === 3) chargeNode(stats);
        continue;
      }
      const childTag = typeof child.localName === "string" ? child.localName : "";
      const isAnnotation = childTag === "annotation";
      if (!isAnnotation && presentationSeen) {
        stats.removedElements += 1;
        continue;
      }
      if (!isAnnotation) presentationSeen = true;
      body += serializeNode(child, depth + 1, stats);
    }
    const serialized = `<semantics${encoded}>${body}</semantics>`;
    chargeOutput(serialized);
    return serialized;
  }

  const { encoded } = serializeAttributes(node, tag, stats);
  let body = "";
  for (const child of children) {
    body += serializeNode(child, depth + 1, stats);
    if (body.length > MATHML_MAX_OUTPUT_CHARS) chargeOutput(body);
  }
  const serialized = `<${tag}${encoded}>${body}</${tag}>`;
  chargeOutput(serialized);
  return serialized;
}

/**
 * NM-12：把**序列化结果**再解析一遍并复检白名单。
 *
 * 防的是「序列化器与解析器的差异导致的二次注入」。任何不一致都 fail-closed。
 */
function verifySerializedMarkup(documentRef: MathMlDocumentLike, markup: string): void {
  const container = parseInert(documentRef, markup);
  const roots = collectMathRoots(container);
  if (roots.length !== 1) {
    throw new MathMlSanitizeError(
      "reparse-verification-failed",
      `serialized markup re-parses to ${roots.length} <math> roots`,
    );
  }
  const stats: MutableStats = {
    nodes: 0,
    elements: 0,
    textNodes: 0,
    removedElements: 0,
    removedAttributes: 0,
    maxDepth: 0,
  };
  const verifyNode = (node: MathMlNodeLike, depth: number): void => {
    chargeDepth(depth, stats);
    chargeNode(stats);
    if (node.nodeType === 3) return;
    if (node.nodeType !== 1) {
      throw new MathMlSanitizeError("reparse-verification-failed", `unexpected nodeType ${node.nodeType}`);
    }
    const tag = typeof node.localName === "string" ? node.localName : "";
    if (!isMathMlElement(node) || !allowedElementSet.has(tag)) {
      throw new MathMlSanitizeError("reparse-verification-failed", `element <${tag}> outside the profile`);
    }
    for (const attribute of attributesOf(node)) {
      const name = attributeNameOf(attribute);
      const value = attributeValueOf(attribute);
      if (name === "xmlns") {
        if (tag !== "math" || value !== MATHML_NAMESPACE) {
          throw new MathMlSanitizeError("reparse-verification-failed", "unexpected xmlns");
        }
        continue;
      }
      if (name === "encoding") {
        if (tag !== "annotation" || !allowedEncodingSet.has(value.trim().toLowerCase())) {
          throw new MathMlSanitizeError("reparse-verification-failed", "unexpected annotation encoding");
        }
        continue;
      }
      if (!allowedAttributeSet.has(name) || !safeAttributeValuePattern.test(value)) {
        throw new MathMlSanitizeError("reparse-verification-failed", `attribute "${name}" outside the profile`);
      }
    }
    for (const child of toArray(node.childNodes)) verifyNode(child, depth + 1);
  };
  verifyNode(roots[0] as MathMlNodeLike, 0);
}

/**
 * 净化一个 MathML 片段，返回**重建**后的唯一 `<math>` 根。
 *
 * - 需要 `document` 样对象（NM-06 的解析路径）；无 DOM 环境用
 *   `assertMathMlSafeText` 先行拦截，或整块跳过（本模块不伪造 DOM）。
 * - 上游的 HTML 外层包装（Typlet 的 `<span class="typlet">`）会被丢弃：只输出 math 子树。
 * - 任何预算/声明/白名单硬失败都抛 `MathMlSanitizeError`（fail-closed），绝不返回部分结果。
 */
export function sanitizeMathMlFragment(
  documentLike: MathMlDocumentLike | null | undefined,
  markup: string,
): MathMlSanitizeResult {
  assertMathMlSafeText(markup);
  const documentRef = requireDocument(documentLike);
  const container = parseInert(documentRef, markup);
  const roots = collectMathRoots(container);
  if (roots.length === 0) {
    throw new MathMlSanitizeError("math-root-missing", "no <math> element in MathML namespace");
  }
  if (roots.length > 1) {
    throw new MathMlSanitizeError("math-root-not-unique", `${roots.length} <math> roots`);
  }
  const root = roots[0] as MathMlNodeLike;
  if (!isMathMlElement(root, "math")) {
    throw new MathMlSanitizeError("namespace-mismatch", `root namespace ${String(root.namespaceURI)}`);
  }
  const stats: MutableStats = {
    nodes: 0,
    elements: 0,
    textNodes: 0,
    removedElements: 0,
    removedAttributes: 0,
    maxDepth: 0,
  };
  const serialized = serializeNode(root, 0, stats);
  chargeOutput(serialized);
  verifySerializedMarkup(documentRef, serialized);
  return {
    profileVersion: mathMlSanitizeProfileVersion,
    markup: serialized,
    elements: stats.elements,
    textNodes: stats.textNodes,
    removedElements: stats.removedElements,
    removedAttributes: stats.removedAttributes,
    maxDepth: stats.maxDepth,
  };
}

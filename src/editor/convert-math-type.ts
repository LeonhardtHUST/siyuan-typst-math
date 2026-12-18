import { stripReferencePresentation } from "../features/equation-reference/inline-template.ts";
import { tokenizeMathSource, type MathDialect } from "./math-language.ts";

type Operation = { action: "insert" | "delete" | "update"; id: string; data?: string; previousID?: string };
type Host = {
  disabled?: boolean;
  wysiwyg?: { element?: HTMLElement };
  getInstance?(): { destroyed?: boolean; transaction(forward: Operation[], undo: Operation[]): void };
};
const content = ':scope > [contenteditable="true"]';
const paragraph = '[data-type="NodeParagraph"]';
const clone = (node: HTMLElement) => node.cloneNode(true) as HTMLElement;

export function hasLineComment(source: string, dialect: MathDialect) {
  if (!/[\r\n]/.test(source)) return false;
  return tokenizeMathSource(source, dialect).some(token =>
    token.kind === "comment" && !token.text.startsWith("/*"));
}

export function snapshot(block: HTMLElement) {
  const copy = clone(block);
  stripReferencePresentation(copy);
  copy.removeAttribute("data-editing");
  copy.classList.remove("protyle-wysiwyg--select", "protyle-wysiwyg--select-mode");
  copy.removeAttribute("select-start");
  copy.removeAttribute("select-end");
  copy.querySelectorAll("wbr").forEach(marker => marker.remove());
  return copy.outerHTML;
}

// Do not swallow a heading, list boundary, read-only embed, or another block's metadata.
function mergeable(node: Element | null): node is HTMLElement {
  return !!node?.matches(paragraph) && !!node.querySelector(content) &&
    !node.matches("[name],[alias],[memo],[bookmark],[style],[fold],[data-editing]") &&
    !node.getAttributeNames().some(name => name.startsWith("custom-"));
}

function split(editable: HTMLElement, math: HTMLElement, before: boolean) {
  const range = editable.ownerDocument.createRange();
  range.selectNodeContents(editable);
  if (before) range.setEndBefore(math);
  else range.setStartAfter(math);
  const fragment = range.cloneContents();
  // Native mathRender adds a caret sentinel after terminal inline math.
  if (!fragment.firstElementChild && /^[\u200b\ufeff]*\n?$/.test(fragment.textContent ?? "")) return null;
  return fragment;
}

export async function convertMathType(
  element: HTMLElement, source: string, join: boolean, protyle: unknown,
  render?: (element: HTMLElement) => void,
): Promise<boolean> {
  const host = protyle as Host | null;
  const instance = host?.getInstance?.();
  const root = host?.wysiwyg?.element;
  const block = element.closest<HTMLElement>("[data-node-id]");
  if (!root || host?.disabled || !instance || instance.destroyed || typeof instance.transaction !== "function" ||
      !block?.isConnected || !source.trim() || element.closest(".protyle-wysiwyg") !== root ||
      element.closest(".protyle-wysiwyg__embed")) return false;
  const doc = element.ownerDocument;
  const inline = element.matches('span[data-type~="inline-math"]');
  const editable = block.querySelector<HTMLElement>(content);
  if (inline ? !editable?.contains(element) || !block.matches(paragraph) :
    block !== element || !block.matches('[data-type="NodeMathBlock"]')) return false;
  const lute = (doc.defaultView as unknown as { Lute?: { NewNodeID(): string; EscapeHTMLStr(s:string): string } })?.Lute;
  if (!lute?.NewNodeID || !lute.EscapeHTMLStr) return false;
  const newBlock = (type: "NodeParagraph" | "NodeMathBlock", base?: HTMLElement) => {
    const node = doc.createElement("div");
    node.className = type === "NodeParagraph" ? "p" : "render-node";
    node.dataset.type = type;
    node.dataset.nodeId = base?.dataset.nodeId ?? lute.NewNodeID();
    if (base) {
      for (const name of base.getAttributeNames()) {
        if (name.startsWith("custom-") || ["name","bookmark","alias","memo","style","data-node-index"].includes(name))
          node.setAttribute(name, base.getAttribute(name)!);
      }
    }
    const attr = base?.querySelector<HTMLElement>(":scope > .protyle-attr")?.cloneNode(true) as HTMLElement | undefined ??
      doc.createElement("div");
    attr.className = "protyle-attr";
    attr.contentEditable = "false";
    if (!attr.childNodes.length) attr.textContent = "\u200b";
    node.append(attr);
    return node;
  };
  const prose = (base?: HTMLElement) => {
    const node = newBlock("NodeParagraph", base);
    const body = doc.createElement("div");
    body.contentEditable = "true";
    node.prepend(body);
    return { node, body };
  };

  const originals = [block];
  const replacements: HTMLElement[] = [];
  let formula: HTMLElement;
  if (inline && editable) {
    const left = split(editable, element, true);
    const right = split(editable, element, false);
    if (left) {
      const { node, body } = prose(block);
      body.append(left);
      replacements.push(node);
    }
    formula = newBlock("NodeMathBlock", left ? undefined : block);
    const spin = doc.createElement("div");
    spin.setAttribute("spin", "1");
    formula.prepend(spin);
    replacements.push(formula);
    if (right) {
      const { node, body } = prose();
      body.append(right);
      replacements.push(node);
    }
  } else {
    const previous = block.previousElementSibling;
    const next = block.nextElementSibling;
    const metadata = block.getAttributeNames().some(name => name.startsWith("custom-")) ||
      block.matches("[name],[alias],[memo],[bookmark]");
    if (join && !metadata && mergeable(previous)) originals.unshift(previous);
    if (join && mergeable(next)) originals.push(next);
    const { node, body } = prose(originals[0]);
    if (originals[0] !== block) body.append(...clone(originals[0].querySelector<HTMLElement>(content)!).childNodes);
    formula = doc.createElement("span");
    formula.className = "render-node";
    formula.dataset.type = "inline-math";
    formula.contentEditable = "false";
    body.append(formula);
    if (originals.at(-1) !== block) body.append(...clone(originals.at(-1)!.querySelector<HTMLElement>(content)!).childNodes);
    replacements.push(node);
  }
  formula.dataset.subtype = "math";
  formula.dataset.content = lute.EscapeHTMLStr(inline ? source : source.replace(/\r?\n|\r/g, " "));

  // SiYuan's transaction API records the DOM change and its inverse. Retain
  // the leading block's identity and chain every insertion to its predecessor.
  const id = (node: HTMLElement) => node.dataset.nodeId!;
  const all = [...originals, ...replacements.slice(1)];
  if (all.some(node => !id(node)) || new Set(all.map(id)).size !== all.length) return false;
  const operations = (from: HTMLElement[], to: HTMLElement[]): Operation[] => [
    { action: "update", id: id(to[0]), data: snapshot(to[0]) },
    ...from.slice(1).reverse().map(node => ({ action: "delete" as const, id: id(node) })),
    ...to.slice(1).map((node, i) => ({ action: "insert" as const, id: id(node), previousID: id(to[i]), data: snapshot(node) })),
  ];
  const forward = operations(originals, replacements);
  const undo = operations(replacements, originals);
  originals[0].replaceWith(...replacements);
  for (const extra of originals.slice(1)) extra.remove();
  try {
    instance.transaction(forward, undo);
  } catch {
    replacements[0].replaceWith(...originals);
    for (const extra of replacements.slice(1)) extra.remove();
    return false;
  }
  render?.(formula);
  return true;
}

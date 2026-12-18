import { selectedFormula } from "./formula-copy.ts";
import { snapshot } from "./convert-math-type.ts";

type Op = {
  action: "insert" | "update" | "delete" | "move" | "setAttrs";
  id: string; data?: string; previousID?: string; nextID?: string;
};
type Host = {
  disabled?: boolean;
  wysiwyg?: { element: HTMLElement };
  getInstance?(): { destroyed?: boolean; transaction(forward: Op[], undo: Op[]): void };
};
type Change = { forward: Op[]; undo: Op[]; stage?(): () => void; apply(): void };
const mathBlock = '[data-type="NodeMathBlock"][data-node-id]';
const selected = ".protyle-wysiwyg--select";
const mode = ".protyle-wysiwyg--select-mode";
const id = (node: HTMLElement) => node.dataset.nodeId!;
const update = (node: HTMLElement): Op => ({ action: "update", id: id(node), data: snapshot(node) });

function focusAt(container: HTMLElement, offset = container.childNodes.length) {
  container.focus({ preventScroll:true });
  container.ownerDocument.getSelection()?.collapse(container, offset);
  container.scrollIntoView({block:"nearest"});
}

function editInline(atom: HTMLElement, enter: boolean, before: boolean): Change | undefined {
  const block = atom.closest<HTMLElement>("[data-node-id]");
  const body = atom.parentElement;
  if (!block || !body || body.contentEditable !== "true" || body.parentElement !== block) return;
  const index = Array.prototype.indexOf.call(body.childNodes, atom) as number;
  const edit = (node: Node) => {
    if (!enter) node.parentNode!.removeChild(node);
    else {
      const br = atom.ownerDocument.createTextNode(!before && !node.nextSibling ? "\n\u200b" : "\n");
      node.parentNode!.insertBefore(br, before ? node : node.nextSibling);
    }
  };
  const copy = block.cloneNode(true) as HTMLElement;
  edit(copy.querySelector(':scope > [contenteditable="true"]')!.childNodes[index]);
  return {
    forward: [update(copy)], undo: [update(block)],
    apply() {
      edit(atom);
      focusAt(body, index + (enter ? (before ? 1 : 2) : 0));
    },
  };
}

function editBlock(block: HTMLElement, enter: boolean, before: boolean): Change | undefined {
  const previous = block.previousElementSibling as HTMLElement | null;
  const doc = block.ownerDocument;
  if (!enter && previous?.dataset.nodeId) {
    return {
      forward: [{action:"delete", id:id(block)}],
      undo: [{action:"insert", id:id(block), previousID:id(previous), data:snapshot(block)}],
      apply() {
        block.remove();
        const targets = previous.querySelectorAll<HTMLElement>('[contenteditable="true"]');
        if (targets.length) focusAt(targets[targets.length - 1]);
        else focusAt(previous, previous.querySelector(":scope > .protyle-attr") ? previous.childNodes.length - 1 : previous.childNodes.length);
      },
    };
  }
  const lute = (doc.defaultView as unknown as { Lute?: { NewNodeID(): string } })?.Lute;
  const newID = enter ? lute?.NewNodeID?.() : id(block);
  if (!newID) return;
  const paragraph = doc.createElement("div");
  paragraph.className = "p";
  paragraph.dataset.type = "NodeParagraph";
  paragraph.dataset.nodeId = newID;
  paragraph.innerHTML = '<div contenteditable="true"></div><div class="protyle-attr" contenteditable="false">\u200b</div>';
  const anchor = before ? {nextID:id(block)} : {previousID:id(block)};
  return {
    forward: [enter ? {action:"insert", id:newID, ...anchor, data:snapshot(paragraph)} : update(paragraph)],
    undo: [enter ? {action:"delete", id:newID} : update(block)],
    // SiYuan mirrors inserts synchronously unless this sibling already exists.
    stage: enter ? () => {
      if (before) block.before(paragraph);
      else block.after(paragraph);
      return () => paragraph.remove();
    } : undefined,
    apply() {
      if (!enter) block.replaceWith(paragraph);
      focusAt(paragraph.firstElementChild as HTMLElement);
    },
  };
}

function changeLevel(blocks: HTMLElement[], out: boolean): Change | undefined {
  const first = blocks[0], parent = first.parentElement!;
  if (blocks.some((block, i) => i && block.previousElementSibling !== blocks[i-1])) return;
  const prev = first.previousElementSibling as HTMLElement | null;
  const list = parent.matches('[data-type="NodeListItem"]') ? parent.parentElement : null;
  const item = prev?.matches('[data-type="NodeList"]') ?
    Array.from(prev.querySelectorAll<HTMLElement>(':scope > [data-type="NodeListItem"]')).at(-1) : null;
  // Move the actual blocks into the preceding list item or back after its
  // enclosing list. Never move other prose or leave an empty list item.
  const indented = blocks.some(node => node.style.marginInlineStart);
  const anchor = out ? list : item && Array.from(item.querySelectorAll<HTMLElement>(":scope > [data-node-id]")).at(-1);
  if (!indented && anchor?.dataset.nodeId && prev?.dataset.nodeId && (!out || list?.matches('[data-type="NodeList"]'))) {
    const move = (after: HTMLElement) => blocks.map((node, i): Op => ({
      action:"move", id:id(node), previousID:id(i ? blocks[i-1] : after),
    }));
    return {forward:move(anchor), undo:move(prev), apply() { anchor.after(...blocks); }};
  }
  // A selection consisting of an entire list item belongs to SiYuan's native
  // list indent/outdent command (including ordered and task list numbering).
  if (list && !prev?.dataset.nodeId && !blocks.at(-1)?.nextElementSibling?.hasAttribute("data-node-id")) return;
  const forward: Op[] = [], undo: Op[] = [];
  const apply: (() => void)[] = [];
  for (const node of blocks) {
    const copy = node.cloneNode(false) as HTMLElement;
    const margin = copy.style.marginInlineStart;
    if (margin && (!/^\d+em$/.test(margin) || parseInt(margin, 10) % 2)) return;
    const depth = parseInt(margin || "0", 10) + (out ? -2 : 2);
    if (depth < 0) return;
    copy.style.marginInlineStart = depth ? depth + "em" : "";
    const attrs = (el: HTMLElement): Op => ({ action:"setAttrs", id:id(el), data:JSON.stringify({style:el.getAttribute("style") || ""}) });
    forward.push(attrs(copy));
    undo.push(attrs(node));
    apply.push(() => { node.style.marginInlineStart = copy.style.marginInlineStart; });
  }
  return {forward, undo, apply() { apply.forEach(run => run()); }};
}

export function installFormulaSelectionKeys(doc: Document, resolve: (root: HTMLElement) => unknown) {
  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey ||
        !["Tab","Enter","Delete","Backspace"].includes(event.key) || !doc.defaultView?.Element ||
        !(event.target instanceof doc.defaultView.Element) ||
        event.target.closest("textarea,input,select,button,[role=textbox],.protyle-wysiwyg__embed")) return;
    const root = event.target.closest<HTMLElement>(".protyle-wysiwyg");
    if (!root) return;
    const marked = Array.from(root.querySelectorAll<HTMLElement>(selected));
    const atom = marked.length ? marked[0] : root.querySelector<HTMLElement>(mode) ?? selectedFormula(root);
    if (!atom || atom.closest(".protyle-wysiwyg") !== root) return;
    const blocks = marked.length ? marked : [atom];
    if (blocks.some(el => el.closest(".protyle-wysiwyg__embed,[data-editing=true]") ||
        el.closest(".protyle-wysiwyg") !== root)) return;
    const tab = event.key === "Tab", enter = event.key === "Enter";
    const inline = atom.matches('[data-type~="inline-math"]');
    if ((inline && tab) || (!inline && !blocks.every(node => node.matches(mathBlock))) ||
        (!tab && (blocks.length !== 1 || (!enter && event.shiftKey)))) return;
    const host = resolve(root) as Host | undefined;
    const instance = host?.getInstance?.();
    if (host?.disabled || host?.wysiwyg?.element !== root || !instance || instance.destroyed ||
        typeof instance.transaction !== "function") return;
    const change = tab ? changeLevel(blocks, event.shiftKey) :
      inline ? editInline(atom, enter, event.shiftKey) : editBlock(atom, enter, event.shiftKey);
    if (!change) return;
    event.preventDefault();
    event.stopPropagation();
    const rollback = change.stage?.();
    try {
      instance.transaction(change.forward, change.undo);
    } catch {
      rollback?.();
      // Keep the original selection and DOM if the host rejected the command.
      return;
    }
    if (!tab) {
      atom.classList.remove(selected.slice(1), mode.slice(1));
      atom.removeAttribute("select-start");
      atom.removeAttribute("select-end");
    }
    change.apply();
  }
  doc.addEventListener("keydown", keydown, true);
  return () => doc.removeEventListener("keydown", keydown, true);
}

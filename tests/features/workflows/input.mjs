import { installEditorInput } from "../../../src/features/editor-input/installer.ts";
import { formulaSessionTtlMs } from "../../../src/features/editor-input/symbol-shortcut.ts";
import { check, key, tick } from "./events.mjs";

async function withHost(run, { block = false, undo = true, forward = true, restoreSymbols = true,
  autoInlineMath = true, missing = "" } = {}) {
  document.body.innerHTML = `
    <div class="protyle-wysiwyg" contenteditable="true"><div data-node-id="block-1" data-type="NodeParagraph">abc</div></div>
    <div class="protyle-util"><textarea></textarea></div>`;
  const root = document.querySelector(".protyle-wysiwyg");
  const paragraph = root.firstChild;
  const text = paragraph.firstChild;
  const box = document.querySelector("textarea");
  const events = [];
  let onOpen;
  const toolbar = {
    range: null, subElement: box.parentNode,
    setInlineMark(owner, type, action, options) {
      events.push([owner, type, action, options.type, this.range]);
      paragraph.insertAdjacentHTML("beforeend", '<span data-type="inline-math" data-subtype="math"></span>');
      onOpen?.({ protyle, renderElement: paragraph.lastChild, blockElement: paragraph, toolbar });
    },
  };
  if (missing === "mark") delete toolbar.setInlineMark;
  if (missing === "range") Object.defineProperty(toolbar, "range", { writable: false });
  const protyle = { toolbar, wysiwyg: { element: root }, disabled: false };
  if (undo) protyle.undo = { undo: owner => events.push(owner === protyle ? "undo" : "wrong owner") };
  box.onkeydown = e => events.push(e.key);
  if (block) text.data = "";
  root.oninput = () => {
    events.push("input");
    if (!block) return;
    root.innerHTML = '<div data-node-id="block-1" data-type="NodeMathBlock"></div>';
    onOpen?.({ protyle, renderElement: root.firstChild, blockElement: root.firstChild, toolbar });
  };
  const controller = installEditorInput(document, {
    settings: () => ({ autoInlineMath, restoreSymbols }),
    protyleOf: element => element === root && missing !== "protyle" ? protyle : null,
    hostEvents: forward ? { onEditorOpen(listener) {
      onOpen = listener;
      return () => { onOpen = null; };
    } } : undefined,
  });
  const type = (symbols = "$$", init = {}, select = () => getSelection().collapse(text, text.length)) => {
    text.appendData(symbols);
    select();
    const event = new InputEvent("input", { inputType: "insertText", bubbles: true, cancelable: true, ...init });
    for (const k of ["metaKey", "altKey"]) if (init[k]) event[k] = true;
    return !root.dispatchEvent(event);
  };
  try {
    await run({ type, root, text, paragraph, box, events, protyle, controller });
  } finally {
    controller.dispose();
    check(!onOpen, "editor-open subscription leaked");
  }
}

export async function shortcuts() {
  for (const [symbols, action, modifiers] of [["$$", "Backspace"], ["￥￥", "z", { metaKey: true }], ["$$", "z", { ctrlKey: true }]]) {
    await withHost(({ type, events, text, paragraph, box, protyle }) => {
      check(type(symbols) && text.data === "abc" && events.length === 1, "shortcut leaked to host");
      const [owner, mark, mode, option, range] = events[0];
      check(owner === protyle && mark === "inline-math" && mode === "range" && option === mark, "inline mark transaction");
      check(range === getSelection().getRangeAt(0) && range.collapsed && range.startContainer === text && range.startOffset === 3, "caret lost");
      check(!key(paragraph, "z", { ctrlKey: true }) && !key(box, "z", { ctrlKey: true, shiftKey: true }), "host shortcut stolen");
      events.length = 0;
      check(key(box, action, modifiers) && events.join() === "Escape,undo", "close before undo");
      check(paragraph.children.length === 1 && !key(box, "Backspace"), "rollback applied twice");
    });
  }

  for (const options of [{}, { undo: false }, { restoreSymbols: false }, { forward: false }]) {
    await withHost(async ({ root, type, events, box }) => {
      check(!type("￥￥") && root.firstChild.dataset.type === "NodeMathBlock", "block conversion belongs to host");
      await tick();
      const handled = options.undo !== false && options.restoreSymbols !== false;
      check(key(box, "Backspace") === handled, "block rollback interception " + JSON.stringify(options));
      check(events.join() === (handled ? "input,Escape,undo" : "input,Backspace"), "unsafe block fallback");
    }, { ...options, block: true });
  }

  for (const inBody of [false, true]) {
    await withHost(({ type, box, paragraph, events }) => {
      type();
      if (inBody) {
        paragraph.append("def");
        getSelection().collapse(paragraph.lastChild, 2);
        check(!key(paragraph, "Backspace"), "non-adjacent rollback");
        getSelection().collapse(paragraph.lastChild, 0);
      }
      check(key(inBody ? paragraph : box, "Backspace"), "inline fallback not handled");
      check(paragraph.children.length === 0 && paragraph.textContent === (inBody ? "abc$$def" : "abc$$"), "wrong restored symbols");
      check(events.filter(e => e === "input").length === 1 && events.filter(Array.isArray).length === 1, "fallback input loop");
      check(getSelection().anchorNode.data === "$$" && getSelection().anchorOffset === 2, "wrong restored caret");
    }, { undo: false });
  }

  const now = Date.now;
  for (const mutate of [
    ({ box }) => { box.value = "x"; },
    ({ box }) => box.dispatchEvent(new InputEvent("input", { bubbles: true })),
    ({ paragraph }) => paragraph.lastChild.remove(),
    ({ paragraph }) => { paragraph.lastChild.dataset.content = "x"; },
    ({ root }) => { root.dataset.readonly = "true"; },
    ({ controller }) => controller.dispose(),
    () => { Date.now = () => now() + formulaSessionTtlMs; },
    null,
  ]) {
    try {
      await withHost(host => {
        check(host.type(), "creation failed before invalidation");
        mutate?.(host);
        check(!key(host.box, "Backspace") && !host.events.includes("undo"), "stale rollback " + mutate);
      }, { restoreSymbols: !!mutate });
    } finally { Date.now = now; }
  }

  for (const init of [{ isComposing: true }, { inputType: "insertCompositionText" }, { inputType: "deleteContentBackward" }, { altKey: true }, { metaKey: true }]) {
    await withHost(({ type, text }) => check(!type("$$", init) && text.data === "abc$$", JSON.stringify(init)));
  }
  for (const context of ["code", "kbd", "inline-math", "NodeCodeBlock"]) {
    await withHost(({ type, paragraph, text }) => {
      const span = document.createElement("span");
      span.dataset.type = context;
      paragraph.append(span);
      span.append(text);
      check(!type() && text.data === "abc$$", "shortcut in " + context);
    });
  }
  for (const initial of ["", "\u200b"]) await withHost(({ type, text }) => {
    text.data = initial;
    check(!type() && text.data === initial + "$$", "whole paragraph must stay literal");
  });
  await withHost(({ type, root, text, controller }) => {
    check(!type("$") && !type("￥"), "single or mixed trigger");
    check(!type("$$", {}, () => getSelection().setBaseAndExtent(text, 0, text, 2)), "selection overwritten");
    check(!type("$$", {}, () => getSelection().collapse(document.body, 0)), "caret outside editor");
    root.dataset.readonly = "true";
    check(!type(), "readonly root");
    delete root.dataset.readonly;
    root.contentEditable = "false";
    check(!type(), "not editable");
    root.contentEditable = "true";
    controller.dispose();
    check(!type(), "input after dispose");
  });
  await withHost(({ type }) => check(!type(), "shortcut disabled"), { autoInlineMath: false });
  for (const missing of ["protyle", "range", "mark"]) {
    const warn = console.warn;
    let count = 0;
    console.warn = () => count++;
    try {
      await withHost(({ type, text }) => {
        check(!type() && !type() && text.data === "abc$$$$" && count === 1, "missing " + missing);
      }, { missing });
    } finally { console.warn = warn; }
  }
}

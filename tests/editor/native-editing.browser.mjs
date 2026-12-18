import { formulaToolbarCss } from "../../src/editor/formula-toolbar.ts";
import { defaultEditorSettings } from "../../src/features/settings/editor-settings.ts";
import { installFormulaCopy } from "../../src/editor/formula-copy.ts";
// Real DOM, native editing/selection, composition and mutation observers.
// The host supplies an editor subtree and the documented protyle hooks.
import { createNativeMathEditorEnhancer } from "../../src/editor/native-math-editor.ts";
import { defaultSelectionWrapPairs, installSelectionWrapping } from "../../src/editor/selection-wrapping.ts";

function check(value, message) { if (!value) throw Error(message); }
function key(box, key, modifiers = {}) {
  return !box.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles:true, cancelable:true, ...modifiers }));
}
const fail = () => { throw Error("synthetic host failure"); };
const select = (box, value, from = value.length, to = from) => {
  box.focus();
  box.value = value;
  box.setSelectionRange(from, to, "backward");
};

function host() {
  const root = document.createElement("section");
  root.innerHTML = '<div class="protyle-wysiwyg"><div></div><div data-type="NodeMathBlock" data-subtype="math" data-node-id="20261213111111-math001" data-content="x + y" data-editing="true" data-render-typst="key"></div><div></div></div>' +
    '<div style="position:fixed;top:16px;left:16px;width:480px"><div class="fn__flex-column">' +
    '<div class="block__icons"><span class="resize__move">Math</span><button data-type="refresh" title="Refresh"></button></div>' +
    '<div class="protyle-util__scroll"><div style="display:flex"><div class="protyle-linenumber__rows"></div>' +
    '<textarea style="font:15px/22px monospace;padding:4px 8px;height:80px">x + y</textarea></div></div></div></div>';
  document.body.append(root);
  const panel = root.lastElementChild, box = panel.querySelector("textarea"), row = box.parentElement;
  const block = root.firstElementChild.children[1];
  const toolbar = {subElement:panel, subElementCloseCB() { if (block.isConnected) block.dataset.content = box.value; }};
  const protyle = { toolbar, block: {rootID:"20261213111111-doc0001"}, wysiwyg: {element:root.firstElementChild} };
  const inputs = [], keys = [];
  panel.addEventListener("input", e => inputs.push(e));
  box.addEventListener("keydown", e => keys.push(e.key));
  const detail = {toolbar, protyle, renderElement:block, blockElement:block};
  const type = (source, composing = false) => {
    select(box, source);
    box.dispatchEvent(new InputEvent("input", {bubbles:true, isComposing:composing}));
    for (const animation of panel.getAnimations({subtree:true})) animation.finish();
  };
  return { root, panel, box, row, block, detail, inputs, keys, type, press: (k, init) => key(box, k, init),
    list: () => panel.querySelector('[role=listbox]'), overlay: () => panel.querySelector('[data-typst-highlight]') };
}

async function session(run, options = {}) {
  const f = host(), notices = [];
  const editor = createNativeMathEditorEnhancer({ resolveDialect:() => "typst", onNotice:r => notices.push(r), ...options });
  try {
    f.box.focus();
    check(editor.enhance(f.detail), "panel unavailable");
    await run({...f, editor, notices});
  } finally { editor.dispose(); f.root.remove(); }
}

export async function verifyEditing(report) {
  // Browser event-handler exceptions do not propagate through dispatchEvent.
  const attempt = (name, run) => report(name, async () => {
    const errors = [];
    const capture = event => errors.push(event.message);
    window.addEventListener("error", capture);
    try {
      await run();
      check(errors.length === 0, errors.join("\n"));
    } finally { window.removeEventListener("error", capture); }
  });

  await attempt("copy whole formulas as Markdown without disturbing partial or rich selections", () =>
    session(({box, block, type}) => {
      const copy = target => {
        const clipboardData = new DataTransfer();
        target.dispatchEvent(new ClipboardEvent("copy", {clipboardData, bubbles:true, cancelable:true}));
        return clipboardData;
      };
      const dispose = installFormulaCopy(document);
      try {
        type("x + y");
        box.select();
        check(copy(box).getData("text/plain") === "$$\nx + y\n$$", "block draft");
        box.setSelectionRange(0,1);
        check(!copy(box).types.length, "intercepted partial selection");
        const root = block.parentElement;
        root.addEventListener("copy", event => {
          event.clipboardData.setData("text/plain", "host");
          event.clipboardData.setData("text/siyuan", "native");
          event.stopPropagation();
          event.preventDefault();
        });
        const inline = document.createElement("span");
        inline.dataset.type = "strong inline-math";
        inline.dataset.content = String.raw`\t{x &amp;= &quot;a&quot;}`;
        root.append("before",inline,"after");
        const range = document.createRange();
        range.selectNode(inline);
        const sel = document.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        const data=copy(root);
        check(data.getData("text/plain") === String.raw`$\t{x &= "a"}$` && data.getData("text/siyuan") === "native", "rich inline");
        range.setStartBefore(inline.previousSibling);
        check(copy(root).getData("text/plain") === "host", "mixed selection");
        sel.removeAllRanges();
        block.classList.add("protyle-wysiwyg--select");
        check(copy(root).getData("text/plain") === "$$\nx + y\n$$", "selected block");
        dispose();
        check(copy(root).getData("text/plain") === "host", "copy handler survived teardown");
      } finally { dispose(); }
    }));

  await attempt("typing returns to the source after a drag without stealing popup or document input", () =>
    session(async ({panel, root, box, editor}) => {
      const title = panel.querySelector(".resize__move"), action = panel.querySelector("button");
      const start = () => title.dispatchEvent(new MouseEvent("mousedown", {bubbles:true, cancelable:true}));
      const release = async () => {
        document.body.dispatchEvent(new MouseEvent("mouseup", {bubbles:true}));
        await Promise.resolve();
      };
      const popup = document.createElement("div"), other = document.createElement("input");
      popup.dataset.typstToolPopup = "history";
      popup.innerHTML = '<button>Copy</button><input>';
      panel.append(popup);
      root.append(other);
      action.focus();
      for (const k of ["Tab", "Enter", " "]) key(action, k);
      key(action, "f", {ctrlKey:true});
      check(document.activeElement === action, "intercepted toolbar shortcuts");
      check(!key(action, "x") && document.activeElement === box && box.selectionStart === box.value.length,
        "the first typed character must go to the end");
      box.click();
      box.setSelectionRange(1, 3, "backward");
      start();
      box.blur(); // Focus loss caused by the host while moving.
      await release();
      check(document.activeElement === box && box.selectionStart === 1 && box.selectionEnd === 3 &&
        box.selectionDirection === "backward", "drag lost source selection");
      const before = box.value;
      check(document.execCommand("insertText", false, "Z") && box.value === before.slice(0, 1) + "Z" + before.slice(3),
        "native insertion at restored selection");
      check(document.execCommand("undo") && box.value === before, "native undo");
      action.focus();
      check(!key(action, "Process", {isComposing:true}) && document.activeElement === box, "IME focus");
      for (const control of [...popup.children, other]) {
        start();
        control.focus();
        await release();
        key(control, "x");
        check(document.activeElement === control && box.value === before, "stole focus outside editor");
      }
      start();
      box.blur();
      editor.dispose();
      await release();
      action.focus();
      key(action, "x");
      check(document.activeElement === action, "disposed editor took focus");
    }));

  await attempt("open, replace, hide and reuse block and inline panels", async () => {
    for (const labels of [undefined, () => null, () => ({autoRefresh:"  "}), fail]) {
      await session(({panel}) => {
        const button = panel.querySelector("button");
        check(button.title === "Refresh" && !button.hasAttribute("data-typst-auto-refresh-label"), "missing label");
      }, {labels});
    }
    const events = [], bindings = [];
    const editor = createNativeMathEditorEnhancer({
      resolveDialect:() => "typst", labels:() => ({ autoRefresh:"Auto" }),
      onEditingChange:open => events.push(open),
      onPanelReady:(_, element) => { bindings.push(element); return () => bindings.push(null); },
    });
    const a = host(), b = host();
    try {
      const { box, block, panel, detail, row } = a;
      for (const [type, subtype] of [["NodeParagraph","math"],["NodeCodeBlock","code"],["inline-memo","math"],
        ["NodeMathBlock","code"],["inline-math",""]]) {
        Object.assign(block.dataset, {type, subtype});
        check(!editor.enhance(detail) && box.parentElement === row, "enhanced " + type);
      }
      Object.assign(block.dataset, {type:"NodeMathBlock",subtype:"math"});
      for (const field of ["readOnly", "disabled"]) {
        box[field] = true;
        check(!editor.enhance(detail) && !a.overlay(), field);
        box[field] = false;
      }
      box.focus(); box.select();
      let blurs = 0;
      box.addEventListener("blur", () => blurs++);
      const button = panel.querySelector("button");
      check(editor.enhance(detail) && !editor.enhance(detail) && !blurs && document.activeElement === box &&
        box.selectionStart === box.value.length && button.title === "Auto" && button.ariaLabel === "Auto", "focus or duplicate mount");
      const down = el => !el.dispatchEvent(new MouseEvent("mousedown", {bubbles:true, cancelable:true}));
      check(down(panel.querySelector(".resize__move")) && !down(button), "title drag");
      button.title = "Host update";
      box.style.height = "99px";
      panel.classList.add("fn__none");
      await Promise.resolve();
      check(box.parentElement === row && box.style.height === "99px" && !box.style.width && !a.overlay() &&
        button.title === "Host update" && !button.hasAttribute("aria-label"), "cleanup clobbered host changes");
      panel.classList.remove("fn__none");
      check(editor.enhance(detail), "reopen");
      check(editor.enhance({...detail, renderElement:b.block}) && bindings.at(-2) === null && bindings.at(-1) === b.block, "rebind");
      b.block.dataset.type = "inline-math";
      const inlineRefresh = b.panel.querySelector("button");
      inlineRefresh.removeAttribute("title");
      check(editor.enhance(b.detail) && b.overlay() && a.overlay(), "independent inline panel");
      b.type("al");
      const stale = b.list().firstElementChild, newBox = document.createElement("textarea");
      b.row.replaceChildren(newBox);
      await Promise.resolve();
      stale.click();
      check(!inlineRefresh.hasAttribute("title") && !inlineRefresh.hasAttribute("data-typst-auto-refresh-label"), "added labels leaked");
      inlineRefresh.remove();
      check(!b.list() && !b.box.isConnected && newBox.value === "" && editor.enhance(b.detail) &&
        !editor.enhance(b.detail), "subtree replacement");
      newBox.remove();
      await Promise.resolve();
      check(!b.panel.querySelector("textarea") && !b.overlay(), "resurrected textarea");
      editor.dispose(); editor.dispose();
      check(events.length === 10 && events.filter(Boolean).length === 5 && bindings.filter(x => x === null).length === 5 &&
        box.parentElement === row && button.title === "Host update" && !box.hasAttribute("role"), "session cleanup");
    } finally { editor.dispose(); a.root.remove(); b.root.remove(); }
  });

  await attempt("only identical block replacements preserve the original commit target", async () => {
    for (const change of ["same", "source", "metadata", "duplicate", "document", "protyle", "toolbar",
      "hidden", "readonly", "disabled", "multiple", "moved", "disposed"]) {
      await session(({box, block, detail, panel, editor, notices}) => {
        const parent = block.parentNode, clone = block.cloneNode(true);
        let { protyle, toolbar } = detail;
        select(box, "uncommitted", 1, 4);
        const observer = new MutationObserver(() => {});
        observer.observe(parent, {childList:true});
        if (change === "multiple") block.replaceWith(clone, document.createElement("i"));
        else block.replaceWith(clone);
        const records = observer.takeRecords();
        observer.disconnect();
        switch (change) {
          case "source": clone.dataset.content = "remote"; break;
          case "metadata": clone.setAttribute("updated","20261213112222"); break;
          case "duplicate": parent.append(clone.cloneNode(true)); break;
          case "document": protyle.block.rootID = "20261213111111-doc0002"; break;
          case "protyle": protyle = {...protyle}; break;
          case "toolbar": toolbar.subElementCloseCB = () => {}; break;
          case "hidden": panel.classList.add("fn__none"); break;
          case "readonly": box.readOnly = true; break;
          case "disabled": protyle.disabled = true; break;
          case "moved": parent.append(clone); break;
          case "disposed": editor.dispose(); break;
        }
        editor.reconcileReplacements(protyle, records);
        check(box.value === "uncommitted" && block.isConnected === (change === "same") && clone.isConnected !== block.isConnected, change);
        if (change === "source") {
          editor.reconcileReplacements(protyle, records);
          check(notices.join() === "block-replaced" && clone.dataset.content === "remote", "conflict warning");
        }
        if (change === "same") {
          check(block.dataset.content === "x + y" && document.activeElement === box && box.selectionDirection === "backward" &&
            box.selectionStart === 1 && box.selectionEnd === 4, "selection changed before commit");
          toolbar.subElementCloseCB();
          check(block.dataset.content === "uncommitted", "lost commit");
        }
      });
    }
  });

  await attempt("completion navigation, mouse, blur, visibility, dialect and native undo", () =>
    session(async ({panel, box, inputs, keys, type, press, list}) => {
      type("sqr");
      const row = list().firstElementChild;
      check(row.children.length === 3 && row.firstElementChild.textContent === "sqrt" && row.ariaSelected === "true" &&
        box.role === "combobox" && box.ariaExpanded === "true" && box.getAttribute("aria-activedescendant") === row.id, "completion semantics");
      check(press("Enter") && box.value === "sqrt(x)" && inputs.length === 2 &&
        box.selectionStart === 5 && box.selectionEnd === 6 && !list() && !box.ariaExpanded, "placeholder");
      check(document.execCommand("undo") && box.value === "sqr", "undo");
      type("x + al");
      check(press("Tab") && box.value === "x + alpha" && !keys.includes("Tab"), "replace prefix");
      type("\\al");
      const first = list().firstElementChild;
      check(!first.dispatchEvent(new MouseEvent("mousedown", {cancelable:true,bubbles:true})), "mouse focus");
      first.click();
      check(box.value === "\\alpha" && document.activeElement === box, "KaTeX click");
      select(box, "");
      check(press(" ", {ctrlKey:true,code:"Space"}), "explicit completion");
      press("ArrowDown"); press("ArrowDown"); press("ArrowUp");
      const second = list().children[1];
      box.blur(); box.focus();
      await Promise.resolve();
      check(list()?.children[1] === second && second.ariaSelected === "true" && box.getAttribute("aria-activedescendant") === second.id, "transient blur");
      check(press("Escape") && !list() && !press("Escape") && keys.join() === "Escape", "host Escape routing");
      type("al"); box.blur();
      await Promise.resolve();
      check(!list(), "real blur");
      for (let i = 0; i < 100; i++) {
        type("al");
        const old = list().firstElementChild;
        type("sqr");
        old.click();
        check(box.value === "sqr" && list(), "stale listener");
        press("Escape");
      }
      for (const k of ["Tab", "Enter"]) for (const state of ["covered", "hidden", "visible"]) {
        type("al");
        const popup = list(), cover = document.createElement("div");
        if (state === "covered") {
          cover.popover = "manual"; cover.style.cssText = "position:fixed;inset:0;margin:0;width:100vw;height:100vh";
          panel.append(cover); cover.showPopover();
        }
        if (state === "hidden") popup.hidden = true;
        press(k); cover.remove();
        check(box.value === (state === "visible" ? "alpha" : "al") && !list(), state + " " + k);
      }
    }, { resolveDialect:({source}) => source.startsWith("\\") ? "katex" : "typst" }));

  await attempt("stale completions and synchronous focus changes never overwrite a draft", async () => {
    for (const state of ["source", "selection", "readOnly", "disabled", "detach", "redirect", "composition", "dispose", "throw"]) {
      await session(({box, panel, type, press, list, editor, notices}) => {
        type("al");
        const other = panel.appendChild(document.createElement("textarea"));
        other.value = "other";
        box.focus = () => {
          switch (state) {
            case "source": box.value = "NEW"; break;
            case "selection": box.setSelectionRange(0, 1); break;
            case "readOnly": case "disabled": box[state] = true; break;
            case "detach": box.remove(); break;
            case "redirect": other.focus(); break;
            case "composition": box.dispatchEvent(new CompositionEvent("compositionstart")); break;
            case "dispose": editor.dispose(); break;
            case "throw": fail();
          }
        };
        press("Enter");
        const reason = ["source","selection"].includes(state) ? "completion-stale" : "completion-unavailable";
        check(box.value === (state === "source" ? "NEW" : "al") && other.value === "other" && !list() &&
          notices.join() === reason && box.selectionStart === (state === "selection" ? 0 : box.value.length), state);
      });
    }
    await session(({box, press, type, notices, list}) => {
      for (const source of ["aXl","alp","al"]) {
        type("al"); box.value = source;
        if (source === "al") box.setSelectionRange(0,0);
        press("Tab");
        check(!list() && box.value === source && notices.join() === "completion-stale", source);
      }
    });
  });

  await attempt("IME checkpoints, save shortcuts, indentation and finish routing", async () => {
    const saves = [], changes = [], moves = [], choices = [];
    const prefs = {mode:"tab", width:4, guides:true};
    await session(async ({box, keys, type, press, overlay, inputs, panel, row}) => {
      type("x=1");
      check(press("s", {ctrlKey:true}) && saves.join() === "x=1", "save shortcut");
      box.dispatchEvent(new CompositionEvent("compositionstart"));
      type("x=甲", true);
      check(!press("Tab") && !press("Enter") && press("s", {metaKey:true}) &&
        changes.join() === "x=1" && saves.length === 1, "IME intercepted");
      box.dispatchEvent(new CompositionEvent("compositionend"));
      check(changes.join() === "x=1,x=甲" && saves.join() === changes.join(), "IME final value");
      check(press("Tab") && box.value === "x=甲\t" && box.style.tabSize === "4", "tab");
      Object.assign(prefs,{mode:"spaces",width:2});
      select(box, "a\n  b\n\nc", 0, 8);
      const before = inputs.length;
      check(press("Tab") && box.value === "  a\n    b\n\n  c" && box.selectionStart === 0 && box.selectionEnd === 14 &&
        inputs.length === before+1 && overlay().style.tabSize === "2" && box.style.tabSize === "2", "block indent");
      await new Promise(requestAnimationFrame);
      const guides = overlay().querySelector("[data-typst-indent-guides]");
      check(guides.ariaHidden === "true" && guides.children.length === 4 && guides.firstElementChild.offsetWidth === 1,
        "expected four indent guides across three nonempty lines");
      prefs.guides = false;
      for (let i = 0; i < 3; i++) check(press("Tab",{shiftKey:true}), "dedent");
      await new Promise(requestAnimationFrame);
      check(box.value === "a\nb\n\nc" && inputs.length === before+3 && guides.style.display === "none", "dedent boundary");
      select(box, "  mat()", 6);
      check(press("Enter",{shiftKey:true}) && box.value === "  mat(\n    \n  )" && box.selectionStart === 11 &&
        inputs.at(-1).data === "\n    \n  " && inputs.at(-1).inputType === "insertLineBreak", "autoindent");
      type("al");
      check(press("Tab") && box.value === "alpha", "completion before indent");
      for (const mod of [{}, {}, {shiftKey:true}]) check(press("Enter",mod), "submission burst");
      check(choices.join() === "true,false" && !moves.length && keys.filter(k => k === "Escape").length === 1, "double submit");
      await Promise.resolve();
      check(moves.join() === "nextLineEnd", "queued move");
      box.addEventListener("keydown", e => { if (e.key === "Escape") panel.classList.add("fn__none"); });
      press("Enter");
      await Promise.resolve(); // Escape queues focus movement.
      await Promise.resolve(); // MutationObserver defers panel disposal until after that move.
      check(moves.length === 2 && box.parentElement === row, "focus movement before cleanup");
    }, {
      onSourceChange:({source}) => changes.push(source), onSaveShortcut:({source}) => saves.push(source),
      indent:{options:() => prefs, guides:() => prefs.guides},
      enter:{ resolve(shift) { choices.push(shift); return shift ? {action:"newline",target:"newLine"} : {action:"finish",target:"nextLineEnd"}; },
        moveAfterFinish:target => moves.push(target) },
    });
  });

  await attempt("reversed Enter shortcut, unavailable callbacks and host disposal", async () => {
    let resolve;
    const enter = {resolve:shift => resolve(shift), moveAfterFinish:fail};
    await session(async ({box, press, inputs, keys, editor}) => {
      for (resolve of [fail, () => null, () => "finish", () => ({action:"bogus",target:"nextLineEnd"}),
        () => ({action:"newline",target:"bogus"}), () => ({action:"finish"})]) check(!press("Enter"), "invalid Enter");
      resolve = shift => shift ? {action:"finish", target:"nextLineEnd"} : {action:"newline", target:"newLine"};
      box.readOnly = true;
      check(!press("Enter"), "readonly");
      box.readOnly = false;
      select(box, "abc", 1, 2);
      check(press("Enter") && box.value === "a\nc" && box.selectionStart === 2 && inputs.length === 1, "replace selection");
      const ctor = window.InputEvent;
      try {
        delete window.InputEvent;
        check(press("Enter") && box.value === "a\n\nc" && inputs.at(-1).inputType === undefined, "fallback event");
      } finally { window.InputEvent = ctor; }
      check(press("Enter",{shiftKey:true}) && keys.at(-1) === "Escape", "reverse finish");
      await Promise.resolve();
      let moved = false;
      enter.moveAfterFinish = () => { moved = true; };
      box.addEventListener("keydown", e => { if (e.key === "Escape") editor.dispose(); });
      press("Enter",{shiftKey:true});
      await Promise.resolve();
      check(!moved, "moved focus after disposal");
    }, {enter, labels:fail, onPanelReady:fail});
  });

  await attempt("wrapped textarea owns overflow at open and throughout a resize", async () => {
    const {root, panel, box, row, detail, overlay, type} = host();
    const editor = createNativeMathEditorEnhancer({
      resolveDialect: () => "typst", assistance: {read:() => defaultEditorSettings, preferred:word => word},
    });
    try {
      const style = document.createElement("style");
      style.textContent = formulaToolbarCss + ".fn__flex-column { display:flex;flex-direction:column }";
      root.append(style);
      panel.style.cssText += ";display:flex;flex-direction:column;max-height:180px";
      panel.querySelector(".block__icons").appendChild(document.createElement("div")).dataset.typstFormulaToolbar = "";
      const pane = row.parentElement;
      row.className = "fn__flex";
      // SiYuan remeasures this mirror on mouseup. It can lag the actual
      // wrapped content in either direction during a drag.
      row.firstElementChild.innerHTML = '<span style="display:block;height:220px"></span>';
      box.style.height = "";
      box.style.overflow = "hidden";
      box.value = "x + y + ".repeat(32);
      panel.style.width = "240px";
      check(editor.enhance(detail), "open long draft");
      const frame = () => new Promise(resolve=>requestAnimationFrame(resolve));
      await frame();
      const overflows = () => box.scrollHeight > box.clientHeight;
      check(getComputedStyle(box).overflowY === "auto" && overflows() && pane.scrollHeight <= pane.clientHeight, "first open");
      panel.style.width = "720px";
      check(!overflows() && pane.scrollHeight <= pane.clientHeight, "stale mirror forced scroll");
      panel.style.width = "210px";
      check(overflows(), "missing live scroll range");
      await frame();
      await frame();
      check(Math.abs(overlay().clientWidth - box.clientWidth) <= 2, "paint covers scrollbar");
      box.scrollTop = 43;
      box.dispatchEvent(new Event("scroll"));
      check(box.scrollTop === 43 && overlay().scrollTop === 43, "live scrolling");
      panel.style.maxHeight = panel.style.height = "640px";
      check(!overflows(), "stale scroll after expanding height");
      panel.style.maxHeight = panel.style.height = "180px";
      panel.style.width = "440px";
      row.firstElementChild.firstElementChild.style.height = "270px";
      type("x\n".repeat(10) + "(a + b + c + d + e + f + g + h)");
      const gutter = panel.querySelector(".typst-ide-gutter");
      const scrollTo = async top => {
        box.scrollTop = top;
        box.dispatchEvent(new Event("scroll"));
        await frame();
      };
      await scrollTo(0);
      const compact = gutter.offsetWidth, textWidth = box.clientWidth;
      check(compact === gutter.querySelector("button").offsetWidth, "offscreen fold reserved space");
      await scrollTo(box.scrollHeight);
      const chevron = gutter.querySelector("[data-typst-fold-start]");
      check(chevron && gutter.offsetWidth === compact + chevron.offsetWidth &&
        box.clientWidth === textWidth - chevron.offsetWidth, "visible fold did not immediately get its column");
      await scrollTo(0);
      check(gutter.offsetWidth === compact && box.clientWidth === textWidth, "fold column did not collapse");
      panel.style.maxHeight = panel.style.height = "640px";
      // Virtual frames do not guarantee ResizeObserver delivery. Request a
      // redraw at the same scroll offset with the taller viewport.
      await scrollTo(0);
      check(!overflows() && gutter.offsetWidth > compact, "taller viewport did not reveal fold column");
      type("x\n".repeat(10) + "(x)");
      await frame();
      check(gutter.offsetWidth === compact, "deleted fold reserved space");
    } finally { editor.dispose(); root.remove(); }
  });

  await attempt("literal source, plain fallback, settings and scroll synchronization", async () => {
    let refresh;
    const prefs = {editorFontSize:15,editorPadding:8,editorLineHeight:1.6,guideOffset:4,monoFont:""};
    await session(({box, type, overlay, notices, row, editor, detail}) => {
      const gutter = row.firstElementChild;
      type('<img src="example"> + alpha');
      check(overlay().textContent === box.value && !overlay().querySelector("img") && overlay().querySelector("[data-typst-token]") &&
        overlay().style.pointerEvents === "none" && gutter.style.lineHeight === "24px", "text-only highlighting");
      let resized = 0;
      detail.toolbar.subElementResizeCB = () => resized++;
      Object.assign(prefs,{editorFontSize:20,editorPadding:12});
      refresh();
      check(resized === 1 && box.style.lineHeight === "32px" && gutter.style.paddingBlock === "12px" &&
        overlay().style.fontSize === "20px", "layout settings");
      type("1 + 2\n".repeat(40));
      box.scrollTop = 37; box.dispatchEvent(new Event("scroll"));
      check(box.scrollTop === 37 && overlay().scrollTop === 37, "scroll synchronization");
      type("a ".repeat(1200));
      check(overlay().childNodes.length === 1 && overlay().firstChild.nodeType === 3 && overlay().textContent === box.value &&
        notices.filter(n => n === "dialect-fallback").length === 1 && notices.includes("highlight-plain") &&
        notices.every(n => /^[a-z-]+$/.test(n)), "plain highlight or private notice");
      editor.dispose();
      check(refresh === null && !gutter.style.paddingBlock && box.style.fontSize === "15px", "appearance cleanup");
    }, { resolveDialect:fail, appearance:{read:() => prefs, subscribe(fn) { refresh = fn; return () => {refresh = null;}; }} });
  });

  await attempt("native command failures keep source and undo, without repair writes", async () => {
    const original = document.execCommand;
    try {
      await session(({box, press, type, notices, inputs}) => {
        for (const command of [undefined, () => false, fail]) {
          document.execCommand = command;
          type("al");
          const count = inputs.length;
          press("Enter");
          check(box.value === "al" && inputs.length === count && notices.join() === "completion-unavailable", "failed completion");
        }
        document.execCommand = () => { box.value = "external"; return true; };
        type("al"); press("Tab");
        check(box.value === "external" && notices.includes("completion-mismatch"), "unexpected completion write");
        document.execCommand = (...args) => { original.apply(document,args); return false; };
        type("sqr"); press("Enter");
        check(box.value === "sqrt(x)" && box.selectionStart === 5 && box.selectionEnd === 6, "false after completion");
        select(box,"xbcx",1,3);
        check(press("(") && box.value === "x(bc)x" && box.selectionStart === 2 && box.selectionEnd === 4, "native wrapping");
        document.execCommand = () => false;
        press("(");
        check(notices.includes("wrap-failed:exec-command-rejected") && box.value === "x(bc)x", "wrap failure");
        select(box, "()", 1);
        check(!press("Backspace") && box.value === "()" && box.selectionStart === 1 && box.selectionEnd === 1, "failed deletion");
      });
    } finally { document.execCommand = original; }
  });

  await attempt("native wrapper selection, nested editing, deletion and unwrapping", () => {
    const box = document.body.appendChild(document.createElement("textarea"));
    let edits = 0, skip = false;
    box.addEventListener("input", () => edits++);
    const controller = installSelectionWrapping(box, {skip:() => skip});
    try {
      check(controller === installSelectionWrapping(box), "duplicate handlers");
      for (const [open, close] of Object.entries(defaultSelectionWrapPairs)) {
        select(box, "ax😀b", 1, 4);
        const count = edits;
        check(key(box,open,{shiftKey:true}) && box.value === "a"+open+"x😀"+close+"b" &&
          box.selectionDirection === "backward" && edits === count + 1, "wrap "+open);
        box.setSelectionRange(1,6,"backward");
        check(key(box,open === "[" ? "{" : open,{metaKey:true,shiftKey:true}) && box.value === "ax😀b" &&
          box.selectionStart === 1 && box.selectionEnd === 4 && box.selectionDirection === "backward" && edits === count+2, "unwrap "+open);
      }
      for (const [source, expected] of [['((x+1))','(x+1)'],['(")")','")"'],["()",""]]) {
        select(box,source,0,source.length);
        check(key(box,"9",{ctrlKey:true,shiftKey:true}) && box.value === expected && box.selectionEnd === expected.length, "Ctrl Shift 9");
      }
      select(box,"frac");
      for (const k of "([{") check(key(box,k), "paired "+k);
      check(box.value === "frac([{}])" && box.selectionStart === 7 && document.execCommand("insertText",false,"x"), "nested");
      const count = edits;
      for (const k of "}])") check(key(box,k), "skip "+k);
      check(box.value === "frac([{x}])" && box.selectionStart === box.value.length && edits === count, "closers changed input");
      for (const k of ["Delete","Backspace"]) {
        select(box,"f([{}])",4);
        for (const expected of ["f([])","f()","f"]) {
          const before = edits;
          check(key(box,k) && box.value === expected && box.selectionStart === (expected.length+1)/2 && edits === before+1, k);
        }
      }
      for (const [value, at, k, init, protect] of [
        ["abc",1,"("],["x",1,"<"],["",0,"|"],["\\",1,"("],["\\()",2,"Backspace"],["(x)",1,"Delete"],["(]",1,"Backspace"],
        ["())",2,")"],["()",1,"Backspace",{ctrlKey:true}],["",0,"{",{isComposing:true}],["",0,"(",{keyCode:229}],["",0,"(",{},true],
      ]) {
        select(box,value,at); skip = protect;
        check(!key(box,k,init) && box.value === value && box.selectionStart === at, "protected pairing "+value);
      }
      for (const [value, k, init, protect] of [
        ["(x)+(y)","("],["(x\\)","("],["([)]","("],["(x)","{"],["(x","("],["","("],
        ['"a" + "b"','"'],["|a|+|b|","|"],["<x><y>","<"],["(x)","(",{shiftKey:false}],["(x)","(",{repeat:true}],
        ["(x)","(",{altKey:true}],["(x)","(",{isComposing:true}],["(x)","(",{},true],
      ]) {
        select(box,value,0,value.length); skip = protect;
        check(!key(box,k,{ctrlKey:true,shiftKey:true,...init}) && box.value === value, "protected unwrap "+value);
      }
      skip = false;
      select(box,"x",0,1);
      box.dispatchEvent(new CompositionEvent("compositionstart"));
      check(!key(box,"("), "IME");
      box.blur(); box.focus();
      check(key(box,"(") && key(box,"[",{repeat:true}) && box.value === "([x])", "blur or repeat");
      controller.dispose();
      check(!key(box,"("), "disposed");
      const next = installSelectionWrapping(box);
      controller.dispose();
      check(key(box,"("), "stale cleanup removed current handler");
      next.dispose();
    } finally { controller.dispose(); box.remove(); }
  });

  await attempt("selection wrapping rejects interrupted, stale and partial native writes", () => {
    const box = document.body.appendChild(document.createElement("textarea"));
    const native = document.execCommand, failures = [];
    const onFailure = ({reason}) => { failures.push(reason); fail(); };
    let wrapping = installSelectionWrapping(box, {onFailure});
    try {
      for (const [reason, command] of [
        ["exec-command-unavailable",undefined],["exec-command-rejected",() => false],
        ["exec-command-threw",fail],["value-mismatch",() => { box.value = "partial"; return false; }],
        ["target-unavailable",(...args) => { native.apply(document,args); box.readOnly = true; return true; }],
        ["focus-failed",fail],["stale-selection",fail],
      ]) {
        box.readOnly = false;
        select(box,"abc",0,2);
        document.execCommand = command;
        if (reason === "focus-failed") box.focus = fail;
        if (reason === "stale-selection") box.focus = () => box.setSelectionRange(1,2);
        key(box,"(");
        delete box.focus;
        check(failures.pop() === reason && box.value === (reason === "value-mismatch" ? "partial" :
          reason === "target-unavailable" ? "(ab)c" : "abc"), reason);
      }
      wrapping.dispose();
      let calls = 0;
      box.addEventListener("keydown", e => e.preventDefault(), {once:true});
      wrapping = installSelectionWrapping(box, {insertText(target,text) {
        calls++;
        target.setRangeText(text);
        return false;
      }, onFailure});
      select(box,"ab",0,2);
      key(box,"(");
      check(!calls && box.value === "ab", "already consumed");
      for (const flag of ["disabled","readOnly"]) {
        box[flag] = true; key(box,"("); box[flag] = false;
        check(!calls, flag);
      }
      box.focus();
      key(box,"(");
      check(calls === 1 && box.value === "(ab)" && box.selectionStart === 1 && box.selectionEnd === 3 && !failures.length, "injected insert");
    } finally { document.execCommand = native; wrapping.dispose(); box.remove(); }
  });

  await attempt("typing reveals the active preview inside a scrolled pane", () =>
    session(async ({block, panel, type, editor}) => {
      const pane = block.parentElement;
      pane.classList.add("protyle-content");
      pane.style.cssText = "position:fixed;left:16px;top:0;width:420px;height:240px;overflow:auto";
      pane.firstElementChild.style.height = "420px";
      pane.lastElementChild.style.height = "500px";
      delete block.dataset.renderTypst;
      block.style.height = "20px";
      pane.scrollTop = 200;
      panel.style.top = "200px";
      type("x + 1"); type("x + 2");
      await Promise.resolve();
      check(pane.scrollTop === 240, "preview occluded");
      block.style.height = "50px";
      type("x + 3"); editor.dispose();
      await Promise.resolve();
      check(pane.scrollTop === 240, "disposed preview scrolled");
    }));
}

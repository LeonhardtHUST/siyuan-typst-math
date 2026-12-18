import { installFormulaSelectionKeys } from "../../src/editor/formula-selection-keys.ts";

export async function verifyFormulaSelectionKeys() {
  const root = document.createElement("div");
  root.className = "protyle-wysiwyg";
  document.body.append(root);
  const old = window.Lute;
  window.Lute = { NewNodeID: () => "new" };
  const stack = [];
  const host = { wysiwyg:{element:root}, getInstance:() => ({ transaction:(...ops) => {
    stack.push(ops);
    // SiYuan mirrors an insertion if the editor has not staged it yet.
    const [op] = ops[0];
    if (op.action === "insert" && !root.querySelector('[data-node-id="' + op.id + '"]'))
      root.insertAdjacentHTML("beforeend", op.data);
  } }) };
  const dispose = installFormulaSelectionKeys(document, () => host);
  const check = (ok, msg) => { if (!ok) throw Error(msg); };
  const block = id => '<div class="protyle-wysiwyg--select" data-node-id="' + id + '" data-type="NodeMathBlock" data-content="x"></div>';
  const para = '<div data-node-id="p" data-type="NodeParagraph"><div contenteditable="true">text</div></div>';
  const press = (key, shiftKey = false) => !root.dispatchEvent(new KeyboardEvent("keydown", {key,shiftKey,cancelable:true,bubbles:true}));
  try {
    for (const before of [false,true]) {
      root.innerHTML = block("b");
      check(press("Enter", before) && root.children[before ? 0 : 1].dataset.nodeId === "new" &&
        stack.at(-1)[1][0].action === "delete" && document.activeElement.contentEditable === "true", "insert blank sibling");
    }
    root.innerHTML = para + block("b");
    check(press("Delete") && root.children.length === 1 && getSelection().anchorNode === root.firstChild.firstChild &&
      getSelection().anchorOffset === 1 && !stack.at(-1)[1][0].data.includes("--select"), "return to previous paragraph");
    root.innerHTML = block("b");
    check(press("Backspace") && root.firstChild.dataset.type === "NodeParagraph" && root.firstChild.dataset.nodeId === "b", "first block");
    for (const key of ["Enter","Shift+Enter","Delete","Backspace"]) {
      root.innerHTML = para;
      const body = root.firstChild.firstChild;
      body.innerHTML = 'a<span data-type="inline-math" contenteditable="false" data-content="x">X</span>b';
      const range = document.createRange();
      range.selectNode(body.children[0]);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      check(press(key.split("+").at(-1), key.includes("+")), "inline " + key);
      check(body.textContent === (key === "Enter" ? "aX\nb" : key === "Shift+Enter" ? "a\nXb" : "ab") &&
        getSelection().anchorOffset === (key === "Enter" ? 3 : key === "Shift+Enter" ? 2 : 1), "inline caret");
    }
    root.innerHTML = '<div data-node-id="l" data-type="NodeList"><div data-node-id="i" data-type="NodeListItem">' + para + '</div></div>' + block("a") + block("b");
    check(press("Tab") && root.children.length === 1 && stack.at(-1)[0][1].previousID === "a", "indent into list");
    check(press("Tab") && press("Tab",true) && root.children.length === 1, "undo inner indent before leaving item");
    check(press("Tab",true) && root.children.length === 3 && root.lastChild.dataset.nodeId === "b", "outdent from list");
    root.innerHTML = para + block("a") + block("b");
    check(press("Tab") && root.lastChild.style.marginInlineStart === "2em" && press("Tab",true) &&
      !root.lastChild.style.marginInlineStart, "indent plain blocks");
    check(!press("Delete"), "must not delete a mixed or multiple selection");
    host.disabled = true;
    check(!press("Tab"), "read-only selection");
  } finally {
    dispose();
    root.remove();
    window.Lute = old;
  }
}

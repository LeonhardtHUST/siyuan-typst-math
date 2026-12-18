import { convertMathType, hasLineComment } from "../../src/editor/convert-math-type.ts";

export async function verifyConversion() {
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  assert(hasLineComment("a // note\n b", "typst") && hasLineComment("a % note\n b", "katex") &&
    !hasLineComment('"a // b"\n 5%', "typst") && !hasLineComment("5\\%\n x", "katex"), "line comment detection");
  const root = document.createElement("div");
  root.className = "protyle-wysiwyg";
  root.innerHTML = '<div data-type="NodeListItem"><div class="p" data-node-id="20260101000000-aaaaaaa" data-type="NodeParagraph"><div contenteditable="true"><span data-type="strong">left</span><span data-type="inline-math" data-subtype="math" data-content="x" contenteditable="false"></span><span data-type="em">right</span></div></div></div>';
  document.body.append(root);
  const list = root.firstElementChild;
  const oldLute = window.Lute;
  let n = 0, ops, undo, rendered;
  const host = { wysiwyg: {element:root}, getInstance: () => ({
    transaction(forward, reverse) { ops = forward; undo = reverse; },
  }) };
  const convert = (el, join = true) => convertMathType(el, 'a & "b"', join, host, node => { rendered = node; });
  try {
    window.Lute = { NewNodeID: () => "20260101000000-abcdef" + (++n),
      EscapeHTMLStr: s => s.replaceAll("&","&amp;").replaceAll('"',"&quot;") };
    assert(await convert(list.querySelector("span[data-subtype]")), "inline conversion failed");
    assert(ops.map(op => op.action).join() === "update,insert,insert" &&
      undo.map(op => op.action).join() === "update,delete,delete" &&
      ops[2].previousID === ops[1].id && ops[1].previousID === ops[0].id, "split transaction");
    assert(list.children.length === 3 && list.children[1] === rendered && rendered.dataset.type === "NodeMathBlock" &&
      rendered.dataset.content === "a &amp; &quot;b&quot;", "lost formula source");
    assert(await convert(rendered), "join failed");
    assert(list.children.length === 1 && rendered.previousElementSibling.dataset.type === "strong" &&
      rendered.nextElementSibling.dataset.type === "em" && rendered.parentNode.textContent === "leftright" &&
      undo.map(op => op.action).join() === "update,insert,insert", "join lost prose or undo");
    assert(await convert(rendered), "second split failed");
    const before = list.innerHTML;
    assert(!await convertMathType(rendered, "x", true, {...host, getInstance: () => ({
      transaction() { throw Error("simulated host rejection"); }
    })}) && list.innerHTML === before, "transaction rollback");
    assert(await convert(rendered, false) && list.children.length === 3 &&
      list.children[1].contains(rendered), "separate inline paragraph");
    assert(await convert(rendered) && list.children.length === 3, "empty neighbors added");
    rendered.setAttribute("custom-typst-equation-label", "eq:example");
    const id = rendered.dataset.nodeId;
    assert(await convert(rendered) && rendered.closest("[data-node-id]").dataset.nodeId === id &&
      rendered.closest("[data-node-id]").getAttribute("custom-typst-equation-label") === "eq:example", "lost anchor");
  } finally {
    window.Lute = oldLute;
    root.remove();
  }
}

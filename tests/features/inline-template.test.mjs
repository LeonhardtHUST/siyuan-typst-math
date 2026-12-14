import assert from "node:assert/strict";
import test from "node:test";
import { inlineTemplateTarget } from "../../src/features/equation-reference/inline-template.ts";
import { setLocaleForTesting } from "../../src/i18n/index.ts";

const id = "20261214133025-suti0ph";
const target = "20261214133022-y3kro1j";
const marker = "data-typst-inline-equation-number";

function fixture(text = "式") {
  const transactions = [];
  const instance = { transaction(...args) { transactions.push(args); } };
  const root = {};
  const editor = { wysiwyg: { element: root }, block: { rootID: "doc" }, getInstance: () => instance };
  const attrs = {
    getAttribute(name) { return this.attrs[name] ?? null; },
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; },
  };
  const content = { ...attrs, attrs: { contenteditable: "true" }, closest() { return this; } };
  function link() {
    return {
      ...attrs, textContent: text, isConnected: true, childElementCount: 0, parentElement: content,
      attrs: { "data-type": "strong block-ref", "data-subtype": "s", "data-id": target,
        [marker]: "(1)", "data-typst-reference-text": "式 (1)" },
      closest(selector) { return selector === ".protyle-wysiwyg" ? root : block; },
      matches(selector) {
        return selector.includes('[data-subtype="s"]') && this.attrs["data-subtype"] === "s" && marker in this.attrs;
      },
    };
  }
  const block = {
    ...attrs, attrs: { "data-node-id": id, updated: "20240101101010" },
    links: [link(), link()], sibling: "正文",
    matches() { return true; },
    querySelectorAll(selector) { return selector.includes("a[data-typst-equation-link]") ? [] : this.links; },
    cloneNode() {
      const clone = Object.create(this);
      clone.attrs = { ...this.attrs };
      clone.links = this.links.map(item => ({ ...item, attrs: { ...item.attrs } }));
      return clone;
    },
    get outerHTML() {
      return JSON.stringify([this.attrs, this.sibling, ...this.links.map(item => [item.attrs, item.textContent])]);
    },
  };
  const element = block.links[1];
  return { element, block, editor, instance, transactions, open: () => inlineTemplateTarget(element, editor) };
}

test("one native update and undo isolate an occurrence and preserve more recent sibling edits", () => {
  const { open, block, transactions } = fixture();
  const handle = open();
  block.sibling = "新正文";
  assert.equal(handle.save("参见式 {number}"), true);
  assert.equal(transactions.length, 1);
  const [[forward], [undo]] = transactions[0];
  for (const op of [forward, undo]) {
    assert.equal(op.action, "update");
    assert.equal(op.id, id);
    assert.doesNotMatch(op.data, /data-typst-/);
    const [attrs, sibling, first, second] = JSON.parse(op.data);
    assert.match(attrs.updated, /^\d{14}$/);
    assert.equal(sibling, "新正文");
    assert.deepEqual(first, [{ "data-type": "strong block-ref", "data-subtype": "s", "data-id": target }, "式"]);
    assert.deepEqual(second, [first[0], op === forward ? "参见式 {number}" : "式"]);
  }
  assert.equal(JSON.parse(undo.data)[0].updated, "20240101101010");
  assert.equal(block.links[0].getAttribute(marker), "(1)");
  assert.equal(open().value, "参见式 {number}");
  assert.equal(handle.save("旧对话框 {number}"), false);
});

test("ordinary anchors inherit the default and reset uses the current locale", () => {
  for (const text of ["式", "公式", "Typst", "Eq."]) assert.equal(fixture(text).open().value, "");
  try {
    for (const [locale, expected] of [["zh_CN", "式"], ["en_US", "Eq."]]) {
      setLocaleForTesting(locale);
      const { open, element } = fixture("Eq. {value}");
      assert.equal(open().save(""), true);
      assert.equal(element.textContent, expected);
    }
  } finally {
    setLocaleForTesting(null);
  }
});

test("never overwrite stale, unmarked, read-only or dynamic references", () => {
  assert.equal(fixture("普通文字").open(), null);
  for (const change of [
    f => f.element.setAttribute("data-id", id),
    f => f.element.setAttribute("data-subtype", "d"),
    f => f.element.removeAttribute(marker),
    f => f.element.textContent = "公式",
    f => f.element.isConnected = false,
    f => f.element.childElementCount = 1,
    f => f.block.setAttribute("data-node-id", target),
    f => f.editor.block.rootID = "other",
    f => f.editor.disabled = true,
    f => f.instance.destroyed = true,
    f => f.element.parentElement.setAttribute("contenteditable", "false"),
  ]) {
    const f = fixture();
    const handle = f.open();
    change(f);
    assert.equal(handle.save("{number}"), false);
    assert.equal(f.transactions.length, 0);
  }
});

test("invalid, unchanged and failed submissions leave the live paragraph intact", () => {
  const { open, instance, block, transactions } = fixture("{value}");
  const before = block.outerHTML;
  assert.equal(open().save("{value}"), true);
  assert.equal(open().save("bad"), false);
  assert.equal(transactions.length, 0);
  instance.transaction = () => { throw new Error("editor closed"); };
  assert.equal(open().save("{number}"), false);
  assert.equal(block.outerHTML, before);
});

test("editing a row reference retains its label, including reset and undo", () => {
  const { open, element, transactions } = fixture("eq:sample");
  assert.equal(open().value, "");
  assert.equal(open().save("式 {number}"), true);
  assert.equal(element.textContent, "eq:sample | 式 {number}");
  assert.equal(open().value, "式 {number}");
  assert.equal(open().save(""), true);
  assert.equal(element.textContent, "eq:sample");
  assert.equal(JSON.parse(transactions[1][1][0].data).at(-1)[1], "eq:sample | 式 {number}");
});

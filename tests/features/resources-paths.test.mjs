import assert from "node:assert/strict";
import test from "node:test";
import {
  collectResourceRefs,
  diffResourceRefs,
  resolveResourcePath,
  resolveSourceResources,
  resourceFingerprint,
} from "../../src/features/resources/paths.ts";

test("相对路径：同目录、子目录、上级目录都能解析成规范路径", () => {
  assert.deepEqual(resolveResourcePath("notes/physics", "img/a.png"), { ok: true, path: "notes/physics/img/a.png", reference: "img/a.png" });
  assert.deepEqual(resolveResourcePath("notes/physics", "./img/a.png"), { ok: true, path: "notes/physics/img/a.png", reference: "./img/a.png" });
  assert.deepEqual(resolveResourcePath("notes/physics", "../assets/a.png"), { ok: true, path: "notes/assets/a.png", reference: "../assets/a.png" });
  assert.equal(resolveResourcePath("", "a.png").path, "a.png");
  assert.equal(resolveResourcePath("notes", "a\\b.png").path, "notes/a/b.png", "反斜杠也规范成 /");
});

test("越界与远程一律拒绝（含类型）", () => {
  const cases = [
    ["../../secret.png", "path-traversal"],
    ["https://example.com/a.png", "remote-url"],
    ["file:///etc/passwd", "remote-url"],
    ["//cdn.example.com/a.png", "protocol-relative"],
    ["data:text/plain;base64,AAAA", "data-uri"],
    ["/etc/passwd", "absolute-path"],
    ["", "empty-reference"],
    ["   ", "empty-reference"],
  ];
  for (const [reference, reason] of cases) {
    const outcome = resolveResourcePath("notes", reference);
    assert.equal(outcome.ok, false, reference);
    assert.equal(outcome.reason, reason, reference);
  }
  // 恰好停在根目录不越界
  const atRoot = resolveResourcePath("notes", "../a.png");
  assert.deepEqual(atRoot, { ok: true, path: "a.png", reference: "../a.png" });
});

test("抽取引用：image/csv/read/include/json/toml/yaml/xml 与 import/include 语句", () => {
  const source = [
    '#let a = image("img/a.png", width: 10pt)',
    '#let b = csv("data/t.csv")',
    '#read("x.txt")',
    'import "lib/utils.typ"',
    'include "part.typ"',
    '#json("d.json")',
    'image("img/a.png")', // 重复
  ].join("\n");
  assert.deepEqual(collectResourceRefs(source), ["img/a.png", "data/t.csv", "x.txt", "lib/utils.typ", "part.typ", "d.json"]);
  assert.deepEqual(collectResourceRefs(""), []);
});

test('only actual literal tokens outside comments, quoted text and backtick spans are considered', () => {
  const source = [
    '// #image("comment.png")',
    '/* #read("outer.txt") /* nested */ #csv("still-comment.csv") */',
    '#let explanation = "copy #image(\\"text.png\\") here"',
    '`#read("raw.txt")`',
    '```typst', '#include "sample.typ"', '```',
    '#let helper() = { import /* space */ "layout.typ": *; read("declared.txt") }',
    '#image( /* note */ "visible.png", width: 20pt)',
    '#csv("computed" + ".csv")',
    '#read("declared.txt")',
  ].join('\n');
  assert.deepEqual(collectResourceRefs(source),['layout.typ','declared.txt','visible.png']);
  assert.deepEqual(collectResourceRefs('#read("partial.txt'),[]);
});

test('reject rooted Windows references and control characters before resolution', () => {
  assert.equal(resolveResourcePath('docs','\\rooted.txt').reason,'absolute-path');
  assert.equal(resolveResourcePath('docs','\\\\server\\share').reason,'protocol-relative');
  assert.equal(resolveResourcePath('docs','a\u0000b').reason,'invalid-reference');
});

test("批量解析：成功与拒绝分组", () => {
  const { resolved, refused } = resolveSourceResources("docs", 'image("a.png") image("https://x/y.png") image("../../z.png")');
  assert.deepEqual(resolved.map((entry) => entry.path), ["docs/a.png"]);
  assert.deepEqual(refused.map((entry) => entry.reason), ["remote-url", "path-traversal"]);
});

test("移动/删除报告：added 与 removed", () => {
  assert.deepEqual(diffResourceRefs(["a.png", "b.png"], ["b.png", "c.png"]), { added: ["c.png"], removed: ["a.png"] });
  assert.deepEqual(diffResourceRefs([], ["a.png"]), { added: ["a.png"], removed: [] });
  assert.deepEqual(diffResourceRefs(["a.png"], ["a.png"]), { added: [], removed: [] });
});

test("资源指纹：内容变化即变化，路径顺序无关", () => {
  const a = [{ path: "b.png", size: 2, digest: "22" }, { path: "a.png", size: 1, digest: "11" }];
  const b = [{ path: "a.png", size: 1, digest: "11" }, { path: "b.png", size: 2, digest: "22" }];
  assert.equal(resourceFingerprint(a), resourceFingerprint(b), "顺序不影响指纹");
  const changed = [{ path: "a.png", size: 1, digest: "11" }, { path: "b.png", size: 3, digest: "33" }];
  assert.notEqual(resourceFingerprint(a), resourceFingerprint(changed), "内容变了指纹必须变");
});

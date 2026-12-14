import assert from "node:assert/strict";
import test from "node:test";
import { editMarkdown, verifyMarkdown } from "../../src/features/copilot/edit.ts";

const block = source => [{ kind: "block", slot: 0, source }];
const inline = (...sources) => sources.map((source, slot) => ({ kind: "inline", slot, source }));
const ial = '{: id="20261201122500-example" updated="20261201122500" custom-typst-equation-label="eq:mass" name="$unrelated$"}';
test("Copilot edits the block body only, preserving trailing IAL, whitespace and delimiters", () => {
  for (const eol of ["\n", "\r\n"]) {
    const format = source => ["$$", source, "$$", ial, ""].join(eol);
    assert.equal(editMarkdown(format("x"), block("x"), 0, "x^2 + $&"), format("x^2 + $&"));
  }
  assert.equal(editMarkdown("$$\nx\n$$", block("x"), 0, "x &= 1 \\\n  &= 2"), "$$\nx &= 1 \\\n  &= 2\n$$");
});

test("Copilot refuses block substitutions that can create other blocks, discard content or alter IAL", () => {
  for (const replacement of ["", " ", "a\x00b", "x\n$$\n# heading", "x\n  {: id=\"new\"}\ny", "<span data-type=\"strong\">x</span>"]) {
    assert.throws(() => editMarkdown("$$\nx\n$$", block("x"), 0, replacement), /invalid-replacement/);
  }
  assert.throws(() => editMarkdown("$$\ny\n$$", block("x"), 0, "z"), /stale-or-ambiguous/);
  assert.throws(() => editMarkdown("$$\nx\n$$\n\n$$\ny\n$$", block("x"), 0, "z"), /stale-or-ambiguous/);
  assert.throws(() => editMarkdown("paragraph", block("x"), 0, "z"), /unsupported-markdown/);
  assert.throws(() => editMarkdown("$$\nx\n$$", block("x"), 1, "z"), /stale-or-ambiguous/);
});

test("Copilot replaces only the selected inline formula in Markdown, ignoring code and block attributes", () => {
  const md = "A `$q$` $x$ and $y$.\n" + ial;
  const rows = inline("x", "y");
  assert.equal(editMarkdown(md, rows, 1, "a + b"), "A `$q$` $x$ and $a + b$.\n" + ial);
  for (const replacement of ["a$b$c", "a\nb", "a\rb", "x\\", "x\\\\", "x"]) {
    assert.throws(() => editMarkdown(md, rows, 1, replacement));
  }
  for (const other of [inline("z", "y"), inline("y", "x"), inline("x"), inline("x", "x"), [...block("x"),rows[1]]]) {
    assert.throws(() => editMarkdown(md, other, 1, "z"), /stale-or-ambiguous/);
  }
  assert.throws(() => editMarkdown("$x$ $x$", inline("x", "x"), 1, "z"), /stale-or-ambiguous/);
});

test("SiYuan 3.8.12 md round-trip retains comparison signs, ampersands, quotes and explicit Typst", () => {
  const text = 'Test $a+b$ and $c_d$ here. $x<y$ and $"text"$ and $x&y$ and $x > y$ and $\\t{f(x)}$.';
  const rows = inline("a+b", "c_d", "x<y", '"text"', "x&y", "x > y", "\\t{f(x)}");
  const md = text + "\n" + ial;
  assert.equal(editMarkdown(md, rows, 1, "e+f"), md.replace("c_d", "e+f"));
  assert.throws(() => editMarkdown('<span data-type="inline-math" data-content="$x$"></span>',
    inline("x"), 0, "z"), /unsupported-markdown/);
});

test("readback tolerates the canonical updated timestamp only on the trailing block IAL", () => {
  const body = 'updated="20261201122500" $x$\n';
  const expected = body + ial;
  const changed = ial.replace('updated="20261201122500"', 'updated="20261201122501"');
  assert.ok(verifyMarkdown(expected, body + changed));
  assert.ok(verifyMarkdown(expected, expected));
  assert.ok(verifyMarkdown(body + ial.replace(' updated="20261201122500"', ""), body + changed));
  assert.equal(verifyMarkdown(expected, body + changed.replace("eq:mass", "eq:weight")), false);
  assert.equal(verifyMarkdown(expected, body.replace("20261201122500", "20261201122501") + changed), false);
  assert.equal(verifyMarkdown(expected, body), false);
  assert.equal(verifyMarkdown(expected, body.replace("$x$", "$y$") + changed), false);
});

test("refuse literal entities that can be decoded again in other inline math or in the replacement", () => {
  assert.throws(() => editMarkdown("$x$ $&lt;$", inline("x", "&lt;"), 0, "z"), /unsupported-markdown/);
  assert.throws(() => editMarkdown("$$\nx\n$$", block("x"), 0, "&#39;"), /unsupported-markdown/);
});

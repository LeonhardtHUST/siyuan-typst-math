import assert from "node:assert/strict";
import { structuralSubset, symbolTable } from "../../src/features/conversion/subset.ts";
import { convertLatexToTypst } from "../../src/features/conversion/latex-to-typst.ts";
import { convertTypstToLatex } from "../../src/features/conversion/typst-to-latex.ts";

function convert(fn, input) {
  const result = fn(input);
  assert.equal(result.status, "converted", input + ": " + result.reason);
  return result;
}

// Exercise both the published examples and the actual converter output. Legacy
// cases(a, x; b, y) can round-trip through the parser but fails in Typst.
export async function verifyRoundTrip(compile) {
  assert.ok(structuralSubset.length >= 15);
  const examples = new Set(["mat(1, 2; 3)", "cases(a, b)"]);
  for (const {id, latex, typst, reversible, loss} of structuralSubset) {
    assert.ok(latex && typst, id);
    assert.doesNotMatch(latex + typst, /TODO|FIXME|xxx/, id);
    assert.equal(typeof reversible, "boolean", id);
    const forward = convert(convertLatexToTypst, latex);
    if (!reversible) {
      assert.ok(typeof loss === "string" && loss.length > 0, id);
      assert.ok(forward.notes.some(note => note.id === id), id);
    }
    for (const source of new Set([typst, forward.source])) {
      const back = convert(convertTypstToLatex, source);
      assert.equal(convert(convertLatexToTypst, back.source).source, forward.source, id);
      examples.add(source);
    }
  }
  const canonical = new Map();
  assert.ok(symbolTable.size >= 40);
  for (const [name, symbol] of symbolTable) {
    if (!canonical.has(symbol)) canonical.set(symbol, name);
    const forward = convert(convertLatexToTypst, "\\" + name);
    assert.equal(forward.source, symbol, name);
    assert.deepEqual(forward.changes.map(change => change.id), ["symbol:" + name]);
    assert.equal(convert(convertTypstToLatex, symbol).source, "\\" + canonical.get(symbol), symbol);
  }
  for (const source of examples) {
    const rendered = await compile("$ " + source + " $");
    assert.equal(rendered.kind, "success", source);
    assert.match(rendered.svg, /<svg/, source);
  }
}

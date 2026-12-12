import assert from "node:assert/strict";
import test from "node:test";
import { nativeDocumentExportInput } from "../../../src/features/formula-export/document-export-input.ts";
import { FormulaExportFailure } from "../../../src/features/formula-export/document-export-job.ts";
import { createPortableDocumentExporter } from "../../../src/features/formula-export/document-export-pipeline.ts";

const docId = "20261129123456-abcdefg";
const original = '<div data-subtype="math" data-content="x"></div>';
const reordered = '<div data-content="x" data-subtype="math"></div>';
const changed = '<div data-subtype="math" data-content="y"></div>';

// Represent the three fixed previews with the same DOM shapes Lute produces.
const document = {
  createElement(tag) {
    assert.equal(tag, "template");
    return {
      set innerHTML(html) {
        assert.ok([original, reordered, changed].includes(html));
        const attrs = { "data-subtype": "math", "data-content": html === changed ? "y" : "x" };
        this.content = { childNodes: [{
          nodeType: 1, namespaceURI: "http://www.w3.org/1999/xhtml", localName: "div", childNodes: [],
          getAttribute: name => attrs[name] ?? null, hasAttribute: name => Object.hasOwn(attrs, name),
        }] };
      },
    };
  },
};

function fixture({ afterRender, onReadback } = {}) {
  const state = { html: original, mode: "1", attachment: 1, config: 1 };
  const checks = [];
  let previews = 0;
  const input = nativeDocumentExportInput(async path => {
    if (path === "/api/export/preview") {
      if (++previews === 2) {
        checks.push("document");
        onReadback?.(state);
      }
      return Response.json({ code: 0, data: { html: state.html } });
    }
    assert.equal(path, "/api/attr/getBlockAttrs");
    return Response.json({ code: 0, data: { "custom-typstmath": state.mode } });
  });
  const exporter = createPortableDocumentExporter({
    document, input, yieldToHost: async () => {},
    createPlan() {
      const { attachment, config } = state;
      return {
        prepare: ({ source }) => ({
          key: JSON.stringify([source, attachment, config]),
          async render() {
            afterRender?.(state);
            return { width: 2, height: 2, svg: '<svg viewBox="0 0 2 2"/>' };
          },
        }),
        async assertCurrent() {
          checks.push("dependencies");
          if (attachment !== state.attachment) throw new FormulaExportFailure("stale");
        },
        assertPublication() {
          checks.push("configuration");
          if (config !== state.config) throw new FormulaExportFailure("stale");
        },
      };
    },
  });
  return { exporter, checks };
}

test("native export rechecks dependencies and the saved document before the final configuration check", async () => {
  const { exporter, checks } = fixture({ afterRender: state => { state.html = reordered; } });
  const result = await exporter.bake(docId, "Example");
  assert.equal(result.images.length, 1);
  assert.deepEqual(checks, ["dependencies", "document", "configuration"]);
});

for (const [what, changes] of [
  ["only the attachment", { afterRender: state => { state.attachment++; } }],
  ["the saved formula", { afterRender: state => { state.html = changed; } }],
  ["the document mode", { afterRender: state => { state.mode = "0"; } }],
  ["the configuration during readback", { onReadback: state => { state.config++; } }],
]) {
  test(`native export rejects its rendered images when ${what} changes`, async () => {
    const { exporter } = fixture(changes);
    await assert.rejects(exporter.bake(docId, "Example"), { code: "stale" });
    assert.equal(exporter.active, false);
  });
}

import test from "node:test";
import assert from "node:assert/strict";
import { resolveTypstPluginAssetBase } from "../../src/typst/plugin-asset-base.ts";

const name = "siyuan-typst-math";
test("absent metadata retains the stock root; explicit prefixes remain canonical and same-origin", () => {
  assert.equal(resolveTypstPluginAssetBase(name, []), `/plugins/${name}/`);
  for (const prefix of ["/tenant/notes", "/foo.bar/~v2-x_y", "/foo/bar..baz"]) {
    const result = resolveTypstPluginAssetBase(name, [prefix]);
    assert.equal(result, `${prefix}/plugins/${name}/`);
    const url = new URL(result, "https://fixture.invalid/stage/build/desktop/");
    assert.equal(url.origin, "https://fixture.invalid");
    assert.equal(url.pathname, result);
  }
});

test("bad or duplicate metadata cannot fall back to the stock asset directory", () => {
  const invalid = [null, "", "/", "tenant/notes", "/tenant/notes/", "//other/path", "/tenant//notes", "/tenant/./notes", "/tenant/../notes", "/tenant/%2e%2e/notes", "/tenant/%2fnotes", "https://example.invalid/p", "/https:evil", "/tenant\\notes", "/tenant?", "/tenant#", "/a b", " /a", "/a\n", "/\u0000", "/文档", "/" + "x".repeat(512)];
  for (const prefix of invalid) {
    assert.throws(() => resolveTypstPluginAssetBase(name, [prefix]), /expected a canonical site-relative path/, String(prefix));
  }
  assert.throws(() => resolveTypstPluginAssetBase(name, ["/tenant", "/tenant"]), /Duplicate/);
  assert.throws(() => resolveTypstPluginAssetBase(name, ["/tenant", null]), /Duplicate/);
  for (const plugin of ["", "../unsafe", "unsafe/part", "-name", "name\n"]) assert.throws(() => resolveTypstPluginAssetBase(plugin, ["/tenant"]), /Invalid Typst plugin name/);
});

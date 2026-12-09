import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalDirectAssetBase,
  classifyAssetFetchFailure,
  jsdelivrAssetOrigin,
  resolveAssetFetchPlan,
} from "../../src/typst/asset-source.ts";

const direct = "/plugins/siyuan-typst-math/";
const input = (overrides = {}) => ({
  source: "direct",
  directBaseUrl: direct,
  packageName: "siyuan-typst-math",
  pluginVersion: "0.1.4",
  ...overrides,
});

test("direct is the default and preserves the deployment prefix", () => {
  for (const source of [undefined, "direct"]) {
    const result = resolveAssetFetchPlan(input({ source }));
    assert.equal(result.ok, true);
    assert.deepEqual(result.plan, { kind: "direct", baseUrl: direct });
  }
});

test("jsdelivr pins the exact npm version and keeps the direct base as fallback", () => {
  const result = resolveAssetFetchPlan(input({ source: "jsdelivr" }));
  assert.equal(result.ok, true);
  assert.equal(result.plan.kind, "jsdelivr");
  assert.equal(result.plan.baseUrl, `${jsdelivrAssetOrigin}/npm/siyuan-typst-math@0.1.4/`);
  assert.equal(result.plan.fallbackBaseUrl, direct);
});

test("ranges, latest, prereleases and malformed versions are refused", () => {
  for (const pluginVersion of ["latest", "^0.1.0", "~0.1.4", "0.1", "0.1.4.1", "0.1.4-beta.1", " 0.1.4", "0.1.4 "]) {
    const result = resolveAssetFetchPlan(input({ source: "jsdelivr", pluginVersion }));
    assert.equal(result.ok, false, pluginVersion);
    assert.equal(result.reason, "invalid-version");
  }
});

test("unsafe package names and unknown sources are refused", () => {
  for (const packageName of ["", "@/siyuan", "siyuan/typst", "siyuan typst", "..", "a%2Fb"]) {
    const result = resolveAssetFetchPlan(input({ source: "jsdelivr", packageName }));
    assert.equal(result.ok, false, packageName);
    assert.equal(result.reason, "invalid-package");
  }
  const unknown = resolveAssetFetchPlan(input({ source: "github" }));
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, "invalid-source");
});

test("the direct base rejects traversal, query, fragments, credentials and http-less paths", () => {
  for (const value of ["", "plugins/x", "/plugins/../x/", "//evil.test/x/", "/plugins/x/?a=1", "/plugins/x/#f", "https://u:p@site.test/plugins/x/", "/plugins/%2e%2e/x/", "ftp://site.test/plugins/x/"]) {
    assert.equal(canonicalDirectAssetBase(value), null, value);
  }
  assert.equal(canonicalDirectAssetBase("/plugins/x/"), "/plugins/x/");
  assert.equal(canonicalDirectAssetBase("https://site.test/plugins/x/"), "https://site.test/plugins/x/");
});

test("fetch failures are classified for logging, not for the fallback decision", () => {
  assert.equal(classifyAssetFetchFailure({ status: 404 }), "http-status");
  assert.equal(classifyAssetFetchFailure(new Error("Asset integrity mismatch")), "digest");
  assert.equal(classifyAssetFetchFailure(new TypeError("Failed to fetch")), "network-or-blocked");
  assert.equal(classifyAssetFetchFailure(new Error("assetBaseUrl must be absolute")), "invalid-url");
});

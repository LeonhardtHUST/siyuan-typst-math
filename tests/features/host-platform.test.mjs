import test from "node:test";
import assert from "node:assert/strict";
import { hasNativeMobilePrint, isMobileFrontend, readHostFrontend } from "../../src/features/host-platform.ts";

const root = (value) => ({ getAttribute(name) { assert.equal(name, "data-frontend"); return value; } });

test("uses SiYuan's frontend marker or public API rather than OS and user-agent", () => {
  assert.equal(readHostFrontend(root("browser-mobile"), () => { throw Error("should not consult fallback"); }), "browser-mobile");
  assert.equal(readHostFrontend(root(null), () => "mobile"), "mobile");
  assert.equal(readHostFrontend(root("android"), () => "desktop"), "desktop");
  assert.equal(readHostFrontend(null, () => { throw Error("not initialized"); }), undefined);
  assert.equal(isMobileFrontend("browser-mobile"), true);
  assert.equal(isMobileFrontend("mobile"), true);
  assert.equal(isMobileFrontend("desktop"), false);
});

test("native print capability requires the corresponding live bridge, without calling it", () => {
  const withContainer = (container, bridges) => ({ siyuan: { config: { system: { container } } }, ...bridges });
  const print = () => { throw Error("capability checks must never call the printer"); };
  const android = { JSAndroid: { print } };
  const ios = { webkit: { messageHandlers: { print: { postMessage: print } } } };
  assert.equal(hasNativeMobilePrint(withContainer("android", android)), true);
  assert.equal(hasNativeMobilePrint(withContainer("ios", ios)), true);
  assert.equal(hasNativeMobilePrint(withContainer("ios", android)), false);
  assert.equal(hasNativeMobilePrint(withContainer("android", {})), false);
  assert.equal(hasNativeMobilePrint(withContainer("docker", ios)), false);
  assert.equal(hasNativeMobilePrint(withContainer("harmony", android)), false);
  assert.equal(hasNativeMobilePrint(undefined), false);
});

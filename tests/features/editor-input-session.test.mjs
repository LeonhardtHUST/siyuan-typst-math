import assert from "node:assert/strict";
import test from "node:test";
import { installEditorInput } from "../../src/features/editor-input/installer.ts";
import {
  createSessionRegistry,
  isFormulaSessionValid,
} from "../../src/features/editor-input/session.ts";
import { formulaSessionTtlMs } from "../../src/features/editor-input/symbol-shortcut.ts";

test("session TTL is exclusive and registry changes are explicit", () => {
  let clock = 1000;
  const registry = createSessionRegistry({ now: () => clock });
  const element = { isConnected: true, getAttribute: () => null };
  const session = registry.register({ element, kind: "inline", symbols: "$$", origin: "shortcut" });
  const panel = {}, textarea = {};
  registry.associatePanel(session, panel, textarea);
  for (const node of [panel, textarea]) assert.equal(registry.byPanel(node), session);
  assert.equal(registry.byPanel({}), null);
  assert.equal(registry.byElement(element), session);
  clock += formulaSessionTtlMs - 1;
  assert.equal(registry.isValid(session), true);
  clock++;
  assert.equal(registry.isValid(session), false);
  assert.equal(isFormulaSessionValid(null), false);
  assert.equal(isFormulaSessionValid({ ...session, element: null }), false);
  assert.equal(registry.size(), 1);
  assert.equal(registry.consume(session), true);
  assert.equal(registry.byElement(element), null);
  const second = registry.register({ element, kind: "block", symbols: "￥￥", origin: "host" });
  assert.equal(registry.invalidate(second), true);
  registry.clear();
  assert.equal(registry.size(), 0);
});

test("install is a no-op when the document lacks DOM capabilities", () => {
  const controller = installEditorInput(undefined, {
    settings: () => ({ autoInlineMath: true, restoreSymbols: true }),
    protyleOf: () => null,
  });
  controller.dispose();
  const controller2 = installEditorInput({}, {
    settings: () => ({ autoInlineMath: true, restoreSymbols: true }),
    protyleOf: () => null,
  });
  controller2.dispose();
});

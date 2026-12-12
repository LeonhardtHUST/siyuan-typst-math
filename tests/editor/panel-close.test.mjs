import assert from "node:assert/strict";
import test from "node:test";
import { installPanelCloseAnimation } from "../../src/editor/panel-close.ts";

for (const scenario of ["normal", "fallback", "replaced", "disposed", "queued"]) {
  test(`delayed native close: ${scenario}`, (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let clicks = 0;
    let current = true;
    const animation = { cancel() {} };
    // Node 24 ignores a boolean capture flag on removal. Model the browser overload.
    class Button extends EventTarget {
      removeEventListener(type, listener, options) {
        super.removeEventListener(type, listener, typeof options === "boolean" ? { capture: options } : options);
      }
    }
    const button = new Button();
    button.click = () => {
      if (button.dispatchEvent(new Event("click", { cancelable: true }))) clicks++;
    };
    const panel = {
      isConnected: true,
      contains: node => current && node === button,
      classList: { contains: () => false },
      animate: () => animation,
    };
    const dispose = installPanelCloseAnimation(panel, button);
    button.click();
    button.click();
    assert.equal(clicks, 0);
    const finish = animation.onfinish;
    if (scenario === "replaced") current = false;
    if (scenario === "normal" || scenario === "queued") finish();
    if (scenario === "disposed" || scenario === "queued") dispose();
    t.mock.timers.tick(221);
    t.mock.timers.tick(1);
    finish();
    t.mock.timers.tick(1);
    assert.equal(clicks, ["normal", "fallback"].includes(scenario) ? 1 : 0);
    dispose();
  });
}

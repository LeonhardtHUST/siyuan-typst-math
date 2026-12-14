import test from "node:test";
import assert from "node:assert/strict";
import { phoneControlsMedia } from "../../src/editor/control-density.ts";

test("desktop and tablet UAs never enlarge controls, even on narrow touch screens", () => {
  for (const ua of ["", "Windows NT 10.0; Win64; Touch", "Macintosh; Intel Mac OS X Mobile/15E148",
    "iPad; CPU OS 18 Mobile", "Linux; Android 14; Pixel Tablet", "Android Tablet Mobile", "Android Mobile Electron/33"]) {
    assert.equal(phoneControlsMedia(ua), "not all", ua);
  }
});

test("only narrow phones with a coarse primary pointer get touch sizing", () => {
  for (const ua of ["iPhone; CPU iPhone OS 17", "Linux; Android 14; Pixel 8) Chrome/130 Mobile Safari/537.36"]) {
    assert.equal(phoneControlsMedia(ua), "(pointer: coarse) and (max-width: 600px)");
  }
});

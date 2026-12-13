import test from "node:test";
import assert from "node:assert/strict";
import { docsActionHint, matchesDocsTrigger } from "../../src/editor/help-card.ts";
import { defaultEditorSettings, docsTriggers } from "../../src/features/settings/editor-settings.ts";

test("documentation hints follow the stored action and disabled state", () => {
  const expected = {
    click: "单击以查看文档", ctrlClick: "按住 Ctrl 单击以查看文档",
    altClick: "按住 Alt 单击以查看文档", shiftClick: "按住 Shift 单击以查看文档",
    metaClick: "按住 ⌘ 单击以查看文档",
  };
  for (const docsTrigger of docsTriggers) {
    const settings = { ...defaultEditorSettings, docsTrigger };
    assert.equal(docsActionHint(settings, true), expected[docsTrigger]);
    assert.match(docsActionHint(settings, false), /click/i);
  }
  assert.equal(docsActionHint({ ...defaultEditorSettings, ctrlDocs: false }, true), "点击下方链接以查看文档");
});

test("documentation gestures require exactly the configured modifiers, with Cmd as Ctrl alias", () => {
  for (let bits = 0; bits < 16; bits++) {
    const event = { ctrlKey: !!(bits & 1), metaKey: !!(bits & 2), altKey: !!(bits & 4), shiftKey: !!(bits & 8) };
    for (const trigger of docsTriggers) {
      const permitted = { click: [0], ctrlClick: [1, 2, 3], altClick: [4], shiftClick: [8], metaClick: [2] };
      assert.equal(matchesDocsTrigger(event, trigger), permitted[trigger].includes(bits), `${trigger}: modifier mask ${bits}`);
    }
  }
});

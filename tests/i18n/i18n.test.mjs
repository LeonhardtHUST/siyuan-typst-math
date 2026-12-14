import assert from "node:assert/strict";
import test from "node:test";
import {
  currentLocale,
  messageKeys,
  resetI18nWarningsForTesting,
  setLocaleForTesting,
  t,
} from "../../src/i18n/index.ts";

const withHostLanguage = (lang, run) => {
  const previous = globalThis.window;
  globalThis.window = { siyuan: { config: { lang } } };
  try {
    return run();
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
};

test("without a host the deterministic default stays zh_CN (tests, probes)", () => {
  setLocaleForTesting(null);
  delete globalThis.window;
  assert.equal(currentLocale(), "zh_CN");
  assert.equal(t("emptyFormula.hint"), "输入公式");
});

test("the host language selects zh_CN or en_US", () => {
  setLocaleForTesting(null);
  withHostLanguage("zh_CN", () => {
    assert.equal(currentLocale(), "zh_CN");
    assert.equal(t("emptyFormula.hint"), "输入公式");
  });
  withHostLanguage("zh-Hans", () => assert.equal(currentLocale(), "zh_CN"));
  withHostLanguage("en_US", () => {
    assert.equal(currentLocale(), "en_US");
    assert.equal(t("emptyFormula.hint"), "Type Formula");
  });
  withHostLanguage("fr_FR", () => assert.equal(currentLocale(), "en_US"));
  setLocaleForTesting("en_US");
  assert.equal(t("emptyFormula.hint"), "Type Formula");
  setLocaleForTesting(null);
});

test("zh_CN and en_US expose exactly the same key set", () => {
  assert.deepEqual(messageKeys("zh_CN"), messageKeys("en_US"));
  assert.ok(messageKeys("zh_CN").length > 30);
});

test("interpolation replaces known params and leaves unknown placeholders untouched", () => {
  setLocaleForTesting("en_US");
  assert.equal(t("common.saveFailed", { reason: "readback mismatch" }), "Save failed: readback mismatch");
  assert.match(t("diagnostic.missingPackage", { spec: "@preview/foo:1.2.3" }), /@preview\/foo:1\.2\.3/);
  assert.equal(t("common.saveFailed", { other: "x" }), "Save failed: {reason}");
  setLocaleForTesting(null);
});

test("missing keys fall back to en_US, then echo the key once", () => {
  resetI18nWarningsForTesting();
  setLocaleForTesting("zh_CN");
  const warnings = [];
  const previous = console.warn;
  console.warn = (message) => warnings.push(String(message));
  try {
    assert.equal(t("no.such.key"), "no.such.key");
    assert.equal(t("no.such.key"), "no.such.key");
  } finally {
    console.warn = previous;
    setLocaleForTesting(null);
  }
  assert.equal(warnings.length, 1, "the same missing key warns once");
  assert.match(warnings[0], /no\.such\.key/);
});

test("every message is single-language (no `中文 · English` concatenation)", () => {
  for (const key of messageKeys("zh_CN")) {
    const zh = t(key);
    assert.equal(typeof zh, "string");
    assert.doesNotMatch(zh, /\s·\s/, `${key} must not concatenate languages`);
  }
});

test("jsDelivr fallback notice includes the concrete failure in both languages", () => {
  const notice = () => t("settings.assets.fallbackNotice", { detail: "HTTP 404" });
  withHostLanguage("zh_CN", () => {
    assert.equal(notice(), "jsDelivr CDN 加载失败，静态文件服务临时由本服务器提供 (HTTP 404)");
  });
  withHostLanguage("en_US", () => {
    assert.equal(notice(), "Error occurred loading static assets from jsDelivr. Files are now provided by the SiYuan host server. (HTTP 404)");
  });
});

test("editor notices explain the specific action and never repeat the selected text", async () => {
  const { editorActionNotice } = await import("../../src/notifications.ts");
  withHostLanguage("zh_CN", () => {
    assert.match(editorActionNotice("completion-stale"), /光标.*重新选择补全项/);
    assert.match(editorActionNotice("wrap-failed:focus-failed"), /点回公式输入框/);
    assert.doesNotMatch(editorActionNotice("wrap-failed:private source"), /private source/);
  });
  withHostLanguage("en_US", () => {
    assert.match(editorActionNotice("completion-mismatch"), /undo/);
    assert.match(editorActionNotice("wrap-failed:stale-selection"), /selection changed/);
  });
});

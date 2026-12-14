import assert from "node:assert/strict";
import test from "node:test";
import { numberMarkers } from "../../src/editor/number-inlays.ts";
import { setLocaleForTesting } from "../../src/i18n/index.ts";

test("number inlays use original UTF-16 offsets and only authored row labels", () => {
  const first = "/* <eq:a> roman */", last = "/*<eq:b>*/";
  const source = '😀 x ' + first + ' \\ "/* <eq:string> */" \\ y /* <eq:not-end> */ + z ' + last;
  const markers = numberMarkers(source);
  assert.deepEqual(markers.map(({ start, end }) => source.slice(start, end)), [first, last]);
  assert.deepEqual(markers.map(m => m.hint), ["eq:a", "eq:b"]);
  assert.deepEqual(numberMarkers("x /* <eq:unfinished>"), []);
});

test("automatic row labels keep their full identity behind a localized hint", t => {
  t.after(() => setLocaleForTesting(null));
  const label = "eq:b20261214103000-7fg81qb-r3-2";
  for (const [locale, hint] of [["en_US", "Numbered"], ["zh_CN", "已编号"]]) {
    setLocaleForTesting(locale);
    const [auto, own] = numberMarkers("x /* <" + label + "> */ \\ y /* <eq:my-long-meaningful-label> */");
    assert.equal(auto.label, label);
    assert.equal(auto.hint, hint);
    assert.equal(own.hint, own.label);
  }
});

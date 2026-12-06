import assert from "node:assert/strict";
import test from "node:test";
import {
  describeComponentMatrix,
  planUpgrade,
  selectEngine,
} from "../../src/features/engine/matrix.ts";

const full = {
  id: "sdk-full",
  features: ["syntax", "macro", "package", "font", "multipage", "export"],
  components: { sdk: "0.6.1-rc3", compiler: "0.13.1", fonts: "v0.13.1" },
};
const limited = {
  id: "sdk-limited",
  features: ["syntax", "macro", "font"],
  components: { sdk: "0.5.0", compiler: "0.12.0", fonts: "v0.12.0" },
};

test("按特性选择引擎：覆盖全部需求才算可用", () => {
  const picked = selectEngine(["syntax", "export"], [limited, full]);
  assert.equal(picked.ok, true);
  assert.equal(picked.engine.id, "sdk-full");

  // 声明顺序优先：两个都满足时取第一个
  const first = selectEngine(["syntax"], [limited, full]);
  assert.equal(first.ok, true);
  assert.equal(first.engine.id, "sdk-limited");
});

test("没有任何引擎满足时返回缺失特性（而不是报错或静默降级）", () => {
  const picked = selectEngine(["syntax", "multipage"], [limited]);
  assert.equal(picked.ok, false);
  assert.equal(picked.reason, "missing-features");
  assert.deepEqual(picked.missing, ["multipage"]);

  const none = selectEngine(["syntax"], []);
  assert.equal(none.ok, false);
  assert.equal(none.reason, "no-engine");
});

test("版本号不参与选择：低版本但特性齐全的引擎也能被选中", () => {
  const older = { id: "older-but-complete", features: ["syntax", "export"], components: { sdk: "0.1.0", compiler: "0.9.0", fonts: "v0.9.0" } };
  const newer = { id: "newer-but-incomplete", features: ["syntax"], components: { sdk: "9.9.9", compiler: "9.9.9", fonts: "v9.9.9" } };
  const picked = selectEngine(["syntax", "export"], [newer, older]);
  assert.equal(picked.ok, true);
  assert.equal(picked.engine.id, "older-but-complete", "选择只看特性，不看版本大小");
});

test("升级必须原子配套：JS/WASM/字体三者同源", () => {
  const base = { target: full, rollback: limited, goldenSetPassed: true };
  assert.equal(planUpgrade({ ...base, jsSource: "a", wasmSource: "b", fontsSource: "a" }, limited.features).ok, false);
  const mixed = planUpgrade({ ...base, jsSource: "a", wasmSource: "b", fontsSource: "c" }, limited.features);
  assert.equal(mixed.reason, "not-atomic");
  assert.match(mixed.detail, /同一套件/);

  const ok = planUpgrade({ ...base, jsSource: "pkg@x", wasmSource: "pkg@x", fontsSource: "pkg@x" }, limited.features);
  assert.equal(ok.ok, true);
  assert.equal(ok.target.id, "sdk-full");
});

test("升级必须有回退目标且黄金集通过", () => {
  const base = { target: full, jsSource: "s", wasmSource: "s", fontsSource: "s", goldenSetPassed: true };
  const noRollback = planUpgrade({ ...base, rollback: null }, limited.features);
  assert.equal(noRollback.reason, "no-rollback");

  const failed = planUpgrade({ ...base, rollback: limited, goldenSetPassed: false }, limited.features);
  assert.equal(failed.reason, "golden-set-failed");
  assert.match(failed.detail, /黄金集/);
});

test("升级不得丢能力：目标引擎必须覆盖当前全部特性", () => {
  const narrow = { id: "narrow", features: ["syntax"], components: full.components };
  const decision = planUpgrade(
    { target: narrow, jsSource: "s", wasmSource: "s", fontsSource: "s", rollback: limited, goldenSetPassed: true },
    ["syntax", "export"],
  );
  assert.equal(decision.ok, false);
  assert.equal(decision.reason, "missing-feature");
  assert.match(decision.detail, /export/);
});

test("组件矩阵只展示不比较", () => {
  const rows = describeComponentMatrix([full, limited]);
  assert.deepEqual(rows.map((row) => row.id), ["sdk-full", "sdk-limited"]);
  assert.equal(rows[0].compiler, "0.13.1");
  // 返回结构里没有"更大/更新"这类派生字段
  assert.deepEqual(Object.keys(rows[0]).sort(), ["compiler", "fonts", "id", "sdk"]);
});

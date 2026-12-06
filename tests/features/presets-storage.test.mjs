import assert from "node:assert/strict";
import test from "node:test";
import {
  migratePresetPayload,
  presetSchemaVersion,
  readPresetLayers,
  serializePresetState,
} from "../../src/features/presets/storage.ts";

test("v0（裸 preamble）迁移到当前版本，落到 global 层", () => {
  const migrated = migratePresetPayload({ preamble: "#let a = 1" });
  assert.equal(migrated.ok, true);
  assert.equal(migrated.migratedFrom, 0);
  assert.deepEqual(migrated.state.layers, { global: { preamble: "#let a = 1" } });
  assert.equal(migrated.state.version, presetSchemaVersion);
});

test("v1（globalPreamble / documentPreamble）迁移到分层结构", () => {
  const migrated = migratePresetPayload({ version: 1, globalPreamble: "#let g = 1", documentPreamble: "#let d = 2" });
  assert.equal(migrated.ok, true);
  assert.equal(migrated.migratedFrom, 1);
  assert.deepEqual(migrated.state.layers, {
    global: { preamble: "#let g = 1" },
    document: { preamble: "#let d = 2" },
  });
});

test("v2 直接通过并保留宏", () => {
  const migrated = migratePresetPayload({ version: 2, layers: { formula: { preamble: "#let x = 1", macros: { x: "1" } } } });
  assert.equal(migrated.ok, true);
  assert.equal(migrated.migratedFrom, null);
  assert.deepEqual(migrated.state.layers.formula, { preamble: "#let x = 1", macros: { x: "1" } });
});

test("更高版本一律拒绝（不猜测）", () => {
  const migrated = migratePresetPayload({ version: 99, layers: {} });
  assert.equal(migrated.ok, false);
  assert.match(migrated.reason, /更高版本/);
});

test("非法结构整体拒绝，不产生半迁移结果", () => {
  for (const bad of [null, "x", [], { version: "2" }, { version: 2 }, { version: 2, layers: [] }, { version: 2, layers: { global: 1 } }, { version: 1, globalPreamble: 42 }, {}]) {
    const migrated = migratePresetPayload(bad);
    assert.equal(migrated.ok, false, JSON.stringify(bad));
  }
});

test('reject ambiguous versions or unsupported fields instead of silently discarding data', () => {
  for (const value of [
    {version:0,layers:{}},{version:-1,layers:{}},{version:2.1,layers:{}},
    {preamble:'valid',scoped:[]},{version:1,globalPreamble:'valid',note:'preserve'},
    {version:2,layers:{global:{macros:null}}},{version:3,layers:{global:{macros:[]}}},
    {version:2,layers:{},scoped:[]},
    {version:3,layers:{legacy:{preamble:'preserve'}}},
    {version:3,layers:{global:{processor:'preserve'}}},
    {version:3,layers:{},scoped:[{scope:'document',target:{kind:'document',id:'doc'},metadata:'preserve'}]},
  ]) assert.deepEqual(migratePresetPayload(value).ok,false);
  const literal=JSON.parse('{"version":3,"layers":{"global":{"macros":{"__proto__":"literal"}}}}');
  const decoded=migratePresetPayload(literal);
  assert.equal(decoded.ok,true);
  assert.deepEqual(JSON.parse(serializePresetState(decoded.state)),{...literal,version:presetSchemaVersion});
});

test('v4 explicitly supports named processors, inherited absence and target-local opt-out', () => {
  const layers={global:{processor:'decorate-eq'}};
  const scoped=[{scope:'formula',target:{kind:'formula',id:'f'},processor:null}];
  assert.equal(migratePresetPayload({version:3,layers,scoped}).ok,false);
  for(const processor of ['frame(x)','pin','s','a.b',true]) {
    assert.equal(migratePresetPayload({version:4,layers:{global:{processor}}}).ok,false);
  }
  const parsed=migratePresetPayload({version:4,layers,scoped});
  assert.equal(parsed.ok,true);
  assert.deepEqual(readPresetLayers(serializePresetState(parsed.state)),[{scope:'global',processor:'decorate-eq'},...scoped]);
});

test("迁移幂等：序列化后再迁移结果相同", () => {
  const once = migratePresetPayload({ preamble: "#let a = 1" });
  assert.equal(once.ok, true);
  const json = serializePresetState(once.state);
  const twice = migratePresetPayload(JSON.parse(json));
  assert.equal(twice.ok, true);
  assert.deepEqual(twice.state, once.state);
  assert.equal(serializePresetState(twice.state), json);
});

test("序列化：键顺序稳定（scope 顺序 + 宏名排序）", () => {
  const json = serializePresetState({
    version: presetSchemaVersion,
    layers: {
      document: { preamble: "#let d = 1" },
      global: { macros: { b: "2", a: "1" } },
    },
  });
  assert.equal(json, JSON.stringify({
    version: presetSchemaVersion,
    layers: { global: { macros: { a: "1", b: "2" } }, document: { preamble: "#let d = 1" } },
  }));
});

test("readPresetLayers：坏 JSON 返回 null，好数据返回层数组", () => {
  assert.equal(readPresetLayers("not json"), null);
  assert.equal(readPresetLayers(JSON.stringify({ version: 99 })), null);
  const layers = readPresetLayers(JSON.stringify({ preamble: "#let a = 1" }));
  assert.deepEqual(layers, [{ scope: "global", preamble: "#let a = 1" }]);
});

test("v3：scoped 层可读写，且结构非法时整体拒绝（不半迁移）", () => {
  const payload = {
    version: 3,
    layers: { global: { preamble: "G" } },
    scoped: [
      { scope: "document", target: { kind: "document", id: "docA" }, preamble: "DOC-A" },
      { scope: "formula", target: { kind: "formula", id: "b1" }, macros: { m: "1" } },
    ],
  };
  const layers = readPresetLayers(JSON.stringify(payload));
  assert.ok(layers);
  assert.deepEqual(layers.map((layer) => layer.preamble ?? null), ["G", "DOC-A", null]);
  assert.deepEqual(layers[2].target, { kind: "formula", id: "b1" });

  // 迁移后序列化应保留 scoped（幂等）
  const migrated = migratePresetPayload(payload);
  assert.equal(migrated.ok, true);
  const roundTrip = migratePresetPayload(JSON.parse(serializePresetState(migrated.state)));
  assert.equal(roundTrip.ok, true);
  assert.equal(roundTrip.state.scoped.length, 2);

  // 非法结构：必须整体拒绝
  for (const bad of [
    { version: 3, layers: {}, scoped: "not-array" },
    { version: 3, layers: {}, scoped: [{ scope: "document", target: { kind: "document" } }] },
    { version: 3, layers: {}, scoped: [{ scope: "document", target: { kind: "weird", id: "x" } }] },
    { version: 3, layers: {}, scoped: [{ scope: "nonsense", target: { kind: "document", id: "x" } }] },
  ]) {
    assert.equal(migratePresetPayload(bad).ok, false, JSON.stringify(bad));
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { formatPresetMacroDefinitions, planInvalidation, preparePresetMacros, referencedMacros } from "../../src/features/presets/invalidation.ts";

const macroNames = ["RR", "NN", "grad"];

test("引用检测：只报真正出现的宏，按字典序", () => {
  assert.deepEqual(referencedMacros("RR + NN", macroNames), ["NN", "RR"]);
  assert.deepEqual(referencedMacros("RR + 1", macroNames), ["RR"]);
  assert.deepEqual(referencedMacros("x + 1", macroNames), []);
  assert.deepEqual(referencedMacros("RRset", macroNames), [], "前缀相同的其它标识符不算引用");
  assert.deepEqual(referencedMacros("", macroNames), []);
});

test('shared transitive dependencies emit once before dependent expressions', () => {
  const macros={Outer:'Middle + Bias',Middle:'Carrier + Bias',Carrier:'2',Bias:'1',Unused:'9',dif:'math.dif'};
  const prepared=preparePresetMacros('Outer + dif + math.Unused',macros);
  assert.deepEqual(prepared.map(x=>x.name),['Bias','Carrier','Middle','Outer','dif']);
  assert.match(formatPresetMacroDefinitions(prepared),/#let Carrier = 2\n#let Middle = Carrier \+ Bias/);
  assert.deepEqual(preparePresetMacros('Outer + dif + math.Unused',{...macros,Unused:'42'}),prepared);
  assert.deepEqual(referencedMacros('..Carrier + math.Bias',Object.keys(macros)),['Carrier']);
});

test('mutual references remain finite; very long chains avoid JavaScript recursion', () => {
  assert.deepEqual(preparePresetMacros('Outer',{Outer:'Inner', Inner:'Outer'}).map(x=>x.name),['Inner','Outer']);
  const size=12000;
  const macros=Object.fromEntries(Array.from({length:size},(_,i)=>[`m${i}`,i+1===size?'0':`m${i+1}`]));
  const result=preparePresetMacros('m0',macros);
  assert.equal(result.length,size);
  assert.equal(result[0].name,`m${size-1}`);
  assert.equal(result.at(-1).name,'m0');
});

test("精确失效：只丢弃引用变更宏的条目", () => {
  const entries = [
    { key: "k1", source: "RR + 1" },
    { key: "k2", source: "x + 1" },
    { key: "k3", source: "NN * 2" },
    { key: "k4", source: "NN + RR" },
  ];
  const plan = planInvalidation(entries, { changedMacros: ["RR"], preambleChanged: false, macroNames });
  assert.deepEqual(plan.invalidatedKeys, ["k1", "k4"]);
  assert.deepEqual(plan.keptKeys, ["k2", "k3"], "不引用 RR 的条目保持缓存");
  assert.equal(plan.wholesaleReason, null);
});

test("preamble 文本变化 → 整体失效并给出理由", () => {
  const entries = [{ key: "k1", source: "x + 1" }, { key: "k2", source: "RR" }];
  const plan = planInvalidation(entries, { changedMacros: [], preambleChanged: true, macroNames });
  assert.deepEqual(plan.invalidatedKeys, ["k1", "k2"]);
  assert.deepEqual(plan.keptKeys, []);
  assert.match(plan.wholesaleReason, /preamble/);
});

test("没有变更时不失效任何条目", () => {
  const entries = [{ key: "k1", source: "RR + 1" }, { key: "k2", source: "x" }];
  const plan = planInvalidation(entries, { changedMacros: [], preambleChanged: false, macroNames });
  assert.deepEqual(plan.invalidatedKeys, []);
  assert.deepEqual(plan.keptKeys, ["k1", "k2"]);
});

test("空条目列表安全", () => {
  const plan = planInvalidation([], { changedMacros: ["RR"], preambleChanged: false, macroNames });
  assert.deepEqual([plan.invalidatedKeys, plan.keptKeys, plan.wholesaleReason], [[], [], null]);
});

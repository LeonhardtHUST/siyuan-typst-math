import assert from "node:assert/strict";
import test from "node:test";
import {
  describeMathBackendMatrix,
  lightBackendForbiddenFeatures,
  selectMathBackend,
} from "../../src/features/engine/matrix.ts";

// OPT-ARCH-01：数学后端选择层的契约测试。
// 这里钉死四件事：同族隔离、声明顺序、轻量后端不得吞高级需求、版本不参与选择。

const katexHost = {
  id: "katex-host",
  family: "tex",
  features: ["syntax", "macro", "mhchem", "cjk"],
  outputs: ["html", "mathml"],
  version: "0.19.0",
  weight: "full",
};
const temml = {
  id: "temml",
  family: "tex",
  features: ["syntax", "macro", "mhchem"],
  outputs: ["html", "mathml"],
  version: "0.14.0",
  weight: "full",
};
const typlet = {
  id: "typlet",
  family: "typst",
  features: ["syntax", "macro", "cjk"],
  outputs: ["mathml", "html"],
  version: "0.2.0",
  weight: "light",
};
const typstWorker = {
  id: "typst-worker",
  family: "typst",
  features: ["syntax", "macro", "cjk", "advanced", "document"],
  outputs: ["svg"],
  version: "0.6.1-rc3",
  weight: "full",
};
const registry = [katexHost, temml, typlet, typstWorker];

test("同族隔离：TeX 意图不会选到 Typst 后端，反之亦然", () => {
  const tex = selectMathBackend("tex", ["syntax"], registry);
  assert.equal(tex.ok, true);
  assert.equal(tex.backend.family, "tex");
  assert.equal(tex.backend.id, "katex-host");

  const typst = selectMathBackend("typst", ["syntax"], registry);
  assert.equal(typst.ok, true);
  assert.equal(typst.backend.family, "typst");
  assert.equal(typst.backend.id, "typlet");

  // 只有另一族后端时，明确返回 no-backend，而不是跨族凑一个。
  const onlyTypst = selectMathBackend("tex", ["syntax"], [typlet, typstWorker]);
  assert.equal(onlyTypst.ok, false);
  assert.equal(onlyTypst.reason, "no-backend");
  assert.deepEqual(onlyTypst.missing, ["syntax"]);
});

test("声明顺序优先：同族都满足时取第一个（稳定、可预测）", () => {
  const first = selectMathBackend("tex", ["syntax"], [temml, katexHost]);
  assert.equal(first.ok, true);
  assert.equal(first.backend.id, "temml");

  const reordered = selectMathBackend("tex", ["syntax"], [katexHost, temml]);
  assert.equal(reordered.backend.id, "katex-host");
});

test("轻量后端不得覆盖高级需求：即使它自称支持 advanced 也 fail-closed", () => {
  const overclaiming = {
    ...typlet,
    id: "typlet-overclaim",
    features: ["syntax", "macro", "cjk", "advanced", "document"],
  };
  const advanced = selectMathBackend("typst", ["syntax", "advanced"], [overclaiming, typstWorker]);
  assert.equal(advanced.ok, true);
  assert.equal(advanced.backend.id, "typst-worker", "高级需求必须落到完整 Worker");

  const document = selectMathBackend("typst", ["document"], [overclaiming, typstWorker]);
  assert.equal(document.backend.id, "typst-worker");

  // 只有自称能干的轻量后端时，不能返回它，必须报缺失。
  const onlyLight = selectMathBackend("typst", ["syntax", "advanced"], [overclaiming]);
  assert.equal(onlyLight.ok, false);
  assert.equal(onlyLight.reason, "unsupported-features");
  assert.ok(onlyLight.missing.includes("advanced") || onlyLight.missing.includes("document"));

  assert.deepEqual([...lightBackendForbiddenFeatures], ["advanced", "document"]);
});

test("缺失特性可解释：返回最能说明问题的最小缺失集合", () => {
  const noChem = selectMathBackend("typst", ["syntax", "mhchem"], [typlet]);
  assert.equal(noChem.ok, false);
  assert.equal(noChem.reason, "unsupported-features");
  assert.deepEqual(noChem.missing, ["mhchem"]);

  const withWorker = selectMathBackend("typst", ["syntax", "mhchem"], [typlet, typstWorker]);
  // typst-worker 声明里没有 mhchem，所以仍然没有后端能覆盖全部需求。
  assert.equal(withWorker.ok, false);
  assert.deepEqual(withWorker.missing, ["mhchem"]);
});

test("版本号不参与选择：旧版本但特性齐全的后端也能被选中", () => {
  const older = { ...typlet, id: "typlet-old", version: "0.0.1" };
  const newerIncomplete = { ...typlet, id: "typlet-new", version: "9.9.9", features: ["syntax"] };
  const picked = selectMathBackend("typst", ["syntax", "cjk"], [newerIncomplete, older]);
  assert.equal(picked.ok, true);
  assert.equal(picked.backend.id, "typlet-old", "选择只看特性，不看版本大小");
});

test("需求为空时取同族第一个后端（不空转、不报错）", () => {
  const tex = selectMathBackend("tex", [], registry);
  assert.equal(tex.ok, true);
  assert.equal(tex.backend.id, "katex-host");
});

test("审计视图只输出声明值，不做跨版本比较", () => {
  const rows = describeMathBackendMatrix(registry);
  assert.equal(rows.length, registry.length);
  const typletRow = rows.find((row) => row.id === "typlet");
  assert.equal(typletRow.weight, "light");
  assert.deepEqual(typletRow.outputs, ["mathml", "html"]);
  // 拷贝语义：改返回值不污染描述符本身。
  typletRow.features.push("advanced");
  assert.equal(typlet.features.includes("advanced"), false);
});

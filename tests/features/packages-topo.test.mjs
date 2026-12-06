import assert from "node:assert/strict";
import test from "node:test";
import { resolveInstallOrder } from "../../src/features/packages/topo.ts";

const digest = (ch) => ch.repeat(64);
const spec = (name, version = "1.0.0") => ({ namespace: "preview", name, version });

test("依赖先装：根包在依赖之后，顺序稳定", () => {
  const lock = {
    version: 1,
    packages: [
      { spec: spec("cetz"), sha256: digest("a"), sizeBytes: 1, dependencies: [spec("oxifmt"), spec("numic")] },
      { spec: spec("oxifmt"), sha256: digest("b"), sizeBytes: 1, dependencies: [] },
      { spec: spec("numic"), sha256: digest("c"), sizeBytes: 1, dependencies: [spec("oxifmt")] },
    ],
  };
  const result = resolveInstallOrder(lock, [spec("cetz")]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.order.map((entry) => entry.spec.name), ["oxifmt", "numic", "cetz"]);
  // 幂等：同样输入同样输出
  assert.deepEqual(resolveInstallOrder(lock, [spec("cetz")]).order.map((e) => e.spec.name), ["oxifmt", "numic", "cetz"]);
});

test("根包不在锁里 → missing-dependency", () => {
  const result = resolveInstallOrder({ version: 1, packages: [] }, [spec("nope")]);
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing-dependency");
});

test("循环 → cycle（并报出链路）", () => {
  const lock = {
    version: 1,
    packages: [
      { spec: spec("a"), sha256: digest("a"), sizeBytes: 1, dependencies: [spec("b")] },
      { spec: spec("b"), sha256: digest("b"), sizeBytes: 1, dependencies: [spec("a")] },
    ],
  };
  const result = resolveInstallOrder(lock, [spec("a")]);
  assert.equal(result.ok, false);
  assert.equal(result.reason, "cycle");
  assert.match(result.detail, /preview\/a@1\.0\.0/);
});

test("过深 → too-deep", () => {
  const chain = (n) => ({
    version: 1,
    packages: Array.from({ length: n }, (_, i) => ({
      spec: spec(`p${i}`), sha256: digest("d"), sizeBytes: 1,
      dependencies: i + 1 < n ? [spec(`p${i + 1}`)] : [],
    })),
  });
  assert.equal(resolveInstallOrder(chain(3), [spec("p0")], 5).ok, true);
  const deep = resolveInstallOrder(chain(8), [spec("p0")], 3);
  assert.equal(deep.ok, false);
  assert.equal(deep.reason, "too-deep");
});

test("多个根包共享依赖只装一次", () => {
  const lock = {
    version: 1,
    packages: [
      { spec: spec("x"), sha256: digest("a"), sizeBytes: 1, dependencies: [spec("common")] },
      { spec: spec("y"), sha256: digest("b"), sizeBytes: 1, dependencies: [spec("common")] },
      { spec: spec("common"), sha256: digest("c"), sizeBytes: 1, dependencies: [] },
    ],
  };
  const result = resolveInstallOrder(lock, [spec("x"), spec("y")]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.order.map((entry) => entry.spec.name), ["common", "x", "y"]);
});

test("没有根包 → no-roots", () => {
  assert.equal(resolveInstallOrder({ version: 1, packages: [] }, []).reason, "no-roots");
});

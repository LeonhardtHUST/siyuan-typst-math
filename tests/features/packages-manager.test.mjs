import assert from "node:assert/strict";
import test from "node:test";
import {
  describeFetchPlan,
  detectDependencyCycle,
  exceedsDepth,
  packageKey,
  packageScope,
  validateArchive,
  verifyLockedPackages,
} from "../../src/features/packages/manager.ts";

const digest = (ch) => ch.repeat(64);
const spec = (name, version = "1.0.0") => ({ namespace: "preview", name, version });

const lock = {
  version: 1,
  packages: [
    { spec: spec("cetz"), sha256: digest("a"), sizeBytes: 1000, dependencies: [spec("oxifmt")] },
    { spec: spec("oxifmt"), sha256: digest("b"), sizeBytes: 100 },
  ],
};

test("锁校验：精确版本 + 摘要 + 依赖齐全才通过", () => {
  const ok = verifyLockedPackages([spec("cetz")], lock);
  assert.equal(ok.ok, true);
  assert.equal(ok.entries.length, 1);

  const ranged = verifyLockedPackages([spec("cetz", "^1.0.0")], lock);
  assert.equal(ranged.ok, false);
  assert.equal(ranged.reason, "unpinned-version");
  assert.match(ranged.detail, /精确版本/);

  const missing = verifyLockedPackages([spec("cetz")], { version: 1, packages: [lock.packages[0]] });
  assert.equal(missing.ok, false, "依赖缺失应拒绝");
  assert.equal(missing.reason, "missing-dependency");

  const badDigest = verifyLockedPackages([spec("cetz")], {
    version: 1,
    packages: [{ spec: spec("cetz"), sha256: "xyz", sizeBytes: 1, dependencies: [] }],
  });
  assert.equal(badDigest.ok, false);
  assert.equal(badDigest.reason, "missing-digest");
});

test("取包计划：缓存命中 / 需下载 / 离线缺失（带可操作提示）", () => {
  const entries = lock.packages;
  const plan = describeFetchPlan(entries, { available: new Set([packageKey(entries[1].spec)]), online: true, cacheDir: "/cache" });
  assert.deepEqual(plan.map((item) => item.action), ["download", "cached"]);

  const offline = describeFetchPlan(entries, { available: new Set(), online: false, cacheDir: "/cache" });
  assert.deepEqual(offline.map((item) => item.action), ["offline-missing", "offline-missing"]);
  assert.match(offline[0].hint, /离线且本地没有/);
  assert.match(offline[0].hint, /\/cache\/preview\/cetz\/1\.0\.0\//);
});

test("循环检测：自环、互环都能报出来，无环返回 null", () => {
  const cyclic = {
    version: 1,
    packages: [
      { spec: spec("a"), sha256: digest("a"), sizeBytes: 1, dependencies: [spec("b")] },
      { spec: spec("b"), sha256: digest("b"), sizeBytes: 1, dependencies: [spec("a")] },
    ],
  };
  const cycle = detectDependencyCycle(cyclic);
  assert.ok(cycle);
  assert.ok(cycle.includes(packageKey(spec("a"))) && cycle.includes(packageKey(spec("b"))));
  assert.equal(detectDependencyCycle(lock), null);
});

test("依赖过深：超过上限返回该链", () => {
  const chain = (n) => ({
    version: 1,
    packages: Array.from({ length: n }, (_, i) => ({
      spec: spec(`p${i}`),
      sha256: digest("c"),
      sizeBytes: 1,
      dependencies: i + 1 < n ? [spec(`p${i + 1}`)] : [],
    })),
  });
  assert.equal(exceedsDepth(chain(3), spec("p0"), 5), null);
  const deep = exceedsDepth(chain(6), spec("p0"), 3);
  assert.ok(deep);
  assert.equal(deep.length, 4, "深度 4 时超过上限 3");
});

test("归档校验：空/超大/文件数/摘要不符", () => {
  const base = { bytes: 100, fileCount: 1, sha256: digest("a"), expectedSha256: digest("a"), maxBytes: 1000, maxFiles: 10 };
  assert.equal(validateArchive(base).ok, true);
  assert.equal(validateArchive({ ...base, bytes: 0 }).reason, "empty");
  assert.equal(validateArchive({ ...base, bytes: 2000 }).reason, "too-large");
  assert.equal(validateArchive({ ...base, fileCount: 99 }).reason, "too-many-files");
  assert.equal(validateArchive({ ...base, sha256: digest("b") }).reason, "digest-mismatch");
});

test("文档隔离：不同文档/不同摘要的作用域不同", () => {
  const a = packageScope("doc-a", spec("cetz"), digest("a"));
  const b = packageScope("doc-b", spec("cetz"), digest("a"));
  const other = packageScope("doc-a", spec("cetz"), digest("b"));
  assert.notEqual(a, b, "不同文档必须隔离");
  assert.notEqual(a, other, "同一文档不同摘要也要隔离");
  assert.match(a, /^docs\/doc-a\/packages\/preview\/cetz\/1\.0\.0\//);
});

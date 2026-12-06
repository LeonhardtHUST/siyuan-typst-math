import assert from "node:assert/strict";
import test from "node:test";
import { blockedTopLevelDirs, decideResourceAccess } from "../../src/features/resources/policy.ts";

test("用户内容可读：assets 与笔记本目录", () => {
  assert.equal(decideResourceAccess("data/assets/x.png").ok, true);
  assert.equal(decideResourceAccess("data/20240101000000-abcdefg/x.csv").ok, true);
  assert.equal(decideResourceAccess("data/notes.md").ok, true);
});

test("内核内部目录一律拒绝（复核指出的越权面）", () => {
  for (const dir of blockedTopLevelDirs) {
    const decision = decideResourceAccess(`data/${dir}/something.json`);
    assert.equal(decision.ok, false, dir);
    assert.equal(decision.reason, "kernel-internal");
  }
  // 大小写不敏感
  assert.equal(decideResourceAccess("data/.SiYuan/conf.json").ok, false);
});

test("穿越与空路径拒绝；非 data/ 一律拒绝", () => {
  assert.equal(decideResourceAccess("data/../etc/passwd").reason, "traversal");
  assert.equal(decideResourceAccess("").reason, "empty");
  assert.equal(decideResourceAccess("/etc/passwd").ok, false);
  assert.equal(decideResourceAccess("conf/conf.json").ok, false);
});

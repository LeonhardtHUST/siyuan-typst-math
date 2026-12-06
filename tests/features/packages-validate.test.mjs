import assert from "node:assert/strict";
import test from "node:test";
import { isPersistablePackage, validate_installed_package } from "../../src/features/packages/validate.ts";

const okFiles = [{ path: "lib.typ", base64: "AAAA" }];

test("合法包通过", () => {
  assert.equal(validate_installed_package({ name: "cetz", version: "0.3.4" }, okFiles), null);
  assert.equal(isPersistablePackage({ name: "a.b-c_d", version: "1.0.0" }, okFiles), true);
});

test("版本必须 semver：1.0 / v1.0.0 都被拒（否则会让 worker 初始化永久失败）", () => {
  assert.match(String(validate_installed_package({ name: "x", version: "1.0" }, okFiles)), /x\.y\.z/);
  assert.match(String(validate_installed_package({ name: "x", version: "v1.0.0" }, okFiles)), /x\.y\.z/);
  assert.match(String(validate_installed_package({ name: "x", version: "^1.0.0" }, okFiles)), /x\.y\.z/);
});

test("包名非法与命名空间非 preview 都被拒", () => {
  assert.match(String(validate_installed_package({ name: "-bad", version: "1.0.0" }, okFiles)), /包名不合法/);
  assert.match(String(validate_installed_package({ name: "a b", version: "1.0.0" }, okFiles)), /包名不合法/);
  assert.match(String(validate_installed_package({ namespace: "local", name: "x", version: "1.0.0" }, okFiles)), /preview/);
});

test("文件路径：绝对路径/穿越/重复/空内容都拒绝", () => {
  assert.match(String(validate_installed_package({ name: "x", version: "1.0.0" }, [{ path: "/etc/passwd", base64: "AA" }])), /相对路径/);
  // 任何 .. 都直接拒绝：规范化成 out.typ 会让越界看起来像合法
  assert.match(String(validate_installed_package({ name: "x", version: "1.0.0" }, [{ path: "../out.typ", base64: "AA" }])), /不能包含 \.\./);
  assert.match(String(validate_installed_package({ name: "x", version: "1.0.0" }, [{ path: "a/../b.typ", base64: "AA" }])), /不能包含 \.\./);
  assert.match(String(validate_installed_package({ name: "x", version: "1.0.0" }, [{ path: "a/./b.typ", base64: "AA" }, { path: "a/b.typ", base64: "BB" }])), /重复/);
  assert.match(String(validate_installed_package({ name: "x", version: "1.0.0" }, [{ path: "a.typ", base64: "" }])), /内容为空/);
  assert.match(String(validate_installed_package({ name: "x", version: "1.0.0" }, [])), /没有任何文件/);
});

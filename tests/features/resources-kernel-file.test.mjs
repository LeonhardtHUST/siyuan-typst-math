import assert from "node:assert/strict";
import test from "node:test";
import { classifyKernelFile, looksLikeKernelError, toWorkspacePath } from "../../src/features/resources/kernel-file.ts";

const bytesOf = (text) => new TextEncoder().encode(text);

test("内核错误响应才判缺失；合法 JSON 资源必须保留", () => {
  assert.equal(looksLikeKernelError(bytesOf('{"code":404,"msg":"cannot find file"}')).isError, true);

  // 合法 JSON 资源：没有 code/msg 形状
  assert.equal(looksLikeKernelError(bytesOf('{"a":1,"b":[2,3]}')).isError, false);
  // 有 code 但没有 msg
  assert.equal(looksLikeKernelError(bytesOf('{"code":1}')).isError, false);
  // 以 { 开头但不是 JSON
  assert.equal(looksLikeKernelError(bytesOf("{ not json")).isError, false);
  // 以 [ 开头的合法 JSON 数组
  assert.equal(looksLikeKernelError(bytesOf("[1,2,3]")).isError, false);
  // 中文 JSON
  assert.equal(looksLikeKernelError(bytesOf('{"名称":"测试"}')).isError, false);
});

test("classifyKernelFile：空内容与内核错误都拒绝，其它放行", () => {
  assert.equal(classifyKernelFile(new Uint8Array(0)).reason, "empty");
  assert.equal(classifyKernelFile(bytesOf('{"code":500,"msg":"boom"}')).reason, "kernel-error");

  const json = classifyKernelFile(bytesOf('{"x":1}'));
  assert.equal(json.ok, true, "合法 JSON 必须被当成文件内容");

  const png = classifyKernelFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  assert.equal(png.ok, true);
});

test("toWorkspacePath：相对 data/ 且不重复前缀，越界/绝对路径拒绝", () => {
  assert.equal(toWorkspacePath("assets/x.png"), "data/assets/x.png");
  assert.equal(toWorkspacePath("data/t.csv"), "data/t.csv");
  assert.equal(toWorkspacePath("./assets/y.png"), "data/assets/y.png");
  assert.equal(toWorkspacePath("a/b/c.typ"), "data/a/b/c.typ");

  assert.equal(toWorkspacePath("/etc/passwd"), null);
  assert.equal(toWorkspacePath("../secret"), null);
  assert.equal(toWorkspacePath("C:/Windows/x"), null);
  assert.equal(toWorkspacePath(""), null);
});

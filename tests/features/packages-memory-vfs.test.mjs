import assert from "node:assert/strict";
import test from "node:test";
import { MemoryAccessModel, MemoryPackageRegistry, packageRootPath } from "../../src/features/packages/memory-vfs.ts";

const bytes = (text) => new TextEncoder().encode(text);

test("access model：写入/读取/isFile/mtime，读取返回副本", () => {
  const model = new MemoryAccessModel();
  const mtime = new Date("2026-11-26T00:00:00Z");
  model.insertFile("/@memory/packages/preview/x/1.0.0/a.typ", bytes("abc"), mtime);
  assert.equal(model.isFile("/@memory/packages/preview/x/1.0.0/a.typ"), true);
  assert.equal(model.getMTime("/@memory/packages/preview/x/1.0.0/a.typ")?.toISOString(), mtime.toISOString());
  assert.deepEqual([...model.readAll("/@memory/packages/preview/x/1.0.0/a.typ")], [...bytes("abc")]);

  // 返回副本：改返回值不应影响内部存储
  const copy = model.readAll("/@memory/packages/preview/x/1.0.0/a.typ");
  copy[0] = 0x7a;
  assert.equal(new TextDecoder().decode(model.readAll("/@memory/packages/preview/x/1.0.0/a.typ")), "abc");

  assert.equal(model.isFile("/nope"), false);
  assert.equal(model.readAll("/nope"), undefined);
  assert.throws(() => model.insertFile("relative.typ", bytes("x")), /绝对路径/);
});

test("注册表：命中 preview 包时插入全部文件并返回根路径；二次解析命中缓存", () => {
  const model = new MemoryAccessModel();
  const registry = new MemoryPackageRegistry(model);
  registry.register({
    spec: { namespace: "preview", name: "demo", version: "0.1.0" },
    files: [
      { path: "typst.toml", bytes: bytes("[package]") },
      { path: "src/lib.typ", bytes: bytes("#let f = 1") },
    ],
    mtime: new Date("2026-11-26T00:00:00Z"),
  });

  const root = registry.resolve({ namespace: "preview", name: "demo", version: "0.1.0" });
  assert.equal(root, packageRootPath("preview", "demo", "0.1.0"));
  assert.deepEqual(model.list(`${root}/`), [`${root}/src/lib.typ`, `${root}/typst.toml`]);
  assert.equal(new TextDecoder().decode(model.readAll(`${root}/typst.toml`)), "[package]");

  // 二次解析不应重复插入（size 不变）
  const before = model.size;
  assert.equal(registry.resolve({ namespace: "preview", name: "demo", version: "0.1.0" }), root);
  assert.equal(model.size, before);
});

test("未注册的包与非 preview 命名空间返回 undefined（交给 Typst 报错，不编造空包）", () => {
  const model = new MemoryAccessModel();
  const registry = new MemoryPackageRegistry(model);
  registry.register({ spec: { namespace: "preview", name: "demo", version: "0.1.0" }, files: [] });
  assert.equal(registry.resolve({ namespace: "preview", name: "missing", version: "1.0.0" }), undefined);
  assert.equal(registry.resolve({ namespace: "local", name: "demo", version: "0.1.0" }), undefined);
  assert.equal(registry.resolve({ namespace: "preview", name: "demo" }), undefined);
  assert.equal(model.size, 0, "未命中时不应写入任何文件");
});

test("同 spec 重复注册以最后一次为准（版本内容变了要重新插入）", () => {
  const model = new MemoryAccessModel();
  const registry = new MemoryPackageRegistry(model);
  const spec = { namespace: "preview", name: "demo", version: "0.1.0" };
  registry.register({ spec, files: [{ path: "a.typ", bytes: bytes("v1") }] });
  const root = registry.resolve(spec);
  assert.equal(new TextDecoder().decode(model.readAll(`${root}/a.typ`)), "v1");

  registry.register({ spec, files: [{ path: "a.typ", bytes: bytes("v2") }] });
  const again = registry.resolve(spec);
  assert.equal(again, root, "根路径稳定");
  assert.equal(new TextDecoder().decode(model.readAll(`${again}/a.typ`)), "v2", "内容应更新");
});

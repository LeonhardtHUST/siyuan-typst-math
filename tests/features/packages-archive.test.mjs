import assert from "node:assert/strict";
import test from "node:test";
import { defaultExtractionLimits, planExtraction } from "../../src/features/packages/archive.ts";

const entry = (path, bytes = 10, extra = {}) => ({ path, uncompressedBytes: bytes, ...extra });

test("正常包：规范化路径、累计体积", () => {
  const plan = planExtraction([entry("pkg/./src/lib.typ"), entry("pkg/assets/a.png", 100), entry("pkg/typst.toml")]);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.files.map((file) => file.path), ["pkg/src/lib.typ", "pkg/assets/a.png", "pkg/typst.toml"]);
  assert.equal(plan.totalBytes, 120);
});

test("路径穿越、绝对路径、符号链接一律拒绝", () => {
  const traversal = planExtraction([entry("../../etc/passwd")]);
  assert.equal(traversal.ok, false);
  assert.equal(traversal.reason, "traversal");

  const absolute = planExtraction([entry("/etc/passwd")]);
  assert.equal(absolute.reason, "absolute-path");

  const windows = planExtraction([entry("C:\\\\Windows\\\\x.typ")]);
  assert.equal(windows.reason, "absolute-path");

  const symlink = planExtraction([entry("pkg/link.typ", 1, { isSymlink: true })]);
  assert.equal(symlink.reason, "symlink");
});

test("扩展名白名单：拒绝可执行/脚本类文件", () => {
  for (const bad of ["pkg/run.sh", "pkg/a.exe", "pkg/noext", "pkg/lib.so"]) {
    const plan = planExtraction([entry(bad)]);
    assert.equal(plan.ok, false, bad);
    assert.equal(plan.reason, "extension");
  }
  for (const good of ["pkg/a.typ", "pkg/b.TOML", "pkg/c.svg", "pkg/d.ttf"]) {
    assert.equal(planExtraction([entry(good)]).ok, true, good);
  }
});

test('preserve official extensionless attribution without opening arbitrary file types',()=>{
  const result=planExtraction([entry('./LICENSE'),entry('COPYING'),entry('NOTICE'),entry('main.typ')]);
  assert.equal(result.ok,true);
  assert.deepEqual(result.files.map(file=>file.path),['LICENSE','COPYING','NOTICE','main.typ']);
  for(const path of ['src/LICENSE','LICENSE.sh','COPYING.exe','noext','/LICENSE','../LICENSE'])assert.equal(planExtraction([entry(path)]).ok,false,path);
  assert.equal(planExtraction([entry('LICENSE',10,{isSymlink:true})]).reason,'symlink');
});

test("解压炸弹：单文件与总量上限都会拒绝", () => {
  const single = planExtraction([entry("pkg/huge.typ", defaultExtractionLimits.maxFileBytes + 1)]);
  assert.equal(single.ok, false);
  assert.equal(single.reason, "too-large-file");

  const total = planExtraction(
    [entry("pkg/a.typ", 80), entry("pkg/b.typ", 80)],
    { maxFiles: 10, maxFileBytes: 100, maxTotalBytes: 100 },
  );
  assert.equal(total.ok, false);
  assert.equal(total.reason, "too-large-total");
});

test("重复路径与空归档/空路径拒绝", () => {
  const duplicate = planExtraction([entry("pkg/a.typ"), entry("pkg/./a.typ")]);
  assert.equal(duplicate.reason, "duplicate-path");

  assert.equal(planExtraction([]).reason, "empty-path");
  assert.equal(planExtraction([entry("")]).reason, "empty-path");
  assert.equal(planExtraction([entry("pkg/\u0000bad.typ")]).reason, "empty-path");
});

test("文件数上限", () => {
  const many = Array.from({ length: 5 }, (_, i) => entry(`pkg/f${i}.typ`));
  const plan = planExtraction(many, { maxFiles: 3, maxFileBytes: 1024, maxTotalBytes: 10240 });
  assert.equal(plan.ok, false);
  assert.equal(plan.reason, "too-many-files");
});

import assert from "node:assert/strict";
import test from "node:test";
import { checkEntrypoint, parseTypstToml } from "../../src/features/packages/manifest.ts";

test("解析 typst.toml：name/version/entrypoint", () => {
  const parsed = parseTypstToml([
    "[package]",
    'name = "demo"',
    'version = "0.1.0"',
    'entrypoint = "src/main.typ"',
    'authors = ["Someone <a@b.c>"]',
    "",
    "[tool.something]",
    "whatever = 1",
  ].join("\n"));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.manifest.name, "demo");
  assert.equal(parsed.manifest.version, "0.1.0");
  assert.equal(parsed.manifest.entrypoint, "src/main.typ");
});

test("缺省 entrypoint 为 lib.typ；缺 [package] 节则拒绝", () => {
  const withDefault = parseTypstToml('[package]\nname = "x"\n');
  assert.equal(withDefault.ok, true);
  assert.equal(withDefault.manifest.entrypoint, "lib.typ");

  const noSection = parseTypstToml('name = "x"\n');
  assert.equal(noSection.ok, false);
  assert.equal(noSection.reason, "missing-package-section");
});

test("非法行与非法值明确报错（不静默忽略）", () => {
  const badLine = parseTypstToml("[package]\nthis is not toml\n");
  assert.equal(badLine.ok, false);
  assert.equal(badLine.reason, "bad-line");

  const badValue = parseTypstToml("[package]\nname = @oops\n");
  assert.equal(badValue.ok, false);
  assert.equal(badValue.reason, "bad-line");
});

test("entrypoint 越界/绝对路径拒绝", () => {
  const absolute = parseTypstToml('[package]\nentrypoint = "/etc/passwd"\n');
  assert.equal(absolute.ok, false);
  assert.equal(absolute.reason, "bad-entrypoint");

  const escape = parseTypstToml('[package]\nentrypoint = "../outside.typ"\n');
  assert.equal(escape.ok, false, "不能把越界入口静默改成包内另一个文件");
  assert.equal(escape.reason, "bad-entrypoint");
  assert.equal(parseTypstToml('[package]\nentrypoint = "C:/path.typ"').reason,'bad-entrypoint');
});

test('identity fields must be unique; quoted hash stays within the TOML value',()=>{
  assert.equal(parseTypstToml('[package]\nname = "a"\nname = "b"').reason,'bad-line');
  assert.equal(parseTypstToml('[package]\nname = "a"\n[package]\nversion = "1.0.0"').reason,'bad-line');
  const valid='[package]\nname = "a" # actual comment\nversion = "1.0.0"\ndescription = "fragment # remains quoted"';
  assert.equal(checkEntrypoint(['lib.typ'],valid,{name:'a',version:'1.0.0'}).ok,true);
  assert.equal(checkEntrypoint(['lib.typ'],valid,{name:'a',version:'1.0.1'}).reason,'manifest-identity');
  assert.equal(checkEntrypoint(['lib.typ'],null,{name:'a',version:'1.0.0'}).reason,'missing-manifest');
});

test('Universe multiline metadata arrays preserve exact identity and cannot swallow assignments',()=>{
  const template='[package]\nname = "demo"\nversion = "1.0.0"\nentrypoint = "main.typ"\n';
  const authors='authors = [ "Example #1", # comment\n  \'Second\',\n]\n';
  const checked=checkEntrypoint(['main.typ'],template+authors,{name:'demo',version:'1.0.0'});
  assert.equal(checked.ok,true);
  for(const malformed of ['authors = [\n"x"\n','authors = [\nversion = "2.0.0"\n]\n',
     'authors = ["x" "y"]\n','authors = [\n[package]\n]\n','authors = ["x"] stray\n']){
    assert.equal(parseTypstToml(template+malformed).reason,'bad-line');
  }
  assert.equal(parseTypstToml('[package]\nname = ["demo"]\n').reason,'bad-line');
});

test("checkEntrypoint：默认 lib.typ、显式 entrypoint、缺失与不存在", () => {
  assert.deepEqual(checkEntrypoint(["lib.typ", "typst.toml"], null), { ok: true, entrypoint: "lib.typ" });

  const explicit = checkEntrypoint(["typst.toml", "src/main.typ"], '[package]\nentrypoint = "src/main.typ"\n');
  assert.equal(explicit.ok, true);
  assert.equal(explicit.entrypoint, "src/main.typ");

  const missingDefault = checkEntrypoint(["typst.toml"], null);
  assert.equal(missingDefault.ok, false);
  assert.equal(missingDefault.reason, "missing-manifest");

  const missingEntry = checkEntrypoint(["typst.toml", "lib.typ"], '[package]\nentrypoint = "src/main.typ"\n');
  assert.equal(missingEntry.ok, false);
  assert.equal(missingEntry.reason, "missing-entrypoint");
  assert.match(missingEntry.detail, /src\/main\.typ/);

  const brokenManifest = checkEntrypoint(["lib.typ"], "not toml at all\n");
  assert.equal(brokenManifest.ok, false);
  assert.equal(brokenManifest.reason, "missing-manifest");
});

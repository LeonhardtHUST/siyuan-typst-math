import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";
import { buildCopilot, toolNames } from "../../scripts/build-copilot.mjs";

test("bundled SiYuan tools read fresh preferences and guard writes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "typst-tools-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await buildCopilot(dir);
  const documentId = "20261214120000-abcdefg";
  const blockId = "20261214120001-abcdefg";
  const settings = { mode: "typst-first", usage: { infinity: "oo" } };
  const tools = new Map();
  let writes = 0;
  let path = "/" + documentId + ".sy";
  const tree = { Type: "NodeDocument", ID: documentId, Children: [
    { Type: "NodeMathBlock", ID: blockId, Children: [{ Type: "NodeMathBlockContent", Data: "x" }] },
  ] };
  const siyuan = {
    plugin: { lifecycle: {} },
    agent: { registerCapability: (key, config, call) => tools.set(key, { config, call }) },
    storage: { list: () => [{ name: "settings.json" }], get: () => ({ json: () => settings }) },
    client: { fetch(route) {
      const reply = value => ({ status: 200, text: () => JSON.stringify(value) });
      if (route === "/api/file/getFile") return reply(tree);
      if (route === "/api/block/getBlockInfo") return reply({ code: 0, data: { rootID: documentId, box: blockId, path } });
      if (route === "/api/block/getBlockKramdown") return reply({ code: 0, data: { kramdown: "$$\nx\n$$" } });
      writes++;
      throw new Error("private note contents");
    } },
  };
  vm.runInNewContext(await readFile(join(dir, "kernel.js"), "utf8"), { siyuan, crypto });
  await siyuan.plugin.lifecycle.onload();
  assert.deepEqual([...tools.keys()], toolNames);
  assert.deepEqual([...tools.values()].map(({ config }) => config.title), ["查询公式和语言", "新建块公式", "编辑公式", "管理编号",
    "预览公式转换", "预览代码美化", "查询公式引用", "检查公式编号", "管理插件设置", "设置文档或公式语言", "导出公式", "查找数学符号",
    "查看文档符号", "追踪文档符号", "统计公式写法", "补全公式", "检查公式语法", "调试公式", "查看公式帮助",
    "跨文档搜索公式", "解析公式引用", "查询跨文档反链", "插入公式引用", "检查跨文档引用", "修复公式引用"]);
  for (const [key, { config }] of tools) {
    const skill = await readFile(join(dir, "skills", key, "SKILL.md"), "utf8");
    assert.ok(config.description.includes(skill.split("\n---\n")[1].trim()));
    assert.equal(config.effects.localWrite, ["formula_create", "formula_edit", "formula_number", "formula_settings", "formula_mode", "formula_export",
      "insert_equation_reference", "repair_equation_reference"].includes(key));
    assert.equal(config.inputSchema.additionalProperties, false);
  }
  for (const key of ["formula_context", "formula_edit", "formula_number"]) {
    assert.match(tools.get(key).config.description, /引用|反链/);
  }
  assert.match(tools.get("formula_number").config.description, /get_equation_backlinks.*inspect_equation_references/);
  const context = tools.get("formula_context").call;
  const edit = tools.get("formula_edit").call;
  const initial = await context({ blockId });
  assert.match(initial.referenceGuide.join(" "), /insert_equation_reference.*repair_equation_reference/);
  assert.equal(initial.typstPreferences.infinity, "oo");
  assert.equal(initial.rows[0].engine, "typst");
  const args = { documentId, blockId, revision: initial.rows[0].revision, slot: 0, engine: "typst", source: "y" };
  assert.equal((await edit(args)).applied, false);
  const preview = await edit({ ...args, source: "W_T(0)" });
  assert.equal(preview.warnings[0].start, 3);
  assert.equal(preview.source, "W_T(0)");
  assert.equal(writes, 0);
  assert.equal((await edit({ ...args, apply: "true" })).error, "invalid-arguments");
  assert.equal((await edit({ ...args, engine: "katex", apply: true })).error, "language-mismatch");
  settings.mode = "katex-first";
  assert.equal((await context({ documentId })).rows[0].engine, "katex");
  assert.equal((await edit({ ...args, apply: true })).error, "stale");
  settings.mode = "typst-first";
  assert.equal(writes, 0);
  assert.equal((await edit({ ...args, apply: true })).error, "unconfirmed");
  assert.equal(writes, 1);
  path = "/../" + documentId + ".sy";
  assert.equal((await context({ blockId })).error, "read-failed");
  assert.equal((await context({ path })).error, "invalid-arguments");
});

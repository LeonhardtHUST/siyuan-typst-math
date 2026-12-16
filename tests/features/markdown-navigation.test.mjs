import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { buildPortableZip } from "../../src/features/formula-export/portable-zip.ts";
import { installMarkdownNavigation } from "../../src/features/native-export/markdown.ts";
import { markdownNavigation } from "../../src/features/native-export/markdown-toc.ts";

const id = n => "20261215000000-" + String(n).padStart(7, "0");
const attr = n => '{: id="' + id(n) + '" updated="20261215000000"}';
const entry = (n, title = "式 (2)") => ({ blockId: id(n), anchor: "target-" + n, title, kind: "equation" });
const math = "$$\nx = x + 1\n$$";
const md = "# 标题\n\n" + math + "\n\n" + math + "\n";
const source = math + "\n" + attr(1) + "\n\n" + math + "\n" + attr(2);

test("native Markdown links retain metadata, container boundaries, tasks, duplicate equations and safe labels", () => {
  const header = "---\ntitle: Test\n---\n\n";
  const data = header + md + "\nA\n\nB\n\n- [ ] Read\n\n> Quote\n";
  const kramdown = [source, "{{{row", "A", attr(3), "B", attr(4), "}}}", attr(5), "- " + attr(6) + "[ ] Read",
    "  " + attr(7), attr(8), "> Quote", "> " + attr(9), ">", attr(10)].join("\n");
  const labels = [entry(2), entry(5, "定理 [T] <x>"), entry(7), entry(10), entry(11)];
  const updated = markdownNavigation(data, kramdown, labels, false);
  assert.ok(updated.startsWith(header + "# 标题\n"));
  assert.ok(updated.includes("定理 \\[T\\] &lt;x&gt;"));
  assert.ok(updated.includes(math + '\n\n<a id="target-2"></a>\n\n' + math));
  assert.ok(updated.includes('<a id="target-5"></a>\n\nA'));
  assert.ok(updated.includes('- [ ] <a id="target-7"></a>Read'));
  assert.ok(updated.includes('> <a id="target-10"></a>'));
  assert.equal(updated.includes("target-11"), false);
  assert.equal(markdownNavigation("y", "x\n"+attr(1), [entry(1)], false), "y");
  for (const delimiter of ["$$", "```"]) {
    const block = delimiter + "\n  x\n  " + delimiter;
    const result = markdownNavigation("- " + block, "- " + attr(1) + block, [entry(1)], false);
    assert.ok(result.includes('- <a id="target-1"></a>\n\n  ' + block));
  }
  assert.equal(markdownNavigation(updated, kramdown, labels, false), updated);
});

function readEntries(bytes) {
  const entries = new Map();
  const zip = Buffer.from(bytes);
  const end = zip.length - 22;
  let pos = zip.readUInt32LE(end + 16);
  while (pos < end) {
    assert.equal(zip.readUInt32LE(pos), 0x02014b50);
    const local = zip.readUInt32LE(pos + 42);
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    const path = zip.toString("utf8", pos + 46, pos + 46 + zip.readUInt16LE(pos + 28));
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + zip.readUInt32LE(pos + 20));
    entries.set(path, (zip.readUInt16LE(pos + 10) ? inflateRawSync(data) : data).toString());
    pos += 46 + zip.readUInt16LE(pos + 28) + zip.readUInt16LE(pos + 30) + zip.readUInt16LE(pos + 32);
  }
  return entries;
}

test("native content and ZIP hooks preserve original archives, assets and unrelated requests", async () => {
  const origin = "https://example.invalid";
  const zip = buildPortableZip(["示例.md", "assets/示例.md", "assets/plot.png"].map(path =>
    ({ path, data: Buffer.from(md) })), undefined, deflateRawSync);
  let uploaded, exports = 0, zipPath = "/export/note.md.zip";
  const reply = data => Response.json({code: 0, data});
  const original = async (path, init) => {
    if (path === "/api/block/getBlockInfo") return reply({rootID: id(0)});
    if (path === "/api/block/getBlockKramdown") return reply({ kramdown: source });
    if (path === "/api/file/putFile") {
      uploaded = init.body;
      return reply(null);
    }
    if (path === "/export/note.md.zip") return new Response(zip);
    exports++;
    return reply(path.endsWith("Content") ? { content: md } : { zip: zipPath });
  };
  const target = { fetch: original, location: {origin} };
  const hook = installMarkdownNavigation(target, async () => [entry(2)], true);
  const request = async path => (await (await target.fetch(path,
    {method: "POST", body: JSON.stringify({id: id(0)})})).json()).data;
  const content = await request("/api/export/exportMdContent");
  assert.ok(content.content.includes("[式 (2)](#target-2)"));
  const result = await request("/api/export/exportMd");
  assert.equal(uploaded.get("path"), "/temp" + result.zip);
  assert.notEqual(result.zip, zipPath);
  const files = readEntries(await uploaded.get("file").arrayBuffer());
  assert.equal(files.get("示例.md"), content.content);
  assert.equal(files.get("assets/示例.md"), md);
  assert.equal(files.get("assets/plot.png"), md);
  zipPath = "/export/" + id(0) + "/markdown/managed.zip";
  assert.equal((await request("/api/export/exportMd")).zip, zipPath);
  assert.equal((await request("https://other.invalid/api/export/exportMdContent")).content, md);
  assert.equal(exports, 4);
  hook.dispose();
  assert.equal(target.fetch, original);
});

test("exported references retain numbering, source and footnote content while leaving literal Typst alone", async () => {
  const remote = id(5), target = id(6);
  const kramdown = 'Typst by ((' + target + ' "Typst"))\n' + attr(1) + '\n\nThen.\n{: id="' + id(2) +
    '" custom-typst-equation-ref="' + remote + '#eq:a"}\n\n```\n((' + target + ' "Typst"))\n```';
  const text = '# Note\n\nTypst by Typst[^1]\n\nThen.\n\n```\n((' + target + ' "Typst"))\n```\n\n[^1]: equation';
  const origin = "https://example.invalid";
  const reply = data => Response.json({code:0, data});
  const host = {location:{origin}, fetch:async path => path.endsWith("getBlockInfo") ? reply({rootID:id(0)}) :
    path.endsWith("getBlockKramdown") ? reply({kramdown}) : reply({content:text})};
  const result = {state:"resolved", documentId:remote, target:{blockId:target, label:"eq:a", number:"N5", state:"unique"},
    context:{scope:"notebook",source:["Notes","Doc"],document:"Doc",notebook:"Notes",path:"/Notes/Doc"}};
  const hook = installMarkdownNavigation(host, async () => [], false, {
    templates:()=>({notebookReferenceTemplate:"{source}{separator}式 {number}"}),
    resolve:async () => new Map([[target+"#",result],["doc:"+remote+"#eq:a",result]]),
  });
  const data = (await (await host.fetch("/api/export/exportMdContent",
    {method:"POST",body:JSON.stringify({id:id(0)})})).json()).data.content;
  const link = "[Notes › Doc › 式 (5)](siyuan://blocks/" + target + ")";
  assert.equal(data, text.replace("by Typst", "by "+link).replace("Then.", "Then. "+link));
  hook.dispose();
});

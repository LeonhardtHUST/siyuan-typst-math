import assert from "node:assert/strict";
import test from "node:test";
import {
  addImportedFont,
  decodeBase64Length,
  emptyImportedFonts,
  parseImportedFonts,
  removeImportedFont,
  serializeImportedFonts,
} from "../../src/features/fonts/imported-store.ts";

const b64 = (bytes) => Buffer.alloc(bytes, 1).toString("base64");

test("解析：坏 JSON/缺字段/重复文件名都被安全处理", () => {
  assert.deepEqual(parseImportedFonts(null), { fonts: [] });
  assert.deepEqual(parseImportedFonts("not json"), { fonts: [] });
  assert.deepEqual(parseImportedFonts('{"fonts":"x"}'), { fonts: [] });
  const parsed = parseImportedFonts(JSON.stringify({
    fonts: [
      { fileName: "a.ttf", base64: b64(10), family: "A" },
      { fileName: "a.ttf", base64: b64(10) },
      { fileName: "", base64: b64(4) },
      { fileName: "b.otf", base64: b64(8) },
    ],
  }));
  assert.deepEqual(parsed.fonts.map((font) => font.fileName), ["a.ttf", "b.otf"]);
  assert.equal(parsed.fonts[0].family, "A");
  assert.equal(parsed.fonts[1].family, null);
});

test("base64 长度换算考虑 padding", () => {
  assert.equal(decodeBase64Length(""), 0);
  assert.equal(decodeBase64Length(b64(1)), 1);
  assert.equal(decodeBase64Length(b64(2)), 2);
  assert.equal(decodeBase64Length(b64(3)), 3);
  assert.equal(decodeBase64Length(b64(100)), 100);
});

test("新增：拒绝重复、空内容、非字体扩展名与超限", () => {
  const state = emptyImportedFonts();
  const ok = addImportedFont(state, { fileName: "My.ttf", base64: b64(100), family: "My" });
  assert.equal(ok.ok, true);
  assert.equal(ok.state.fonts.length, 1);

  const duplicate = addImportedFont(ok.state, { fileName: "My.ttf", base64: b64(100), family: null });
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.reason, /已经导入过/);

  assert.equal(addImportedFont(state, { fileName: "x.png", base64: b64(10), family: null }).ok, false);
  assert.equal(addImportedFont(state, { fileName: "x.ttf", base64: "", family: null }).ok, false);

  const tooBig = addImportedFont(state, { fileName: "big.ttf", base64: b64(1000), family: null }, 100);
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.reason, /超过单个上限/);
});

test('font budget rejects invalid encoding and enforces exact aggregate bytes',()=>{
  for(const malformed of ['AA','AAAA====','AA=A','AAAA\n','A==='])assert.equal(decodeBase64Length(malformed),0);
  const make=(fileName,size)=>({fileName,base64:b64(size),family:null});
  const a=addImportedFont(emptyImportedFonts(),make('a.ttf',7),10,13);
  assert.ok(a.ok);
  assert.equal(addImportedFont(a.state,make('b.otf',6),10,13).ok,true);
  const extra=addImportedFont(a.state,make('b.otf',7),10,13);
  assert.equal(extra.ok,false);assert.match(extra.reason,/总量超过/);
});

test("移除幂等；序列化写必要字段且可回读（无 ranges 时不写该字段）", () => {
  const state = addImportedFont(emptyImportedFonts(), { fileName: "A.ttf", base64: b64(20), family: "A" });
  assert.equal(state.ok, true);
  const removed = removeImportedFont(state.state, "A.ttf");
  assert.equal(removed.fonts.length, 0);
  assert.deepEqual(removeImportedFont(removed, "NotThere.ttf"), removed, "移除不存在的项应幂等");

  const json = serializeImportedFonts(state.state);
  const parsed = JSON.parse(json);
  assert.deepEqual(Object.keys(parsed.fonts[0]).sort(), ["base64", "family", "fileName"], "无 ranges 时不应多写字段");
  assert.deepEqual(parseImportedFonts(json), state.state);
});

test("覆盖区间随字体一起落盘并可回读（缺字检查依赖它）", async () => {
  const { addImportedFont, emptyImportedFonts, parseImportedFonts, serializeImportedFonts } = await import("../../src/features/fonts/imported-store.ts");
  const added = addImportedFont(emptyImportedFonts(), {
    fileName: "CJK.ttf",
    base64: b64(64),
    family: "CJK",
    ranges: [[0x4e00, 0x9fff], [0x3000, 0x303f]],
  });
  assert.equal(added.ok, true);
  const json = serializeImportedFonts(added.state);
  const parsed = parseImportedFonts(json);
  assert.deepEqual(parsed.fonts[0].ranges, [[0x4e00, 0x9fff], [0x3000, 0x303f]]);
  // 没有 ranges 的字体不应凭空长出该字段
  const plain = addImportedFont(emptyImportedFonts(), { fileName: "A.ttf", base64: b64(8), family: "A" });
  assert.equal(plain.ok, true);
  assert.equal(parseImportedFonts(serializeImportedFonts(plain.state)).fonts[0].ranges, undefined);
});

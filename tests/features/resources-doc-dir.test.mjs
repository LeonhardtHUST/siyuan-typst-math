import assert from "node:assert/strict";
import test from "node:test";
import { resourceCandidates, storageDirOf } from "../../src/features/resources/doc-dir.ts";

test("文档目录 = box + path 的目录部分（真机口径：path 不含笔记本 id）", () => {
  assert.equal(storageDirOf("/20240101-no11w10.sy", "nb1"), "nb1", "根文档的目录就是笔记本目录");
  assert.equal(storageDirOf("/probe/sub-doc.sy", "nb1"), "nb1/probe");
  assert.equal(storageDirOf("/a/b/c.sy", "nb1"), "nb1/a/b");
});

test("无法识别的输入返回 null（不猜）", () => {
  assert.equal(storageDirOf(null, "nb1"), null);
  assert.equal(storageDirOf("", "nb1"), null);
  assert.equal(storageDirOf("/doc.typ", "nb1"), null, "非 .sy 不是文档");
  assert.equal(storageDirOf("/doc.sy", null), null, "缺 box 无法定位笔记本");
  assert.equal(storageDirOf("/doc.sy", "  "), null);
  assert.equal(storageDirOf("/a/../b.sy", "nb1"), null, "含 .. 拒绝");
});

test("候选顺序：文档目录优先，其次工作区根；文档目录未知时只有根", () => {
  assert.deepEqual(resourceCandidates("assets/x.png", "20240101-abcdefg/probe"), [
    "20240101-abcdefg/probe/assets/x.png",
    "assets/x.png",
  ]);
  assert.deepEqual(resourceCandidates("assets/x.png", null), ["assets/x.png"]);
  // 已带 data/ 前缀或绝对路径：不加候选
  assert.deepEqual(resourceCandidates("data/assets/x.png", "nb/probe"), ["data/assets/x.png"]);
  assert.deepEqual(resourceCandidates("/etc/passwd", "nb/probe"), ["/etc/passwd"]);
  // ./ 前缀会被去掉
  assert.deepEqual(resourceCandidates("./a.csv", "nb"), ["nb/a.csv", "a.csv"]);
});

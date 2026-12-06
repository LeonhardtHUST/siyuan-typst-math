import assert from "node:assert/strict";
import test from "node:test";
import {
  collectOpenDocIds,
  documentModeSignalKey,
  parseDocumentModeSignal,
  publishDocumentModeSignal,
  shouldHandleDocumentModeSignal,
} from "../../src/features/document-mode/sync.ts";

test("信号键是插件的命名空间，不能与宿主键冲突", () => {
  assert.match(documentModeSignalKey, /^siyuan-typst-math:/);
});

test("发布信号：写入 JSON；storage 缺失或抛错时不抛异常", () => {
  const written = [];
  const ok = publishDocumentModeSignal({ setItem: (k, v) => written.push([k, v]) }, { docId: "d1", mode: "typst", at: 1 });
  assert.equal(ok, true);
  assert.equal(written.length, 1);
  assert.deepEqual(JSON.parse(written[0][1]), { docId: "d1", mode: "typst", at: 1 });

  assert.equal(publishDocumentModeSignal(null, { docId: "d1", mode: "typst", at: 1 }), false);
  assert.equal(publishDocumentModeSignal(undefined, { docId: "d1", mode: "typst", at: 1 }), false);
  const throwing = { setItem: () => { throw new Error("quota"); } };
  assert.equal(publishDocumentModeSignal(throwing, { docId: "d1", mode: "typst", at: 1 }), false, "写入失败不能影响主流程");
});

test("解析信号：合法/非法都不得抛错", () => {
  assert.deepEqual(parseDocumentModeSignal('{"docId":"d1","mode":"typst","at":5}'), { docId: "d1", mode: "typst", at: 5 });
  for (const bad of [null, "", "not json", "[]", "{}", '{"docId":""}', '{"docId":"d1"}', '{"docId":"d1","mode":"x","at":"5"}', '{"docId":"d1","mode":"x","at":null}']) {
    assert.equal(parseDocumentModeSignal(bad), null, `应拒绝：${String(bad)}`);
  }
});

test("block invalidations have bounded, distinct document and block identities", () => {
  const signal = { docId: "20261129182053-file001", blockId: "20261129182053-math001", mode: "follow", at: 1 };
  assert.deepEqual(parseDocumentModeSignal(JSON.stringify(signal)), signal);
  for (const blockId of [null, "", "*", "../other", "a/b", "a".repeat(129)]) {
    assert.equal(parseDocumentModeSignal(JSON.stringify({ ...signal, blockId })), null);
  }
  assert.equal(parseDocumentModeSignal(JSON.stringify({ ...signal, mode: "x".repeat(1024) })), null);
});

test("仅在本文档打开时才处理信号", () => {
  const signal = { docId: "d1", mode: "typst", at: 1 };
  assert.equal(shouldHandleDocumentModeSignal(signal, ["d1", "d2"]), true);
  assert.equal(shouldHandleDocumentModeSignal(signal, ["d2"]), false, "没打开该文档就没必要重扫");
  assert.equal(shouldHandleDocumentModeSignal(null, ["d1"]), false);
});

test("从视图根收集文档 id：去重、忽略缺字段", () => {
  assert.deepEqual(
    collectOpenDocIds([
      { block: { rootID: "d1" } },
      { block: { rootID: "d1" } },
      { block: { rootID: "d2" } },
      { block: {} },
      {},
      null,
      "x",
    ]),
    ["d1", "d2"],
  );
});

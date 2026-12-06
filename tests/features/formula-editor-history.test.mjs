import assert from "node:assert/strict";
import test from "node:test";
import {
  createHistory,
  currentSnapshot,
  pushSnapshot,
  redoSnapshot,
  undoSnapshot,
} from "../../src/features/formula-editor/history.ts";

const snap = (text, from = text.length, to = from) => ({ text, selectionFrom: from, selectionTo: to });

test("初始为空历史，撤销/重做都返回 null", () => {
  const history = createHistory();
  assert.equal(currentSnapshot(history), null);
  assert.equal(undoSnapshot(history), null);
  assert.equal(redoSnapshot(history), null);
});

test("按序记录与逐步撤销/重做", () => {
  let history = createHistory();
  history = pushSnapshot(history, snap("a"));
  history = pushSnapshot(history, snap("ab"));
  history = pushSnapshot(history, snap("abc"));
  assert.equal(currentSnapshot(history).text, "abc");

  const back1 = undoSnapshot(history);
  assert.equal(back1.snapshot.text, "ab");
  const back2 = undoSnapshot(back1.history);
  assert.equal(back2.snapshot.text, "a");
  const back3 = undoSnapshot(back2.history);
  assert.equal(back3, null, "已到最旧");

  const forward = redoSnapshot(back2.history);
  assert.equal(forward.snapshot.text, "ab");
});

test("连续输入合并：不每个字符都占一条", () => {
  let history = createHistory();
  history = pushSnapshot(history, snap("a"));
  history = pushSnapshot(history, snap("ab"), { coalesceWithPrevious: true });
  history = pushSnapshot(history, snap("abc"), { coalesceWithPrevious: true });
  assert.equal(history.entries.length, 1);
  assert.equal(currentSnapshot(history).text, "abc");
});

test("在历史中间记录会截断未来（标准撤销语义）", () => {
  let history = createHistory();
  history = pushSnapshot(history, snap("a"));
  history = pushSnapshot(history, snap("ab"));
  history = pushSnapshot(history, snap("abc"));
  const undone = undoSnapshot(history);
  const branched = pushSnapshot(undone.history, snap("abX"));
  assert.equal(branched.entries.length, 3);
  assert.equal(currentSnapshot(branched).text, "abX");
  assert.equal(redoSnapshot(branched), null, "分支后没有可重做的未来");
});

test("上限：超出后丢最旧，仍可撤销到保留的最旧一条", () => {
  let history = createHistory(3);
  for (const text of ["a", "b", "c", "d"]) {
    history = pushSnapshot(history, snap(text));
  }
  assert.deepEqual(history.entries.map((entry) => entry.text), ["b", "c", "d"]);
  const undone = undoSnapshot(history);
  assert.equal(undone.snapshot.text, "c");
  const undone2 = undoSnapshot(undone.history);
  assert.equal(undone2.snapshot.text, "b");
  assert.equal(undoSnapshot(undone2.history), null);
});

test("快照保留选区，撤销后光标回到原位", () => {
  let history = createHistory();
  history = pushSnapshot(history, { text: "x + y", selectionFrom: 4, selectionTo: 5 });
  history = pushSnapshot(history, { text: "x + (y)", selectionFrom: 5, selectionTo: 6 });
  const undone = undoSnapshot(history);
  assert.deepEqual([undone.snapshot.selectionFrom, undone.snapshot.selectionTo], [4, 5]);
});

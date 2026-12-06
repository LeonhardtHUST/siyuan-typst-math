import test from "node:test";
import assert from "node:assert/strict";
import { ScanAdmission } from "../../src/renderer/scan-admission.ts";

const tick = () => new Promise(setImmediate);
function makeGate(options = {}) {
  const started = [];
  const errors = [];
  const gate = new ScanAdmission({
    limit: 2,
    isSuperseded: (before, after) => before.revision !== after.revision,
    run(key, work, signal) {
      return new Promise((resolve, reject) => started.push({ key, work, signal, resolve, reject }));
    },
    onError: (error, key) => errors.push({ error, key }),
    ...options,
  });
  const request = (key, revision, root = "A") => gate.request(key, { revision, root });
  return { gate, started, errors, request };
}

test("one rolling limit covers overlapping roots and coalesces latest queued revisions", async () => {
  const { gate, started, request } = makeGate({ yieldAfter: 4096 });
  const limit = 1152;
  for (let i = 0; i < limit; i += 1) request(i, 1, i % 2 === 0 ? "A" : "B");
  for (let i = 0; i < limit; i += 1) request(i, i < 2 ? 1 : 2, i % 2 === 0 ? "A" : "B");
  assert.deepEqual(gate.counts, { active: 2, queued: limit - 2 });
  assert.deepEqual(started.map(({ key }) => key), [0, 1]);
  for (let i = 0; i < limit; i += 1) {
    const { key, work, signal, resolve } = started[i];
    assert.equal(key, i, "each key holds FIFO position across repeated scans");
    assert.equal(work.revision, i < 2 ? 1 : 2);
    assert.equal(signal.aborted, false, "same revision joins without cancelling");
    assert.equal(gate.counts.active, Math.min(limit - i, 2));
    resolve();
    await tick();
  }
  assert.equal(started.length, limit);
  assert.deepEqual(gate.counts, { active: 0, queued: 0 });
});

test("abort is immediate, but noncooperative old work reserves its slot until actual settlement", async () => {
  const { gate, started, request } = makeGate({ limit: 1 });
  request("formula", 1);
  request("backlog", 1);
  request("formula", 2);
  request("formula", 3);
  assert.equal(started[0].signal.aborted, true);
  assert.deepEqual(gate.counts, { active: 1, queued: 2 });
  await tick();
  assert.equal(started.length, 1);
  started[0].resolve();
  await tick();
  assert.equal(started[1].key, "formula");
  assert.equal(started[1].work.revision, 3);
  request("formula", 4);
  started[1].resolve();
  await tick();
  assert.equal(started[2].key, "backlog", "ordinary work progresses under repeated edits");
  started[2].resolve();
  await tick();
  assert.equal(started[3].key, "formula");
  assert.equal(started[3].work.revision, 4);
  started[3].resolve();
  await tick();
  assert.deepEqual(gate.counts, { active: 0, queued: 0 });
});

test("destroy retires matching active and pending nodes, without affecting a moved successor", async () => {
  const { gate, started, errors, request } = makeGate({ limit: 1 });
  request("moved", 1, "A");
  request("old queued", 1, "A");
  request("other tab", 1, "B");
  request("moved", 2, "B");
  gate.removeWhere((_key, work) => work.root === "A");
  assert.equal(started[0].signal.aborted, true);
  assert.deepEqual(gate.counts, { active: 1, queued: 2 });
  started[0].reject(Error("delayed abort"));
  await tick();
  assert.equal(started[1].key, "moved");
  assert.equal(started[1].work.root, "B");
  gate.dispose();
  assert.equal(started[1].signal.aborted, true);
  request("not admitted", 1);
  started[1].resolve();
  await tick();
  assert.equal(started.length, 2);
  assert.equal(errors.length, 0);
  assert.deepEqual(gate.counts, { active: 0, queued: 0 });
});

test("a long stream of immediate completions yields and rejected attempts do not leak slots", async () => {
  const resumes = [];
  const starts = [];
  const failures = [];
  const gate = new ScanAdmission({
    limit: 1, yieldAfter: 2,
    isSuperseded: () => false,
    scheduleYield: (callback) => resumes.push(callback),
    run: (key) => { starts.push(key); return key === 1 ? Promise.reject(Error("restart")) : Promise.resolve(); },
    onError: (error) => failures.push(error.message),
  });
  for (let i = 1; i <= 4; i += 1) gate.request(i, 0);
  await tick();
  assert.deepEqual(starts, [1, 2]);
  assert.deepEqual(failures, ["restart"]);
  assert.deepEqual(gate.counts, { active: 0, queued: 2 });
  assert.equal(resumes.length, 1);
  resumes.shift()();
  await tick();
  assert.deepEqual(starts, [1, 2, 3, 4]);
  assert.deepEqual(gate.counts, { active: 0, queued: 0 });
});

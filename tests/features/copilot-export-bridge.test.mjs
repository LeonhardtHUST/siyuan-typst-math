import assert from "node:assert/strict";
import test from "node:test";
import { createExportBridge } from "../../src/features/copilot/export-bridge.ts";

const job = {
  documentId: "20261214120000-doc0001", blockId: "20261214120000-eqn0001", slot: 0,
  source: "private source", revision: "r1", engine: "typst", display: "block",
  format: "png", scale: 2, background: null, equationNumber: "(T-1)",
};
const result = { ok: true, path: "assets/typst-20261214120000-abcdefg.png", bytes: 2048 };

async function setup(t, broadcast) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const methods = {};
  const bridge = createExportBridge({
    async bind(method, handler) { methods[method] = handler; },
    async broadcast(method, args) {
      calls.push([method, args]);
      return broadcast?.(...args);
    },
  });
  await bridge.bind();
  return { ...bridge, ...methods, calls };
}

test("the opaque request has one claimant and one upload authorization", async t => {
  const bridge = await setup(t);
  let checks = 0;
  const pending = bridge.request(job, async () => { checks++; return true; });
  const id = bridge.calls[0][1][0];
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(bridge.calls, [["formulaExport", [id]]]);
  assert.equal(bridge.completeExport(id, undefined, result), false);
  const claim = bridge.claimExport(id);
  assert.deepEqual(claim.job, job);
  assert.notEqual(claim.token, id);
  assert.equal(bridge.claimExport(id), null);
  assert.equal(await bridge.validateExport(id, "wrong"), false);
  assert.equal(bridge.completeExport(id, "wrong", result), false);
  assert.equal(checks, 0);
  t.mock.timers.tick(3100);
  const validating = bridge.validateExport(id, claim.token);
  assert.equal(await bridge.validateExport(id, claim.token), false);
  assert.equal(await validating, true);
  assert.equal(await bridge.validateExport(id, claim.token), false);
  assert.equal(checks, 1);
  assert.equal(bridge.completeExport(id, claim.token, { ...result, private: job.source }), true);
  assert.deepEqual(await pending, result);
  assert.equal(bridge.completeExport(id, claim.token, result), false);
  assert.equal(bridge.claimExport(id), null);
});

test("unavailable, rejected and stalled transports release requests without exposing host errors", async t => {
  const failure = { ok: false, error: "frontend-unavailable" };
  const absent = createExportBridge();
  await absent.bind();
  assert.deepEqual(await absent.request(job), failure);
  let first = true;
  const bridge = await setup(t, () => {
    if (first) { first = false; throw new Error("private connection info"); }
    return new Promise(() => {});
  });
  assert.deepEqual(await bridge.request(job), failure);
  const work = Array.from({ length: 4 }, () => bridge.request(job));
  assert.deepEqual(await bridge.request(job), { ok: false, error: "busy" });
  t.mock.timers.tick(3000);
  assert.deepEqual(await Promise.all(work), Array(4).fill(failure));
  assert.equal(bridge.claimExport(bridge.calls[1][1][0]), null);
  const next = bridge.request(job);
  t.mock.timers.tick(3000);
  assert.deepEqual(await next, failure);
});

test("validation fails closed on stale documents, read failures and expired claims", async t => {
  const bridge = await setup(t);
  for (const error of ["stale", "read-failed", "export-unconfirmed"]) {
    let resolve;
    const pending = bridge.request(job, async () => {
      if (error === "stale") return false;
      if (error === "read-failed") throw new Error("private document");
      return new Promise(done => { resolve = done; });
    });
    const id = bridge.calls.at(-1)[1][0];
    const { token } = bridge.claimExport(id);
    const verifying = bridge.validateExport(id, token);
    if (resolve) {
      t.mock.timers.tick(45_000);
      resolve(true);
    }
    assert.equal(await verifying, false);
    assert.deepEqual(await pending, { ok: false, error });
    assert.equal(bridge.completeExport(id, token, result), false);
    assert.equal(bridge.claimExport(id), null);
  }
});

test("only validated asset receipts with the selected extension can confirm export", async t => {
  const bridge = await setup(t);
  async function send(response, validate = true, format = "png") {
    const pending = bridge.request({ ...job, format });
    const id = bridge.calls.at(-1)[1][0];
    const { token } = bridge.claimExport(id);
    if (validate) assert.ok(await bridge.validateExport(id, token));
    bridge.completeExport(id, token, response);
    return pending;
  }
  const unconfirmed = { ok: false, error: "export-unconfirmed" };
  assert.deepEqual(await send(result, false), unconfirmed);
  for (const path of ["https://remote/image.png", "/assets/image.png", "assets/../image.png",
    "assets/%2e%2e.png", "assets/foo.png?query", "assets/wrong.svg"]) {
    assert.deepEqual(await send({ ...result, path }), unconfirmed);
  }
  for (const bytes of [0, 1.5, -1, "4096", Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(await send({ ...result, bytes }), unconfirmed);
  }
  for (const format of ["svg", "png", "webp", "mathml"]) {
    const receipt = { ...result, path: "assets/eq." + (format === "mathml" ? "mml" : format) };
    assert.deepEqual(await send(receipt, true, format), receipt);
  }
  assert.deepEqual(await send({ ok: false, error: "private note content" }, false), unconfirmed);
  assert.deepEqual(await send({ ok: false, error: "render-failed", log: job.source }, false),
    { ok: false, error: "render-failed" });
});

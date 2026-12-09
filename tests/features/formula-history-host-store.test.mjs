import assert from "node:assert/strict";
import test from "node:test";
import { createHostHistoryIo } from "../../src/features/formula-history/host-store.ts";

// 任务 B 的读取边界：宿主适配层是「不可控大文件」的唯一防线
// （store 内核拿到字符串之后才校验，见 store.ts 的 readText/JSON.parse）。
// 这里用最小的 fetch/saveData 替身固定：超大、redirect、非 200、非法文件名全部拒绝，
// 且失败一律抛出（由 store 映射成 io-error），绝不当成"没有历史"。

const response = ({ status = 200, ok = true, headers = {}, body = "" }) => ({
  status,
  ok,
  headers: { get: (name) => (name.toLowerCase() in headers ? headers[name.toLowerCase()] : null) },
  async text() {
    return body;
  },
});

const ioWith = (fetch, extra = {}) => {
  const writes = [];
  const io = createHostHistoryIo({
    fetch,
    saveData: async (name, data) => {
      writes.push([name, data]);
      return { code: 0 };
    },
    pluginName: "siyuan-typst-math",
    maxReadBytes: 32,
    timeoutMs: 1000,
    ...extra,
  });
  return { io, writes };
};

test("missing files (202/404) report missing instead of throwing", async () => {
  for (const status of [202, 404]) {
    const { io } = ioWith(async () => response({ status, ok: false }));
    assert.deepEqual(await io.read("index.json"), { missing: true, data: null });
  }
});

test("a valid read is requested from the plugin private path and returned verbatim", async () => {
  const calls = [];
  const { io } = ioWith(async (input, init) => {
    calls.push([input, init]);
    return response({ headers: { "content-length": "2" }, body: "{}" });
  });
  assert.deepEqual(await io.read("index.json"), { missing: false, data: "{}" });
  assert.equal(calls[0][0], "/api/file/getFile");
  assert.equal(calls[0][1].method, "POST");
  assert.equal(calls[0][1].redirect, "error", "redirects must not be followed");
  assert.equal(calls[0][1].cache, "no-store", "host cache must not be trusted");
  assert.equal(JSON.parse(calls[0][1].body).path, "/data/storage/petal/siyuan-typst-math/index.json");
});

test("oversized files are rejected by content-length before the body is read", async () => {
  let bodyRead = false;
  const { io } = ioWith(async () => ({
    status: 200,
    ok: true,
    headers: { get: () => "1048576" },
    async text() {
      bodyRead = true;
      return "x".repeat(64);
    },
  }));
  await assert.rejects(() => io.read("index.json"), /too large/);
  assert.equal(bodyRead, false, "content-length alone must stop the read");
});

test("oversized files without content-length are rejected after reading", async () => {
  const { io } = ioWith(async () => response({ body: "x".repeat(64) }));
  await assert.rejects(() => io.read("index.json"), /too large/);
});

test("non-ok responses and network errors throw (a read failure is not an empty history)", async () => {
  const failing = ioWith(async () => response({ status: 500, ok: false }));
  await assert.rejects(() => failing.io.read("index.json"), /read failed: 500/);
  const throwing = ioWith(async () => {
    throw new Error("network down");
  });
  await assert.rejects(() => throwing.io.read("index.json"), /read request failed/);
});

test("illegal names are refused without any request", async () => {
  let called = 0;
  const { io } = ioWith(async () => {
    called += 1;
    return response({ body: "{}" });
  });
  for (const name of ["../escape.json", "a/b.json", "", "x".repeat(129), "bad name.json"]) {
    assert.deepEqual(await io.read(name), { missing: true, data: null });
  }
  assert.equal(called, 0);
});

test("writes validate JSON, require a receipt code of 0 and report failures", async () => {
  const failures = [];
  const { io, writes } = ioWith(async () => response({ body: "{}" }), {
    onWriteFailure: (name, reason) => failures.push([name, reason]),
  });
  assert.equal(await io.write("index.json", "not json"), false);
  assert.deepEqual(failures.pop(), ["index.json", "invalid-json"]);
  assert.equal(await io.write("index.json", '{"a":1}'), true);
  assert.deepEqual(writes.pop(), ["index.json", { a: 1 }]);

  const rejecting = ioWith(async () => response({ body: "{}" }), {
    saveData: async () => ({ code: -1 }),
    onWriteFailure: (name, reason) => failures.push([name, reason]),
  });
  assert.equal(await rejecting.io.write("index.json", "{}"), false);
  assert.match(failures.pop()[1], /receipt code -1/);

  const throwing = ioWith(async () => response({ body: "{}" }), {
    saveData: async () => {
      throw new Error("disk full");
    },
    onWriteFailure: (name, reason) => failures.push([name, reason]),
  });
  assert.equal(await throwing.io.write("index.json", "{}"), false);
  assert.deepEqual(failures.pop(), ["index.json", "disk full"]);
  assert.equal(await io.write("../escape.json", "{}"), false, "illegal names never reach saveData");
});

test("remove treats already-missing files as success and network errors as failure", async () => {
  for (const status of [200, 202, 404]) {
    const { io } = ioWith(async () => response({ status, ok: status === 200 }));
    assert.equal(await io.remove("doc-abc.json"), true);
  }
  const throwing = ioWith(async () => {
    throw new Error("network down");
  });
  assert.equal(await throwing.io.remove("doc-abc.json"), false);
  const valid = ioWith(async () => response({ status: 200 }));
  assert.equal(await valid.io.remove("a/b.json"), false, "illegal names are refused locally");
});

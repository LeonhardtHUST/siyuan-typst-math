import assert from "node:assert/strict";
import test from "node:test";
import { TypstWorkerClient } from "../../src/typst/worker-client.ts";
const digest = "a".repeat(64);
const engine = { sdkVersion: "0.6.1-rc3", compilerSha256: digest, rendererSha256: digest, fontDigest: digest, resourceLockDigest: digest };
const asset = { path: "fonts/test.ttf", size: 3, sha256: digest };
const base = "https://example.test/deployment/plugins/siyuan-typst-math/";
function context(overrides = {}) {
    return { source: "#let untouched = 1\r\n$ untouched $", inputs: { exact: "原文" }, mode: "document", display: "block", format: "svg", templateVersion: "prepared-v1", preambleDigest: digest, presetDigest: digest, fontDigest: digest, dependencyDigest: digest, hostPostProcessVersion: "v1", textSize: 13, displayScale: 1, colorMode: "theme", baselinePolicy: "none", maxWidth: null, resources: [], ...overrides };
}
class Clock {
    time = 1000000000000;
    next = 0;
    tasks = new Map();
    now = () => this.time;
    setTimeout = (callback, delay) => { assert.ok(delay < 2147483648); const handle = ++this.next; this.tasks.set(handle, { at: this.time + delay, callback }); return handle; };
    clearTimeout = (handle) => this.tasks.delete(handle);
    advance(duration) {
        this.time += duration;
        for (;;) {
            const due = [...this.tasks].find(([, task]) => task.at <= this.time);
            if (!due)
                break;
            this.tasks.delete(due[0]);
            due[1].callback();
        }
    }
}
class FakeWorker {
    listeners = new Map();
    sent = [];
    terminated = 0;
    addEventListener(type, listener) { this.listeners.set(type, listener); }
    removeEventListener(type, listener) { if (this.listeners.get(type) === listener)
        this.listeners.delete(type); }
    terminate() { this.terminated++; }
    postMessage(message, transfer) { this.sent.push(structuredClone(message, { transfer })); }
    emit(data) { this.listeners.get("message")?.({ data }); }
    event(type) { this.listeners.get(type)?.({}); }
    init() { return this.sent.find((message) => message.kind === "initialize"); }
    compile() { return this.sent.filter((message) => message.kind === "compile").at(-1); }
    envelope(kind, extra = {}) { const init = this.init(); return { protocolVersion: 1, kind, workerInstanceId: init.workerInstanceId, generation: init.generation, ...extra }; }
    ready(extra = {}) { this.emit(this.envelope("ready", { engine, ...extra })); }
    result(outcome = { type: "compile-error", diagnostics: [] }, extra = {}) { this.emit(this.envelope("result", { jobId: this.compile().job.jobId, outcome, ...extra })); }
}
async function flush() { for (let index = 0; index < 15; index++)
    await Promise.resolve(); }
function harness(overrides = {}) {
    const workers = [];
    const clock = new Clock();
    const fetched = [];
    const client = new TypstWorkerClient({ workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; }, assetBaseUrl: base, engineIdentity: engine, assets: [asset], digest: async () => digest, timers: clock, fetcher: async (url, options) => { fetched.push({ url, options }); return { ok: true, arrayBuffer: async () => Uint8Array.of(1, 2, 3).buffer }; }, ...overrides });
    return { client, workers, clock, fetched };
}
async function running(overrides = {}) { const state = harness(overrides); state.promise = state.client.execute(context()); await flush(); state.worker = state.workers[0]; state.worker.ready(); return state; }
function success(format = "svg") {
    return { type: "success", artifact: format === "pdf" ? { format, mediaType: "application/pdf", bytes: new ArrayBuffer(1), pageCount: 1 } : { format, pages: [{ pageIndex: 0, svg: "<svg/>", viewBox: { x: 0, y: 0, width: 1, height: 1 }, naturalSizePt: { width: 1, height: 1 }, inkBounds: null }] }, diagnostics: [], timings: { compileMs: 0, renderMs: 0, queryMs: 0 }, cache: { hit: false } };
}
test("construction creates no Worker or fetch", () => { const state = harness(); assert.equal(state.workers.length, 0); assert.equal(state.fetched.length, 0); state.client.dispose(); });
test("concurrent initialization is unique and ready drains serial FIFO", async () => { const state = harness(); const first = state.client.execute(context({ source: "first" })); const second = state.client.execute(context({ source: "second" })); await flush(); assert.equal(state.workers.length, 1); const worker = state.workers[0]; assert.equal(worker.sent.length, 1); worker.ready(); assert.equal(worker.compile().job.context.source, "first"); worker.result(); await first; assert.equal(worker.compile().job.context.source, "second"); worker.result(); await second; state.client.dispose(); });
test("source and inputs remain exact and are snapshotted", async () => { const state = harness(); const original = context(); const promise = state.client.execute(original); original.source = "mutated"; original.inputs.exact = "mutated"; await flush(); const worker = state.workers[0]; worker.ready(); assert.equal(worker.compile().job.context.source, context().source); assert.deepEqual(worker.compile().job.context.inputs, context().inputs); worker.result(); await promise; state.client.dispose(); });
test("wrong instance and generation messages are ignored", async () => { const state = await running(); state.worker.result(undefined, { workerInstanceId: "wrong" }); state.worker.result(undefined, { generation: 999 }); assert.equal(state.client.snapshot().inFlight, 1); state.worker.result(); await state.promise; state.client.dispose(); });
test("wrong job and duplicate terminal cannot settle next job", async () => { const state = await running(); const second = state.client.execute(context()); const old = state.worker.envelope("result", { jobId: state.worker.compile().job.jobId, outcome: success() }); state.worker.result(undefined, { jobId: 999 }); assert.equal(state.client.snapshot().inFlight, 1); state.worker.emit(old); await state.promise; state.worker.emit(old); assert.equal(state.client.snapshot().inFlight, 1); state.worker.result(); await second; assert.equal(state.client.snapshot().settledJobs, 2); state.client.dispose(); });
test("format mismatch terminates session", async () => { const state = await running(); state.worker.result(success("pdf")); assert.equal((await state.promise).code, "format-mismatch"); assert.equal(state.worker.terminated, 1); state.client.dispose(); });
for (const [name, message] of [["unknown kind", { protocolVersion: 1, kind: "unknown" }], ["unknown shape", null], ["wrong version", { protocolVersion: 2, kind: "ready" }], ["accessor", Object.defineProperty({}, "kind", { enumerable: true, get() { throw new Error("must not run"); } })]]) {
    test(`${name} fails closed`, async () => { const state = await running(); state.worker.emit(message); assert.equal((await state.promise).type, "infrastructure-error"); assert.equal(state.worker.terminated, 1); state.client.dispose(); });
}
test("progress neither settles nor extends compile timeout", async () => { const state = await running({ jobTimeoutMs: 20 }); state.clock.advance(19); state.worker.emit(state.worker.envelope("progress", { jobId: state.worker.compile().job.jobId, phase: "rendering" })); state.clock.advance(1); assert.equal((await state.promise).code, "compile-timeout"); assert.equal(state.clock.tasks.size, 0); state.client.dispose(); });
test("compile timeout rebuilds queued work with unique instance and job", async () => { const state = await running({ jobTimeoutMs: 20 }); const late = state.worker.listeners.get("message"); const old = state.worker.envelope("ready", { engine }); const second = state.client.execute(context()); state.clock.advance(20); assert.equal((await state.promise).code, "compile-timeout"); await flush(); const replacement = state.workers[1]; late({ data: old }); assert.equal(state.client.snapshot().workerGeneration, 2); assert.notEqual(replacement.init().workerInstanceId, old.workerInstanceId); replacement.ready(); assert.ok(replacement.compile().job.jobId > state.worker.compile().job.jobId); replacement.result(); await second; state.client.dispose(); });
test("initialization timeout keeps the queue and retries once on a new session", async () => {
    const events = [];
    const state = harness({ initializationTimeoutMs: 10, onSessionEvent: (event) => events.push(event) });
    const first = state.client.execute(context({ source: "first" }));
    const second = state.client.execute(context({ source: "second" }));
    await flush();
    assert.equal(state.workers.length, 1);
    state.clock.advance(10);
    assert.equal(state.workers[0].terminated, 1);
    await flush();
    assert.equal(state.workers.length, 2, "the init timeout must be retried on exactly one new session");
    assert.equal(state.client.snapshot().queued, 2, "queued promises must survive the retried initialization");
    assert.equal(state.client.snapshot().inFlight, 0);
    assert.deepEqual(
        events.map((event) => [event.type, event.generation, event.reason ?? event.attempt]),
        [
            ["session-started", 1, 1],
            ["session-closed", 1, "initialization-timeout"],
            ["session-started", 2, 2],
        ],
    );
    assert.equal(events[1].recoverable, true);
    const replacement = state.workers[1];
    replacement.ready();
    assert.equal(replacement.compile().job.context.source, "first");
    replacement.result();
    assert.equal((await first).type, "compile-error");
    assert.equal(replacement.compile().job.context.source, "second");
    replacement.result();
    assert.equal((await second).type, "compile-error");
    assert.equal(state.client.snapshot().workerGeneration, 2);
    state.client.dispose();
});
test("a second initialization timeout fails the whole queue and resets the retry budget", async () => {
    const state = harness({ initializationTimeoutMs: 10 });
    const first = state.client.execute(context({ source: "first" }));
    const second = state.client.execute(context({ source: "second" }));
    await flush();
    state.clock.advance(10);
    await flush();
    assert.equal(state.workers.length, 2);
    state.clock.advance(10);
    assert.equal((await first).code, "initialization-timeout");
    assert.equal((await second).code, "initialization-timeout");
    assert.equal(state.workers.length, 2, "at most one automatic retry per initialization episode");
    assert.equal(state.workers[1].terminated, 1);
    assert.equal(state.client.snapshot().jobs, 0);
    assert.equal(state.clock.tasks.size, 0);
    // 队列整体失败后预算复位：下一次显式请求重新获得一次自动重试。
    const third = state.client.execute(context({ source: "third" }));
    await flush();
    assert.equal(state.workers.length, 3);
    state.clock.advance(10);
    await flush();
    assert.equal(state.workers.length, 4);
    state.workers[3].ready();
    state.workers[3].result();
    assert.equal((await third).type, "compile-error");
    state.client.dispose();
});
test("a worker factory failure during the automatic retry restores the next request's initialization budget", async () => {
    const events = [];
    const workers = [];
    let calls = 0;
    const state = harness({
        initializationTimeoutMs: 10,
        onSessionEvent: (event) => events.push(event),
        workerFactory: () => {
            calls += 1;
            if (calls === 2)
                throw new Error("worker factory failed during the automatic retry");
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
        },
    });
    const first = state.client.execute(context({ source: "first" }));
    await flush();
    assert.equal(calls, 1);
    state.clock.advance(10);
    assert.equal((await first).code, "worker-create-failed");
    await flush();
    assert.equal(calls, 2, "the automatic retry gets exactly one Worker creation attempt");
    assert.equal(workers.length, 1);
    assert.equal(workers[0].terminated, 1);
    assert.equal(state.clock.tasks.size, 0, "a failed retry must not leave a timer behind");
    assert.equal(state.client.snapshot().jobs, 0);
    assert.equal(state.client.snapshot().workerGeneration, 1, "no session exists after a create failure");
    assert.deepEqual(events.map((event) => [event.type, event.generation, event.reason ?? event.attempt, event.recoverable]), [
        ["session-started", 1, 1, undefined],
        ["session-closed", 1, "initialization-timeout", true],
        ["session-closed", 1, "worker-create-failed", false],
    ]);
    // P2: 创建失败后预算必须复位；下一个显式请求从 attempt=1 重新开始并仍有首次超时重试。
    const second = state.client.execute(context({ source: "second" }));
    await flush();
    assert.equal(calls, 3);
    assert.equal(events.at(-1).type, "session-started");
    assert.equal(events.at(-1).generation, 2);
    assert.equal(events.at(-1).attempt, 1);
    assert.equal(workers[1].init().generation, 2);
    assert.equal(state.fetched.length, 1, "locked assets stay cached across the failed and replacement sessions");
    state.clock.advance(10);
    await flush();
    assert.equal(calls, 4, "the fresh request owns one new initialization retry");
    assert.equal(workers[1].terminated, 1);
    assert.equal(workers[2].init().generation, 3);
    assert.equal(events.at(-1).type, "session-started");
    assert.equal(events.at(-1).generation, 3);
    assert.equal(events.at(-1).attempt, 2);
    // 旧代际的 ready 不能污染新会话，新请求仍按 FIFO 落到 generation 3。
    workers[2].emit(workers[1].envelope("ready", { engine }));
    assert.equal(state.client.snapshot().inFlight, 0);
    assert.equal(state.client.snapshot().workerGeneration, 3);
    workers[2].ready();
    assert.equal(workers[2].compile().job.context.source, "second");
    workers[2].result();
    assert.equal((await second).type, "compile-error");
    assert.equal(state.fetched.length, 1);
    state.client.dispose();
});
test("a create failure during the retried session drains the queue and still bounds the next episode", async () => {
    const events = [];
    const workers = [];
    let calls = 0;
    const state = harness({
        initializationTimeoutMs: 10,
        onSessionEvent: (event) => events.push(event),
        workerFactory: () => {
            calls += 1;
            if (calls === 2)
                throw new Error("worker factory failed during the automatic retry");
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
        },
    });
    const first = state.client.execute(context({ source: "first" }));
    const second = state.client.execute(context({ source: "second" }));
    await flush();
    state.clock.advance(10);
    assert.equal((await first).code, "worker-create-failed");
    assert.equal((await second).code, "worker-create-failed");
    assert.equal(calls, 2, "a create failure must never auto-trigger another Worker attempt");
    assert.equal(state.clock.tasks.size, 0);
    assert.equal(state.client.snapshot().jobs, 0);
    // 下一回合：首次 init timeout 仍重试一次，但第二次超时照旧整队失败且事件 attempt 有界。
    const third = state.client.execute(context({ source: "third" }));
    await flush();
    assert.equal(events.at(-1).type, "session-started");
    assert.equal(events.at(-1).attempt, 1);
    state.clock.advance(10);
    await flush();
    assert.equal(events.at(-1).type, "session-started");
    assert.equal(events.at(-1).attempt, 2);
    assert.equal(calls, 4);
    state.clock.advance(10);
    assert.equal((await third).code, "initialization-timeout");
    await flush();
    assert.equal(calls, 4, "the second initialization timeout must not create another session");
    assert.equal(workers[2].terminated, 1);
    assert.equal(state.clock.tasks.size, 0);
    assert.equal(state.client.snapshot().jobs, 0);
    assert.deepEqual(events.map((event) => [event.type, event.generation, event.reason ?? event.attempt, event.recoverable]), [
        ["session-started", 1, 1, undefined],
        ["session-closed", 1, "initialization-timeout", true],
        ["session-closed", 1, "worker-create-failed", false],
        ["session-started", 2, 1, undefined],
        ["session-closed", 2, "initialization-timeout", true],
        ["session-started", 3, 2, undefined],
        ["session-closed", 3, "initialization-timeout", false],
    ]);
    // 第二次超时后预算再次复位：又一个显式请求从 attempt=1 开始。
    const fourth = state.client.execute(context({ source: "fourth" }));
    await flush();
    assert.equal(events.at(-1).type, "session-started");
    assert.equal(events.at(-1).generation, 4);
    assert.equal(events.at(-1).attempt, 1);
    assert.equal(state.client.snapshot().workerGeneration, 4);
    workers[3].ready();
    workers[3].result();
    assert.equal((await fourth).type, "compile-error");
    state.client.dispose();
});
test("active job timeout is fail-fast and never re-executes the timed-out request", async () => {
    const state = await running({ jobTimeoutMs: 20 });
    const oldWorker = state.worker;
    const firstJobId = oldWorker.compile().job.jobId;
    const second = state.client.execute(context({ source: "second" }));
    state.clock.advance(20);
    assert.equal((await state.promise).code, "compile-timeout");
    await flush();
    assert.equal(state.workers.length, 2, "a timed-out active job restarts the session for queued work");
    const replacement = state.workers[1];
    assert.equal(oldWorker.sent.filter((message) => message.kind === "compile").length, 1, "the timed-out job must not be re-sent");
    replacement.ready();
    assert.ok(replacement.compile().job.jobId > firstJobId);
    assert.equal(replacement.compile().job.context.source, "second");
    replacement.result();
    assert.equal((await second).type, "compile-error");
    assert.equal(state.client.snapshot().settledJobs, 2);
    state.client.dispose();
});
test("recoverable session restarts are observable and do not drop the queue", async () => {
    const events = [];
    const state = await running({ rotateAfter: 1, onSessionEvent: (event) => events.push(event) });
    state.worker.result();
    await state.promise;
    const second = state.client.execute(context({ source: "after-rotation" }));
    await flush();
    assert.equal(state.workers.length, 2);
    assert.deepEqual(
        events.map((event) => [event.type, event.generation, event.reason ?? event.attempt]),
        [
            ["session-started", 1, 1],
            ["session-closed", 1, "rotated"],
            ["session-started", 2, 1],
        ],
    );
    assert.equal(events[1].recoverable, true);
    state.workers[1].ready();
    state.workers[1].result();
    assert.equal((await second).type, "compile-error");
    state.client.dispose();
    assert.equal(events.at(-1).type, "session-closed");
    assert.equal(events.at(-1).recoverable, false);
});
test("queued abort removes only queued job and releases bytes", async () => { const state = await running(); const controller = new AbortController(); const second = state.client.execute(context(), controller.signal); controller.abort(); assert.equal((await second).settledBy, "queued-abort"); assert.equal(state.client.snapshot().queuedBytes, 0); assert.equal(state.client.snapshot().inFlight, 1); state.worker.result(); await state.promise; state.client.dispose(); });
test("active abort sends epoch deadline and bounded grace then kills", async () => { const controller = new AbortController(); const state = harness({ cancelGraceMs: 5 }); const promise = state.client.execute(context(), controller.signal); await flush(); const worker = state.workers[0]; worker.ready(); controller.abort(); const cancel = worker.sent.at(-1); assert.equal(cancel.deadlineMs, state.clock.now() + 5); assert.equal(worker.terminated, 0); state.clock.advance(5); assert.equal((await promise).settledBy, "cancel-grace-terminated"); assert.equal(worker.terminated, 1); state.client.dispose(); });
test("active abort terminal wins grace without killing warm worker", async () => { const controller = new AbortController(); const state = harness(); const promise = state.client.execute(context(), controller.signal); await flush(); const worker = state.workers[0]; worker.ready(); controller.abort(); worker.result(success()); assert.equal((await promise).reason, "consumer"); state.clock.advance(500); assert.equal(worker.terminated, 0); state.client.dispose(); });
test("dispose settles all and is idempotent", async () => { const state = await running(); const second = state.client.execute(context()); state.client.dispose(); state.client.dispose(); assert.equal((await state.promise).reason, "disposed"); assert.equal((await second).reason, "disposed"); assert.equal((await state.client.execute(context())).reason, "disposed"); assert.equal(state.worker.terminated, 1); assert.equal(state.worker.listeners.size, 0); assert.equal(state.clock.tasks.size, 0); assert.equal(state.client.snapshot().cachedAssetBytes, 0); });
test("a rotation factory failure rejects the job without closing the already-retired generation twice", async () => {
    const workers = [];
    const events = [];
    let attempt = 0;
    const { client, fetched } = harness({ rotateAfter: 1, onSessionEvent: (event) => events.push(event), workerFactory: () => {
        if (++attempt === 2) throw new Error("deliberate replacement failure");
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
    } });
    const first = client.execute(context({ source: "old" }));
    await flush();
    workers[0].ready();
    workers[0].result(success());
    assert.equal((await first).type, "success");
    const replacement = await client.execute(context({ source: "rejected" }));
    assert.equal(replacement.code, "worker-create-failed");
    assert.equal(workers[0].terminated, 1);
    assert.deepEqual(events.filter(({ type }) => type === "session-closed").map(({ generation, reason, recoverable }) => [generation, reason, recoverable]),
        [[1, "rotated", true]], "a phantom fatal close would preempt the upper scheduler's error path");
    const recovery = client.execute(context({ source: "next" }));
    await flush();
    const fresh = workers[1];
    assert.ok(fresh?.init());
    assert.equal(fresh.init().generation, 2);
    assert.notEqual(fresh.init().workerInstanceId, workers[0].init().workerInstanceId);
    fresh.ready();
    assert.equal(fresh.compile().job.context.source, "next");
    fresh.result(success());
    assert.equal((await recovery).type, "success");
    assert.equal(fetched.length, 1);
    client.dispose();
});

test("rotation reboots with transferred owned copies but never refetches", async () => { const state = await running({ rotateAfter: 2 }); assert.deepEqual([...new Uint8Array(state.worker.init().assets[0].payload.bytes)], [1, 2, 3]); state.worker.result(); await state.promise; const second = state.client.execute(context()); state.worker.result(); await second; const third = state.client.execute(context()); await flush(); const replacement = state.workers[1]; assert.equal(state.fetched.length, 1); assert.equal(state.client.snapshot().cachedAssetBytes, 3); assert.deepEqual([...new Uint8Array(replacement.init().assets[0].payload.bytes)], [1, 2, 3]); replacement.ready(); replacement.result(); await third; state.client.dispose(); });
test("warm jobs do not initialize or fetch again", async () => { const state = await running(); state.worker.result(); await state.promise; const second = state.client.execute(context()); state.worker.result(); await second; assert.equal(state.worker.sent.filter((message) => message.kind === "initialize").length, 1); assert.equal(state.fetched.length, 1); assert.equal(state.fetched[0].url, `${base}${asset.path}`); state.client.dispose(); });
test("locked asset fetch carries same-origin credentials, rejects redirects, and keeps its abort signal", async () => {
    const state = await running();
    const request = state.fetched[0];
    const url = new URL(request.url);
    assert.equal(request.url, `${base}${asset.path}`);
    assert.equal(url.origin, new URL(base).origin);
    assert.equal(url.pathname, `/deployment/plugins/siyuan-typst-math/${asset.path}`);
    assert.equal(url.search, "");
    assert.equal(url.hash, "");
    assert.equal(request.options.credentials, "same-origin");
    assert.equal(request.options.redirect, "error");
    assert.ok(request.options.signal instanceof AbortSignal);
    assert.equal(request.options.signal.aborted, false);
    state.worker.result();
    await state.promise;
    state.client.dispose();
});
test("construction rejects locked asset bases outside the trusted plugin prefix", () => {
    for (const overrides of [
        { assetBaseUrl: "https://other.test/deployment/plugins/siyuan-typst-math/", trustedOrigin: "https://example.test" },
        { assetBaseUrl: `${base}?download=1` },
        { assetBaseUrl: `${base}#font` },
        { assetBaseUrl: "https://example.test/deployment/plugins/other-plugin/" },
        { assetBaseUrl: "https://example.test/deployment//plugins/siyuan-typst-math/" },
    ])
        assert.throws(() => harness(overrides), TypeError);
});
test("a redirect-rejected asset fetch reports initialization-failed and can be retried", async () => {
    let redirecting = true;
    const state = harness({ fetcher: async (_url, options) => {
        assert.equal(options.redirect, "error");
        if (redirecting)
            throw new TypeError("fetch failed: redirect not allowed");
        return { ok: true, arrayBuffer: async () => Uint8Array.of(1, 2, 3).buffer };
    } });
    const first = state.client.execute(context());
    await flush();
    assert.equal((await first).code, "initialization-failed");
    assert.equal(state.client.snapshot().inFlight, 0);
    assert.equal(state.workers[0].terminated, 1);
    redirecting = false;
    const second = state.client.execute(context());
    await flush();
    assert.equal(state.workers.length, 2);
    state.workers[1].ready();
    state.workers[1].result();
    assert.equal((await second).type, "compile-error");
    state.client.dispose();
});
for (const type of ["error", "messageerror"])
    test(`${type} terminates and settles`, async () => { const state = await running(); state.worker.event(type); assert.equal((await state.promise).type, "infrastructure-error"); assert.equal(state.worker.terminated, 1); state.client.dispose(); });
for (const [name, fetcher, digestFactory] of [["HTTP failure", async () => ({ ok: false }), async () => digest], ["size mismatch", async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(2) }), async () => digest], ["digest mismatch", async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(3) }), async () => "b".repeat(64)]]) {
    test(`${name} settles initialization and allows retry`, async () => { let bad = true; const state = harness({ fetcher: async (...args) => bad ? fetcher(...args) : { ok: true, arrayBuffer: async () => new ArrayBuffer(3) }, digest: async (bytes) => bad ? digestFactory(bytes) : digest }); const first = state.client.execute(context()); await flush(); assert.equal((await first).code, "initialization-failed"); bad = false; const second = state.client.execute(context()); await flush(); state.workers[1].ready(); state.workers[1].result(); await second; state.client.dispose(); });
}
test("dispose aborts fetch and prevents late cache retention", async () => { let finish; let signal; const state = harness({ fetcher: async (_url, options) => { signal = options.signal; return new Promise((resolve) => { finish = resolve; }); } }); const promise = state.client.execute(context()); await flush(); state.client.dispose(); assert.equal(signal.aborted, true); finish({ ok: true, arrayBuffer: async () => new ArrayBuffer(3) }); await flush(); assert.equal((await promise).reason, "disposed"); assert.equal(state.client.snapshot().cachedAssets, 0); assert.equal(state.workers[0].sent.length, 0); });
test("queue count limit rejects without disturbing accepted work", async () => { const state = harness({ maxQueued: 1 }); const first = state.client.execute(context()); const second = await state.client.execute(context()); assert.equal(second.code, "queue-full"); state.client.dispose(); await first; });
test("UTF8 queue byte limit rejects large multibyte context", async () => { const state = harness({ maxQueuedBytes: 1000 }); const outcome = await state.client.execute(context({ source: "中".repeat(400) })); assert.equal(outcome.code, "queue-full"); assert.equal(state.workers.length, 0); state.client.dispose(); });
test("invalid context and unprepared source fail before Worker creation", async () => { const state = harness(); assert.equal((await state.client.execute(context({ textSize: NaN }))).type, "infrastructure-error"); assert.equal((await state.client.execute(context({ mode: "math" }))).code, "unprepared-context"); assert.equal(state.workers.length, 0); state.client.dispose(); });
test("font identity mismatch fails job without compiling", async () => { const state = harness(); const promise = state.client.execute(context({ fontDigest: "b".repeat(64) })); await flush(); state.workers[0].ready(); assert.equal((await promise).code, "engine-mismatch"); assert.equal(state.workers[0].compile(), undefined); state.client.dispose(); });
test("ready engine mismatch terminates initialization", async () => { const state = harness(); const promise = state.client.execute(context()); await flush(); state.workers[0].ready({ engine: { ...engine, fontDigest: "b".repeat(64) } }); assert.equal((await promise).code, "engine-mismatch"); state.client.dispose(); });
test("constructor rejects finite config and manifest violations", () => { for (const overrides of [{ jobTimeoutMs: Infinity }, { initializationTimeoutMs: 0 }, { cancelGraceMs: -1 }, { rotateAfter: 1.5 }, { maxQueued: 4097 }, { maxQueuedBytes: 16777217 }, { assetBaseUrl: "https://other.test/plugins/siyuan-typst-math/", trustedOrigin: "https://example.test" }, { assets: [{ ...asset, path: "../secret" }] }])
    assert.throws(() => harness(overrides), TypeError); });
test("workerFactory exception is structured not rejected", async () => { const state = harness({ workerFactory: () => { throw new Error("broken"); } }); assert.equal((await state.client.execute(context())).code, "worker-create-failed"); state.client.dispose(); });
test("already aborted signal creates no session", async () => { const state = harness(); const controller = new AbortController(); controller.abort(); assert.equal((await state.client.execute(context(), controller.signal)).reason, "consumer"); assert.equal(state.workers.length, 0); state.client.dispose(); });
test("cancellation grace does not extend existing hard compile deadline", async () => {
    const controller = new AbortController();
    const state = harness({ jobTimeoutMs: 10, cancelGraceMs: 50 });
    const promise = state.client.execute(context(), controller.signal);
    await flush();
    state.workers[0].ready();
    state.clock.advance(9);
    controller.abort();
    state.clock.advance(1);
    assert.equal((await promise).code, "compile-timeout");
    assert.equal(state.clock.tasks.size, 0);
    state.client.dispose();
});
test("configured engine is snapshotted before async initialization", async () => {
    const identity = { ...engine };
    const state = harness({ engineIdentity: identity });
    identity.fontDigest = "b".repeat(64);
    const promise = state.client.execute(context());
    await flush();
    state.workers[0].ready();
    state.workers[0].result();
    assert.equal((await promise).type, "compile-error");
    state.client.dispose();
});
test("PDF terminal remains an independent owned buffer", async () => {
    const state = harness();
    const promise = state.client.execute(context({ format: "pdf" }));
    await flush();
    const worker = state.workers[0];
    worker.ready();
    const outcome = success("pdf");
    worker.result(outcome);
    const result = await promise;
    assert.equal(result.type, "success");
    assert.notEqual(result.artifact.bytes, outcome.artifact.bytes);
    assert.equal(outcome.artifact.bytes.byteLength, 1);
    state.client.dispose();
});
test("compile resource transfers preserve caller bytes and input snapshot", async () => {
    const bytes = Uint8Array.of(4, 5, 6).buffer;
    const state = harness();
    const promise = state.client.execute(context({ resources: [{ virtualPath: "/project/image.bin", role: "asset", sizeBytes: 3, sha256: digest, payload: { type: "bytes", bytes } }] }));
    new Uint8Array(bytes).fill(9);
    await flush();
    const worker = state.workers[0];
    worker.ready();
    assert.deepEqual([...new Uint8Array(worker.compile().job.context.resources[0].payload.bytes)], [4, 5, 6]);
    assert.equal(bytes.byteLength, 3);
    worker.result();
    await promise;
    state.client.dispose();
});
test("jobless worker error fails initialization and clears all queued promises", async () => {
    const state = harness();
    const first = state.client.execute(context());
    const second = state.client.execute(context());
    await flush();
    const worker = state.workers[0];
    worker.emit(worker.envelope("error", { code: "assets-mismatch", detail: "rejected" }));
    assert.equal((await first).code, "assets-mismatch");
    assert.equal((await second).code, "assets-mismatch");
    assert.equal(state.clock.tasks.size, 0);
    state.client.dispose();
});
test("postMessage errors settle active without rejected execute", async () => {
    const state = harness();
    const promise = state.client.execute(context());
    await flush();
    const worker = state.workers[0];
    worker.postMessage = () => { throw new Error("clone failed"); };
    worker.ready();
    assert.equal((await promise).code, "worker-post-failed");
    assert.equal(worker.terminated, 1);
    state.client.dispose();
});
test("late ready after disposal cannot resurrect a session", async () => {
    const state = harness();
    const promise = state.client.execute(context());
    await flush();
    const worker = state.workers[0];
    const callback = worker.listeners.get("message");
    const ready = worker.envelope("ready", { engine });
    state.client.dispose();
    callback({ data: ready });
    assert.equal((await promise).reason, "disposed");
    assert.equal(worker.compile(), undefined);
    assert.equal(state.client.snapshot().jobs, 0);
});
test("an idle initialization timeout does not spend the next request's retry budget", async () => {
    const events = [];
    const state = harness({ initializationTimeoutMs: 10, onSessionEvent: (event) => events.push(event) });
    const aborted = [new AbortController(), new AbortController()];
    const first = state.client.execute(context({ source: "first" }), aborted[0].signal);
    const second = state.client.execute(context({ source: "second" }), aborted[1].signal);
    await flush();
    assert.equal(state.workers.length, 1);
    for (const controller of aborted)
        controller.abort();
    assert.equal((await first).reason, "consumer");
    assert.equal((await second).reason, "consumer");
    assert.equal(state.client.snapshot().queued, 0);
    // 首个 Worker 还在初始化，队列已被取消者清空：这次超时没有等待者，不构成一次自动重试。
    state.clock.advance(10);
    assert.equal(state.workers.length, 1, "an empty queue must not open a replacement session");
    assert.equal(state.workers[0].terminated, 1);
    assert.equal(state.clock.tasks.size, 0);
    assert.deepEqual(events.at(-1), {
        type: "session-closed", generation: 1, reason: "initialization-timeout", recoverable: true,
    });
    // 下一个显式请求必须从 attempt=1 开始，并仍拥有一次初始化超时重试。
    const third = state.client.execute(context({ source: "third" }));
    await flush();
    assert.equal(events.at(-1).type, "session-started");
    assert.equal(events.at(-1).generation, 2);
    assert.equal(events.at(-1).attempt, 1, "the request after an idle teardown starts a fresh episode");
    assert.equal(state.workers.length, 2);
    state.clock.advance(10);
    await flush();
    assert.equal(state.workers.length, 3, "the fresh request still owns its single automatic retry");
    assert.equal(state.workers[1].terminated, 1);
    assert.equal(events.at(-1).type, "session-started");
    assert.equal(events.at(-1).generation, 3);
    assert.equal(events.at(-1).attempt, 2);
    const replacement = state.workers[2];
    replacement.ready();
    replacement.result();
    assert.equal((await third).type, "compile-error");
    assert.equal(state.client.snapshot().workerGeneration, 3);
    state.client.dispose();
});
test("cancelling the last request during the retried initialization ends the episode as idle", async () => {
    const events = [];
    const state = harness({ initializationTimeoutMs: 10, onSessionEvent: (event) => events.push(event) });
    const aborted = [new AbortController(), new AbortController()];
    const first = state.client.execute(context({ source: "first" }), aborted[0].signal);
    const second = state.client.execute(context({ source: "second" }), aborted[1].signal);
    await flush();
    state.clock.advance(10);
    await flush();
    assert.equal(state.workers.length, 2, "the first timeout is still retried while work is queued");
    assert.equal(events.at(-1).type, "session-started");
    assert.equal(events.at(-1).attempt, 2);
    // 第二次初始化进行中，最后一个排队请求也取消：此时无人等待，重试预算已用尽。
    for (const controller of aborted)
        controller.abort();
    assert.equal((await first).reason, "consumer");
    assert.equal((await second).reason, "consumer");
    assert.equal(state.client.snapshot().queued, 0);
    state.clock.advance(10);
    assert.equal(state.workers.length, 2, "an empty queue must not open another session");
    assert.equal(state.workers[1].terminated, 1);
    assert.equal(state.clock.tasks.size, 0);
    assert.deepEqual(events.at(-1), {
        type: "session-closed", generation: 2, reason: "initialization-timeout", recoverable: true,
    });
    assert.equal(events.filter((event) => event.type === "session-closed" && event.recoverable === false).length, 0, "nothing was abandoned, so no give-up may reach the composite root");
    const third = state.client.execute(context({ source: "third" }));
    await flush();
    assert.equal(events.at(-1).type, "session-started");
    assert.equal(events.at(-1).generation, 3);
    assert.equal(events.at(-1).attempt, 1);
    state.clock.advance(10);
    await flush();
    assert.equal(state.workers.length, 4);
    assert.equal(events.at(-1).attempt, 2);
    state.workers[3].ready();
    state.workers[3].result();
    assert.equal((await third).type, "compile-error");
    state.client.dispose();
});

// ── ADR-012：静态资产源（jsDelivr）只在主线程 fetch 层生效 ─────────────────────
import { runtimePluginVersion } from "../../src/typst/runtime-assets.ts";

const cdnBase = `https://cdn.jsdelivr.net/npm/siyuan-typst-math@${runtimePluginVersion}/`;
const cdnHarness = (overrides = {}) => harness({
  assetSource: "jsdelivr",
  pluginName: "siyuan-typst-math",
  ...overrides,
});

test("jsdelivr assets are fetched from the version-pinned CDN; the worker keeps the same-origin base", async () => {
  const fallbacks = [];
  const state = cdnHarness({ onAssetSourceFallback: (info) => fallbacks.push(info) });
  const promise = state.client.execute(context());
  await flush();
  assert.deepEqual(state.fetched.map((item) => item.url), [`${cdnBase}${asset.path}`]);
  assert.equal(state.workers.length, 1, "no Worker is created per asset source");
  const init = state.workers[0].init();
  assert.equal(init.assetBaseUrl, base, "the worker protocol still receives the same-origin deployment base");
  assert.deepEqual(fallbacks, []);
  state.workers[0].ready();
  state.workers[0].result();
  await promise;
  state.client.dispose();
});

test("a CDN network/CSP failure falls back to direct once and keeps the Worker session", async () => {
  const fallbacks = [];
  const state = cdnHarness({
    onAssetSourceFallback: (info) => fallbacks.push(info),
    fetcher: async (url) => {
      state.fetched.push({ url });
      if (String(url).startsWith(cdnBase)) throw new TypeError("Failed to fetch");
      return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.of(1, 2, 3).buffer };
    },
  });
  const promise = state.client.execute(context());
  await flush();
  assert.deepEqual(state.fetched.map((item) => item.url), [`${cdnBase}${asset.path}`, `${base}${asset.path}`]);
  assert.equal(fallbacks.length, 1);
  assert.equal(fallbacks[0].reason, "network-or-blocked");
  assert.equal(fallbacks[0].detail, "Failed to fetch");
  assert.equal(state.workers.length, 1);
  assert.equal(state.workers[0].init().assetBaseUrl, base);
  state.workers[0].ready();
  state.workers[0].result();
  await promise;
  state.client.dispose();
});

test("a CDN digest mismatch is rejected and retried from direct", async () => {
  const fallbacks = [];
  const state = cdnHarness({
    onAssetSourceFallback: (info) => fallbacks.push(info),
    fetcher: async (url) => {
      state.fetched.push({ url });
      const cdn = String(url).startsWith(cdnBase);
      return { ok: true, status: 200, arrayBuffer: async () => cdn ? Uint8Array.of(1, 2).buffer : Uint8Array.of(1, 2, 3).buffer };
    },
  });
  const promise = state.client.execute(context());
  await flush();
  assert.equal(fallbacks.length, 1);
  assert.equal(fallbacks[0].reason, "digest");
  assert.equal(fallbacks[0].detail, "Asset integrity mismatch");
  assert.equal(state.fetched.length, 2);
  assert.equal(state.workers[0].init().assetBaseUrl, base);
  state.workers[0].ready();
  state.workers[0].result();
  await promise;
  state.client.dispose();
});

test("direct mode never requests the CDN and never reports a fallback", async () => {
  const fallbacks = [];
  const state = harness({ onAssetSourceFallback: (info) => fallbacks.push(info) });
  const promise = state.client.execute(context());
  await flush();
  assert.deepEqual(state.fetched.map((item) => item.url), [`${base}${asset.path}`]);
  assert.deepEqual(fallbacks, []);
  state.workers[0].ready();
  state.workers[0].result();
  await promise;
  state.client.dispose();
});

// --- packed asset transport -------------------------------------------------
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { transportPathFor } from "../../src/typst/asset-storage.ts";

async function until(condition) {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const value = condition();
    if (value !== undefined && value !== false) return value;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  throw new Error("condition did not settle");
}
const realSha256 = async (bytes) => createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
const packedRaw = Uint8Array.from(Buffer.from("完整中文覆盖 ∫ x² 龘 𠮷\n".repeat(400))).buffer;
const packedTransport = Uint8Array.from(gzipSync(new Uint8Array(packedRaw), { level: 9 })).buffer;
const packedAsset = { path: "fonts/test.ttf", size: packedRaw.byteLength, sha256: await realSha256(packedRaw) };
const packedStorage = {
  schema: 1,
  assets: [{
    path: packedAsset.path,
    rawSize: packedAsset.size,
    rawSha256: packedAsset.sha256,
    transport: {
      path: transportPathFor(packedAsset.path, await realSha256(packedTransport)),
      codec: "gzip",
      size: packedTransport.byteLength,
      sha256: await realSha256(packedTransport),
    },
  }],
};

function packedHarness({ storage = packedStorage, transport = packedTransport, ...overrides } = {}) {
  const fetched = [];
  const state = harness({
    assets: [packedAsset],
    assetStorageMode: "packed",
    digest: realSha256,
    fetcher: async (url, options) => {
      fetched.push({ url: String(url), options });
      const href = String(url);
      if (href.includes("asset-storage.json")) {
        return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from(Buffer.from(JSON.stringify(storage))).buffer };
      }
      if (href.endsWith(storage.assets[0].transport.path)) {
        return { ok: true, status: 200, arrayBuffer: async () => transport };
      }
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    },
    ...overrides,
  });
  return { ...state, fetched };
}

test("packed mode fetches the manifest and hands the decoded bytes to the Worker", async () => {
  const state = packedHarness();
  const promise = state.client.execute(context());
  const worker = await until(() => state.workers[0]?.init() === undefined ? undefined : state.workers[0]);
  const init = worker.init();
  assert.notEqual(init, undefined);
  assert.deepEqual([...new Uint8Array(init.assets[0].payload.bytes)], [...new Uint8Array(packedRaw)]);
  assert.equal(init.assets[0].sizeBytes, packedRaw.byteLength);
  assert.equal(state.client.snapshot().assetStorageMode, "packed");
  assert.deepEqual(state.fetched.map((entry) => new URL(entry.url).pathname.split("/").pop()), [
    "asset-storage.json",
    packedStorage.assets[0].transport.path.split("/").pop(),
  ]);
  worker.ready();
  worker.result();
  await promise;
  state.client.dispose();
});

test("packed mode fails closed when the manifest is missing or corrupt", async () => {
  for (const fetcher of [
    async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }),
    async () => ({ ok: true, status: 200, arrayBuffer: async () => Uint8Array.from(Buffer.from("{bad json")).buffer }),
  ]) {
    const state = harness({ assets: [packedAsset], assetStorageMode: "packed", digest: realSha256, fetcher });
    const outcome = await state.client.execute(context());
    await flush();
    assert.equal(outcome.type, "infrastructure-error");
    assert.equal(outcome.code, "initialization-failed");
    state.client.dispose();
  }
});

test("packed mode rejects a transport whose bytes do not match the manifest", async () => {
  const changed = packedTransport.slice(0);
  new Uint8Array(changed)[12] ^= 1;
  const state = packedHarness({ transport: changed });
  const outcome = await state.client.execute(context());
  await flush();
  assert.equal(outcome.type, "infrastructure-error");
  assert.equal(outcome.code, "initialization-failed");
  state.client.dispose();
});

test("a CDN manifest failure falls back to the direct packed tree", async () => {
  const fallbacks = [];
  const fetched = [];
  const state = harness({
    assets: [packedAsset],
    assetStorageMode: "packed",
    digest: realSha256,
    assetSource: "jsdelivr",
    onAssetSourceFallback: (info) => fallbacks.push(info),
    fetcher: async (url) => {
      fetched.push(String(url));
      const href = String(url);
      if (href.startsWith("https://cdn.jsdelivr.net/")) {
        return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      if (href.includes("asset-storage.json")) {
        return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from(Buffer.from(JSON.stringify(packedStorage))).buffer };
      }
      if (href.endsWith(packedStorage.assets[0].transport.path)) {
        return { ok: true, status: 200, arrayBuffer: async () => packedTransport };
      }
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  });
  const promise = state.client.execute(context());
  const worker = await until(() => state.workers[0]?.init() === undefined ? undefined : state.workers[0]);
  assert.equal(worker.init().assets[0].payload.bytes.byteLength, packedRaw.byteLength);
  assert.equal(fallbacks.length, 1);
  assert.equal(fallbacks[0].reason, "http-status");
  assert.equal(fallbacks[0].detail, "HTTP 404");
  assert.equal(fetched.filter((url) => url.startsWith("https://cdn.jsdelivr.net/")).length, 1);
  assert.match(runtimePluginVersion, /^\d+\.\d+\.\d+$/);
  worker.ready();
  worker.result();
  await promise;
  state.client.dispose();
});

// --- packed brotli transport ------------------------------------------------
import { brotliCompressSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { resetBrotliDecoderForTests } from "../../src/typst/brotli-decoder.ts";

const brotliRaw = Uint8Array.from(Buffer.from("Brotli 完整中文覆盖 ∫ x² 龘 𠮷\n".repeat(400))).buffer;
const brotliPacked = Uint8Array.from(brotliCompressSync(new Uint8Array(brotliRaw))).buffer;
const brotliAsset = { path: "fonts/test.ttf", size: brotliRaw.byteLength, sha256: await realSha256(brotliRaw) };
const brotliStorage = {
  schema: 1,
  assets: [{
    path: brotliAsset.path,
    rawSize: brotliAsset.size,
    rawSha256: brotliAsset.sha256,
    transport: {
      path: transportPathFor(brotliAsset.path, await realSha256(brotliPacked), "br"),
      codec: "br",
      size: brotliPacked.byteLength,
      sha256: await realSha256(brotliPacked),
    },
  }],
};

test("packed brotli mode loads the decoder from the direct base and decodes", async () => {
  resetBrotliDecoderForTests();
  const requests = [];
  const decoderWasm = Uint8Array.from(await readFile(
    new URL("../../node_modules/brotli-dec-wasm/pkg/brotli_dec_wasm_bg.wasm", import.meta.url),
  )).buffer;
  const state = harness({
    assets: [brotliAsset],
    assetStorageMode: "packed",
    digest: realSha256,
    fetcher: async (url) => {
      const href = String(url);
      requests.push(href);
      if (href.endsWith("vendor/brotli-dec.wasm")) return { ok: true, status: 200, arrayBuffer: async () => decoderWasm };
      if (href.includes("asset-storage.json")) {
        return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from(Buffer.from(JSON.stringify(brotliStorage))).buffer };
      }
      if (href.endsWith(brotliStorage.assets[0].transport.path)) {
        return { ok: true, status: 200, arrayBuffer: async () => brotliPacked };
      }
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  });
  const promise = state.client.execute(context());
  const worker = await until(() => state.workers[0]?.init() === undefined ? undefined : state.workers[0]);
  assert.deepEqual([...new Uint8Array(worker.init().assets[0].payload.bytes)], [...new Uint8Array(brotliRaw)]);
  assert.equal(requests.some((href) => href.endsWith("vendor/brotli-dec.wasm")), true);
  worker.ready();
  worker.result();
  await promise;
  state.client.dispose();
});

// --- shared decoded cache and bounded concurrency ---------------------------
import { clearSharedDecodedAssetsForTests } from "../../src/typst/worker-client.ts";

test("a second client reuses decoded bytes by digest without fetching", async () => {
  clearSharedDecodedAssetsForTests();
  const sharedAsset = { path: "fonts/shared.ttf", size: packedRaw.byteLength, sha256: await realSha256(packedRaw) };
  let fetches = 0;
  const make = () => harness({
    assets: [sharedAsset],
    digest: realSha256,
    sharedDecodedAssets: true,
    fetcher: async () => { fetches += 1; return { ok: true, arrayBuffer: async () => packedRaw }; },
  });
  const first = make();
  const firstPromise = first.client.execute(context());
  const firstWorker = await until(() => first.workers[0]?.init() === undefined ? undefined : first.workers[0]);
  firstWorker.ready(); firstWorker.result(); await firstPromise; first.client.dispose();
  const second = make();
  const secondPromise = second.client.execute(context());
  const secondWorker = await until(() => second.workers[0]?.init() === undefined ? undefined : second.workers[0]);
  assert.equal(fetches, 1, "the second client must reuse the shared decoded buffer");
  assert.deepEqual([...new Uint8Array(secondWorker.init().assets[0].payload.bytes)], [...new Uint8Array(packedRaw)]);
  secondWorker.ready(); secondWorker.result(); await secondPromise; second.client.dispose();
});

test("asset loading honours the bounded concurrency limit and keeps manifest order", async () => {
  const assets = [0, 1, 2, 3].map((index) => {
    const bytes = Uint8Array.from(Buffer.from(`资产 ${index} `.repeat(40))).buffer;
    return { path: `fonts/c${index}.ttf`, bytes, size: bytes.byteLength };
  });
  let inFlight = 0;
  let peak = 0;
  const seen = [];
  const state = harness({
    assets: await Promise.all(assets.map(async (asset) => ({ path: asset.path, size: asset.size, sha256: await realSha256(asset.bytes) }))),
    digest: realSha256,
    assetConcurrency: 2,
    fetcher: async (url) => {
      const asset = assets.find((candidate) => String(url).endsWith(candidate.path));
      seen.push(asset.path);
      inFlight += 1; peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return { ok: true, arrayBuffer: async () => asset.bytes };
    },
  });
  const promise = state.client.execute(context());
  const worker = await until(() => state.workers[0]?.init() === undefined ? undefined : state.workers[0]);
  assert.ok(peak <= 2, `peak concurrency ${peak}`);
  assert.deepEqual(worker.init().assets.map((entry) => entry.virtualPath.split("/").pop()), assets.map((asset) => asset.path.split("/").pop()));
  worker.ready(); worker.result(); await promise; state.client.dispose();
});

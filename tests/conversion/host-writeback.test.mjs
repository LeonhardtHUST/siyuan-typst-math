import assert from "node:assert/strict";
import test from "node:test";
import {
  HostKernelError,
  buildMathBlockMarkdown,
  createHostWritebackDeps,
  extractMathBlockContent,
} from "../../src/features/conversion/host-writeback.ts";
import { writeConversion } from "../../src/features/conversion/writeback.ts";

test("从 kramdown 取出公式内容（含属性行）", () => {
  assert.equal(
    extractMathBlockContent("$$\n\\left( x + 1 \\right)\n$$\n{: id=\"abc\" updated=\"20261125094923\"}"),
    "\\left( x + 1 \\right)",
  );
  assert.equal(extractMathBlockContent("$$\na + b\n$$"), "a + b");
  assert.equal(extractMathBlockContent("$$\na + b\n$$\r\n"), "a + b");
});

test("非块级公式的 kramdown 直接报错，不猜", () => {
  for (const bad of ["a + b", "$$\na + b$$", "$a+b$", null, 42]) {
    assert.throws(() => extractMathBlockContent(bad), HostKernelError);
  }
});

test("生成 markdown 并拒绝非法内容", () => {
  assert.equal(buildMathBlockMarkdown("(x + 1)"), "$$\n(x + 1)\n$$");
  assert.throws(() => buildMathBlockMarkdown(""), HostKernelError);
  assert.throws(() => buildMathBlockMarkdown("a $$ b"), HostKernelError);
});

const fakePost = (handlers) => {
  const calls = [];
  return {
    calls,
    post: async (path, body) => {
      calls.push([path, body]);
      const handler = handlers[path];
      if (handler === undefined) throw new Error(`unexpected path ${path}`);
      return handler(body);
    },
  };
};

test("readSource：code 0 时返回内容；not found 返回 null；其它 code 抛错", async () => {
  const ok = createHostWritebackDeps(async () => ({ code: 0, data: { kramdown: "$$\nx\n$$\n{: id=\"a\"}" } }));
  assert.equal(await ok.readSource("a"), "x");

  const missing = createHostWritebackDeps(async () => ({ code: -1, msg: "block not found" }));
  assert.equal(await missing.readSource("a"), null);

  const broken = createHostWritebackDeps(async () => ({ code: -1, msg: "internal error" }));
  await assert.rejects(() => broken.readSource("a"), /getBlockKramdown failed/);
});

test("writeSource：发送正确 payload；非 0 code 抛错", async () => {
  const { post, calls } = fakePost({
    "/api/block/updateBlock": () => ({ code: 0 }),
  });
  const deps = createHostWritebackDeps(post);
  await deps.writeSource("a", "(x + 1)");
  assert.deepEqual(calls[0], ["/api/block/updateBlock", { id: "a", dataType: "markdown", data: "$$\n(x + 1)\n$$" }]);

  const failing = createHostWritebackDeps(async () => ({ code: -1, msg: "locked" }));
  await assert.rejects(() => failing.writeSource("a", "y"), /updateBlock failed/);
});

test("与适配层串起来：正常写回成功", async () => {
  const store = new Map([["a", "\\left( x + 1 \\right)"]]);
  const deps = createHostWritebackDeps(async (path, body) => {
    if (path === "/api/block/getBlockKramdown") {
      return { code: 0, data: { kramdown: `$$\n${store.get(body.id)}\n$$\n{: id="${body.id}"}` } };
    }
    const matched = /^\$\$\n([\s\S]*)\n\$\$$/.exec(body.data);
    store.set(body.id, matched[1]);
    return { code: 0 };
  });
  const result = await writeConversion(
    { id: "a", source: "\\left( x + 1 \\right)", target: "(x + 1)" },
    deps,
  );
  assert.equal(result.status, "written");
  assert.equal(store.get("a"), "(x + 1)");
});

test("与适配层串起来：并发改动导致 stale，不覆盖", async () => {
  let current = "x";
  const deps = createHostWritebackDeps(async (path, body) => {
    if (path === "/api/block/getBlockKramdown") {
      return { code: 0, data: { kramdown: `$$\n${current}\n$$` } };
    }
    current = body.data.split("\n")[1];
    return { code: 0 };
  });
  // 计划生成后、写回前，别处把源改成了 "x + 1"
  const planSource = "x";
  current = "x + 1";
  const result = await writeConversion({ id: "a", source: planSource, target: "y" }, deps);
  assert.equal(result.status, "stale");
  assert.equal(current, "x + 1");
});

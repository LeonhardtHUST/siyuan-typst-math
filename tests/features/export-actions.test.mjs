import assert from "node:assert/strict";
import test from "node:test";
import { copyToClipboard, rasterizePng, triggerDownload } from "../../src/features/formula-export/export-actions.ts";

const makeDownloadDeps = () => {
  const created = [];
  const revoked = [];
  const appended = [];
  return {
    created,
    revoked,
    appended,
    deps: {
      createObjectUrl: (blob) => { created.push(blob); return "blob:fake-1"; },
      revokeObjectUrl: (url) => revoked.push(url),
      createAnchor: () => ({ href: "", download: "", clicked: 0, click() { this.clicked += 1; }, removed: 0, remove() { this.removed += 1; } }),
      appendToBody: (anchor) => appended.push(anchor),
    },
  };
};

test("下载：设置 href/download 并点击一次，最后释放 object URL", () => {
  const { deps, created, revoked, appended } = makeDownloadDeps();
  const result = triggerDownload(new Blob(["x"]), "a.svg", deps);
  assert.deepEqual(result, { ok: true, fileName: "a.svg" });
  assert.equal(created.length, 1);
  assert.equal(appended.length, 1);
  assert.equal(appended[0].href, "blob:fake-1");
  assert.equal(appended[0].download, "a.svg");
  assert.equal(appended[0].clicked, 1);
  assert.equal(appended[0].removed, 1);
  assert.deepEqual(revoked, ["blob:fake-1"], "必须释放 URL，避免泄漏");
});

test("下载：空文件名或抛异常都返回显式失败（不静默）", () => {
  const { deps } = makeDownloadDeps();
  assert.deepEqual(triggerDownload(new Blob(["x"]), "", deps), { ok: false, reason: "empty-file-name" });

  const failing = { ...deps, createObjectUrl: () => { throw new Error("boom"); } };
  const result = triggerDownload(new Blob(["x"]), "a.svg", failing);
  assert.equal(result.ok, false);
  assert.match(result.reason, /boom/);
});

for (const { stage, cleanupThrows, expectedOrder } of [
  { stage: "click", cleanupThrows: false, expectedOrder: ["append", "click", "remove", "revoke"] },
  { stage: "click", cleanupThrows: true, expectedOrder: ["append", "click", "remove", "revoke"] },
  { stage: "append", cleanupThrows: false, expectedOrder: ["append", "remove", "revoke"] },
  { stage: "remove", cleanupThrows: false, expectedOrder: ["append", "click", "remove", "revoke"] },
]) {
  test(`下载：${stage} 抛错${cleanupThrows ? "且清理也抛错" : ""}时保留原始错误并清理`, () => {
    const body = new Set();
    const order = [];
    const revoked = [];
    const failure = new Error(`sentinel-${stage}`);
    const anchor = {
      href: "",
      download: "",
      click() {
        order.push("click");
        if (stage === "click") throw failure;
      },
      remove() {
        order.push("remove");
        body.delete(this);
        if (stage === "remove") throw failure;
        if (cleanupThrows) throw new Error("sentinel-cleanup-remove");
      },
    };
    const result = triggerDownload(new Blob(["x"]), "a.svg", {
      createObjectUrl: () => "blob:fake-body",
      createAnchor: () => anchor,
      appendToBody(node) {
        order.push("append");
        body.add(node);
        if (stage === "append") throw failure;
      },
      revokeObjectUrl(url) {
        order.push("revoke");
        revoked.push(url);
        if (cleanupThrows) throw new Error("sentinel-cleanup-revoke");
      },
    });
    assert.deepEqual(result, { ok: false, reason: failure.message });
    assert.deepEqual(order, expectedOrder);
    assert.equal(body.size, 0, "临时锚点不能留在 fake body 中");
    assert.deepEqual(revoked, ["blob:fake-body"]);
  });
}

const makeRasterDeps = (loaded, encodedMime = "image/png") => {
  const drawn = [];
  const filled = [];
  const requestedMimes = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      fillStyle: "#000",
      fillRect: (x, y, w, h) => filled.push([x, y, w, h]),
      drawImage: (image, x, y, w, h) => drawn.push([x, y, w, h]),
    }),
    toBlob: (callback, type) => {
      requestedMimes.push(type);
      callback(new Blob(["encoded"], { type: encodedMime }));
    },
  };
  return {
    drawn,
    filled,
    requestedMimes,
    canvas,
    deps: {
      createImage: () => {
        const image = { src: "", onload: null, onerror: null, width: 0, height: 0 };
        Object.defineProperty(image, "src", {
          set(value) {
            image._src = value;
            setTimeout(() => (loaded ? image.onload?.() : image.onerror?.(new Error("decode"))), 0);
          },
          get() { return image._src; },
        });
        return image;
      },
      createCanvas: () => canvas,
      createBlobUrl: () => "blob:svg",
    },
  };
};

test("PNG 栅格化：按给定尺寸绘制，透明时不填背景", async () => {
  const { deps, canvas, drawn, filled } = makeRasterDeps(true);
  const blob = await rasterizePng("<svg/>", { width: 240, height: 80 }, deps);
  assert.ok(blob instanceof Blob);
  assert.equal(canvas.width, 240);
  assert.equal(canvas.height, 80);
  assert.deepEqual(drawn, [[0, 0, 240, 80]]);
  assert.equal(filled.length, 0, "透明导出不应填背景");
});

test("PNG 栅格化：有背景时先铺满画布", async () => {
  const { deps, filled } = makeRasterDeps(true);
  await rasterizePng("<svg/>", { width: 10, height: 20, background: "#ffffff" }, deps);
  assert.deepEqual(filled, [[0, 0, 10, 20]]);
});

test("PNG 栅格化：解码失败或尺寸非法返回 null（供调用方降级）", async () => {
  const failing = makeRasterDeps(false);
  assert.equal(await rasterizePng("<svg/>", { width: 10, height: 10 }, failing.deps), null);
  const ok = makeRasterDeps(true);
  assert.equal(await rasterizePng("<svg/>", { width: 0, height: 10 }, ok.deps), null);
});

const beforeDecode = ["createCanvas", "getContext", "createImage", "createBlobUrl", "src"];
const revokeStep = "revoke:blob:png-test";
const rasterOrder = [...beforeDecode, "load", revokeStep, "fillRect", "drawImage", "toBlob"];

for (const stage of [...beforeDecode, "decode", "fillRect", "drawImage", "toBlob", "revoke", "ok"]) {
  test(`PNG 栅格化：${stage} 场景的结果和 URL 释放顺序`, async () => {
    const order = [];
    const png = new Blob(["png"], { type: "image/png" });
    const step = (name) => {
      order.push(name);
      if (stage === name) throw new Error(`sentinel-${stage}`);
    };
    const image = {
      onload: null,
      onerror: null,
      set src(url) {
        assert.equal(url, "blob:png-test");
        step("src");
        queueMicrotask(() => {
          order.push(stage === "decode" ? "error" : "load");
          if (stage === "decode") this.onerror(new Error("decode"));
          else this.onload();
        });
      },
    };
    const deps = {
      createCanvas() {
        step("createCanvas");
        return {
          getContext() {
            step("getContext");
            return { fillRect: () => step("fillRect"), drawImage: () => step("drawImage") };
          },
          toBlob(callback) { step("toBlob"); callback(png); },
        };
      },
      createImage() { step("createImage"); return image; },
      createBlobUrl() { step("createBlobUrl"); return "blob:png-test"; },
      revokeBlobUrl(url) {
        order.push(`revoke:${url}`);
        if (stage === "revoke") throw new Error("sentinel-revoke");
      },
    };
    const result = await rasterizePng("<svg/>", { width: 10, height: 20, background: "#ffffff" }, deps);
    const success = stage === "ok" || stage === "revoke";
    assert.equal(result, success ? png : null);
    const expected = success ? rasterOrder
      : stage === "decode" ? [...beforeDecode, "error", revokeStep]
      : stage === "src" ? [...beforeDecode, revokeStep]
      : rasterOrder.slice(0, rasterOrder.indexOf(stage) + 1);
    assert.deepEqual(order, expected);
  });
}

test("PNG 栅格化：超过单边或总像素限制时不分配画布", async () => {
  const { deps } = makeRasterDeps(true);
  let allocations = 0;
  const tracked = { ...deps, createCanvas() { allocations += 1; return deps.createCanvas(); } };
  for (const [width, height] of [[8193, 1], [1, 8193], [4097, 4096]]) {
    assert.equal(await rasterizePng("<svg/>", { width, height }, tracked), null);
  }
  assert.equal(allocations, 0);
});

test("WebP 栅格化：显式请求 image/webp 时按该 mime 编码并交付 WebP blob", async () => {
  const { deps, requestedMimes } = makeRasterDeps(true, "image/webp");
  const blob = await rasterizePng("<svg/>", { width: 10, height: 20, mime: "image/webp" }, deps);
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, "image/webp");
  assert.deepEqual(requestedMimes, ["image/webp"]);
});

test("WebP 栅格化：默认 mime 仍是 image/png（既有行为不变）", async () => {
  const { deps, requestedMimes } = makeRasterDeps(true, "image/png");
  const blob = await rasterizePng("<svg/>", { width: 10, height: 20 }, deps);
  assert.equal(blob.type, "image/png");
  assert.deepEqual(requestedMimes, ["image/png"], "未指定 mime 时必须向编码器请求 PNG");
});

test("WebP 栅格化：浏览器忽略 webp 退回 png 时返回 null（不把 PNG 当 WebP 交付）", async () => {
  const { deps } = makeRasterDeps(true, "image/png");
  assert.equal(await rasterizePng("<svg/>", { width: 10, height: 20, mime: "image/webp" }, deps), null);
});

test("剪贴板：PNG 优先，失败退回 SVG；都不可用返回 unsupported", async () => {
  const calls = [];
  const pngFirst = await copyToClipboard(async (items) => { calls.push(items.png ? "png" : "svg"); return true; }, { svg: "<svg/>", png: new Blob(["p"]) });
  assert.deepEqual(pngFirst, { status: "copied", kind: "png" });
  assert.deepEqual(calls, ["png"]);

  const svgFallback = await copyToClipboard(async (items) => {
    if (items.png) throw new Error("png-rejected");
    return true;
  }, { svg: "<svg/>", png: new Blob(["p"]) });
  assert.deepEqual(svgFallback, { status: "copied", kind: "svg" });

  assert.deepEqual(await copyToClipboard(null, { svg: "<svg/>" }), { status: "unsupported", reason: "clipboard-unavailable" });
  assert.deepEqual(await copyToClipboard(async () => false, { svg: "<svg/>" }), { status: "unsupported", reason: "write-rejected" });
});

test("保存为资源并插入：三步结果各自可辨，插入失败时源文件仍在", async () => {
  const { savePngToAssets } = await import("../../src/features/formula-export/export-actions.ts");
  const ok = { fileName: "a.png", png: new Blob(["p"]), blockId: "b1" };

  assert.deepEqual(
    await savePngToAssets(ok, { upload: async () => ({ ok: true, path: "assets/a.png" }), insertImage: async () => {} }),
    { status: "inserted", path: "assets/a.png" },
  );

  assert.deepEqual(
    await savePngToAssets(ok, { upload: async () => ({ ok: false, reason: "too-large" }), insertImage: async () => {} }),
    { status: "upload-failed", reason: "too-large" },
  );

  const notInserted = await savePngToAssets(ok, {
    upload: async () => ({ ok: true, path: "assets/a.png" }),
    insertImage: async () => { throw new Error("no-such-block"); },
  });
  assert.equal(notInserted.status, "uploaded-not-inserted");
  assert.equal(notInserted.path, "assets/a.png", "插入失败必须带回路径，不能丢源");

  assert.equal((await savePngToAssets({ ...ok, blockId: "" }, { upload: async () => ({ ok: true, path: "x" }), insertImage: async () => {} })).status, "upload-failed");
});

test("插入宽度：给了屏幕宽度就传给 insertImage，没给传 null（避免 3 倍大）", async () => {
  const { savePngToAssets } = await import("../../src/features/formula-export/export-actions.ts");
  const calls = [];
  const deps = {
    upload: async () => ({ ok: true, path: "assets/a.png" }),
    insertImage: async (id, path, width) => { calls.push([id, path, width]); },
  };
  await savePngToAssets({ fileName: "a.png", png: new Blob(["p"]), blockId: "b1", displayWidth: 45.6 }, deps);
  assert.deepEqual(calls[0], ["b1", "assets/a.png", 45.6], "宽度原样传入，由调用方决定格式");

  calls.length = 0;
  await savePngToAssets({ fileName: "a.png", png: new Blob(["p"]), blockId: "b1" }, deps);
  assert.equal(calls[0][2], null, "没给宽度时传 null");

  calls.length = 0;
  await savePngToAssets({ fileName: "a.png", png: new Blob(["p"]), blockId: "b1", displayWidth: -3 }, deps);
  assert.equal(calls[0][2], null, "非法宽度按 null 处理");
});

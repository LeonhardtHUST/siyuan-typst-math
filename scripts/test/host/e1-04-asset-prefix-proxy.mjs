// E1-04 only: transport shim for the local, isolated frozen SiYuan Web gate.
import { createHash } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { posix } from "node:path";
import { Transform, pipeline } from "node:stream";

const [listenArg, upstreamArg, evidencePath, probeToken, ...extra] = process.argv.slice(2);
const port = (value) => /^\d+$/.test(value ?? "") && Number(value) >= 1024 && Number(value) <= 65535;
if (process.platform !== "win32" || extra.length || !port(listenArg) || !port(upstreamArg)
    || Number(listenArg) === Number(upstreamArg) || !evidencePath || !/^[a-f0-9]{32}$/.test(probeToken ?? "")) {
  throw new Error("Windows only: expected separate proxy/backend ports, a new evidence file and an isolated probe token");
}
const loopback = "127.0.0.1";
const browserHost = `${loopback}:${Number(listenArg)}`;
const browserOrigin = `http://${browserHost}`;
const upstreamHost = `${loopback}:${Number(upstreamArg)}`;
const upstreamOrigin = `http://${upstreamHost}`;
const entry = "/stage/build/desktop/";
const metaName = "siyuan-typst-plugin-asset-prefix";
const prefix = "/tenant/notes";
const pluginRoot = "/plugins/siyuan-typst-plugin-next";
const prefixedRoot = prefix + pluginRoot;
const meta = Buffer.from(`<meta name="${metaName}" content="${prefix}">`);
const marker = Buffer.from("<head>");
const probeHeader = "x-e104-negative-probe";
const negativePaths = new Set([
  "typst-worker.mjs", "wasm/typst_ts_web_compiler_bg.wasm", "fonts/InriaSerif-Regular.ttf",
  "font-coverage.json", "font-manifest.json",
].map((file) => `${pluginRoot}/${file}`));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
writeFileSync(evidencePath, "", { flag: "wx" });
let sequence = 0;

// Forward only origin-form requests from the synthetic browser origin; never become a forward proxy.
function validPeer(req) {
  return req.socket.remoteAddress === loopback && req.headers.host === browserHost
    && (!req.headers.origin || req.headers.origin === browserOrigin)
    && req.url.startsWith("/") && !req.url.startsWith("//") && !req.url.includes("#")
    && !Object.keys(req.headers).some((key) => key === "forwarded" || key.startsWith("x-forwarded-"));
}

function route(req) {
  if (!validPeer(req)) return { kind: "peer-refused", status: 400 };
  const raw = req.url;
  const path = raw.split("?", 1)[0];
  const under = (value, root) => value === root || value.startsWith(`${root}/`);
  // Prevent alternate spellings that the Windows server could normalize into a root alias.
  let canonical;
  try {
    const decoded = decodeURIComponent(path).replaceAll("\\", "/");
    canonical = posix.normalize(posix.normalize(decoded).split("/")
      .map((part) => part.replace(/[. ]+$/u, "")).join("/")).toLowerCase();
  } catch { return { kind: "path-refused", status: 400 }; }
  const negative = req.method === "GET" && req.headers[probeHeader] === probeToken && negativePaths.has(raw);
  if (req.headers[probeHeader] && !negative) return { kind: "probe-refused", status: 400 };
  if (under(canonical, pluginRoot)) {
    if (path === `${pluginRoot}/icon.png` && ["GET", "HEAD"].includes(req.method)) {
      return { kind: "native-icon", upstreamPath: raw };
    }
    return { kind: negative ? "explicit-negative" : "unexpected-root", status: 404 };
  }
  if (under(canonical, prefixedRoot)) {
    const file = path.slice(prefixedRoot.length + 1);
    if (!path.startsWith(`${prefixedRoot}/`) || !["GET", "HEAD"].includes(req.method)
        || !file.split("/").every((part) => /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(part))) {
      return { kind: "prefixed-path-refused", status: 404 };
    }
    return { kind: "prefixed-asset", upstreamPath: raw.slice(prefix.length), asset: file };
  }
  if (req.method === "GET" && raw === entry) return { kind: "injected-entry", upstreamPath: raw };
  return { kind: "stock", upstreamPath: raw };
}

function makeEvidence(req, selected, transport) {
  const row = {
    seq: ++sequence, transport, kind: selected.kind, method: req.method,
    rawPath: req.url, upstreamPath: selected.upstreamPath ?? null, asset: selected.asset ?? null,
    fetchDest: req.headers["sec-fetch-dest"] ?? null, fetchMode: req.headers["sec-fetch-mode"] ?? null,
    fetchSite: req.headers["sec-fetch-site"] ?? null,
  };
  return (details) => appendFileSync(evidencePath, `${JSON.stringify({ ...row, ...details })}\n`);
}

function noHopByHop(headers) {
  const copy = { ...headers };
  for (const key of ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade",
    ...String(headers.connection ?? "").split(",").map((value) => value.trim().toLowerCase())]) delete copy[key];
  return copy;
}

function upstreamRequest(req, selected, upgrade = false) {
  const headers = noHopByHop(req.headers);
  delete headers[probeHeader];
  // Node validates HTTP Host against the actual upstream socket authority.
  // Rebase only the already-checked synthetic browser Origin to that same local
  // authority, so the frozen backend's same-origin API/WS checks still apply.
  headers.host = upstreamHost;
  if (headers.origin === browserOrigin) headers.origin = upstreamOrigin;
  if (upgrade) {
    headers.connection = "Upgrade";
    headers.upgrade = req.headers.upgrade;
  } else if (selected.kind === "injected-entry" || selected.kind === "prefixed-asset") {
    headers["accept-encoding"] = "identity";
    if (selected.kind === "injected-entry") {
      delete headers["if-none-match"];
      delete headers["if-modified-since"];
      delete headers.range;
    }
  }
  return request({ hostname: loopback, port: Number(upstreamArg), path: selected.upstreamPath, method: req.method, headers,
    ...(upgrade ? { agent: false } : {}) });
}

function replyEvidence(status, headers, extra = {}) {
  return { status, mime: headers["content-type"] ?? null, location: headers.location ?? null,
    contentEncoding: headers["content-encoding"] ?? null, ...extra };
}

const textHeaders = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" };
function localReply(req, res, status, text, record, extra = {}) {
  const body = Buffer.from(text);
  res.writeHead(status, { ...textHeaders, "content-length": body.length });
  res.end(body);
  record(replyEvidence(status, textHeaders, { bytes: req.method === "HEAD" ? 0 : body.length,
    sha256: hash(req.method === "HEAD" ? Buffer.alloc(0) : body), complete: true, ...extra }));
}

async function injectEntry(req, res, incoming, record) {
  const headers = noHopByHop(incoming.headers);
  try {
    if (incoming.statusCode !== 200 || !/^text\/html(?:;|$)/i.test(headers["content-type"] ?? "")
        || ![undefined, "identity"].includes(headers["content-encoding"])) throw new Error("unexpected frozen entry response");
    const chunks = [];
    let size = 0;
    for await (const chunk of incoming) {
      if ((size += chunk.length) > 512 * 1024) throw new Error("frozen entry too large");
      chunks.push(chunk);
    }
    const original = Buffer.concat(chunks);
    const start = original.indexOf(marker);
    const end = start + marker.length;
    if (start < 0 || original.indexOf(marker, end) !== -1 || original.includes(metaName)) {
      throw new Error("missing or ambiguous frozen entry head/meta");
    }
    const body = Buffer.concat([original.subarray(0, end), meta, original.subarray(end)]);
    for (const key of ["content-encoding", "etag", "last-modified", "accept-ranges", "content-range", "content-md5", "digest", "content-digest"]) delete headers[key];
    headers["content-length"] = body.length;
    headers["cache-control"] = "no-store";
    res.once("finish", () => record(replyEvidence(200, headers, {
      bytes: body.length, sha256: hash(body), complete: true, originalBytes: original.length, originalSha256: hash(original),
      insertedMeta: meta.toString(),
    })));
    res.writeHead(200, headers).end(body);
  } catch (err) {
    incoming.destroy();
    if (!res.headersSent) localReply(req, res, 502, "Frozen fixture HTML injection failed\n", record, { error: err.message });
    else res.destroy();
  }
}

const server = createServer((req, res) => {
  const selected = route(req);
  const record = makeEvidence(req, selected, "http");
  if (selected.status) {
    req.resume();
    localReply(req, res, selected.status, selected.status === 404 ? "Fixture route not found\n" : "Fixture request refused\n", record);
    return;
  }
  const upstream = upstreamRequest(req, selected);
  upstream.setTimeout(20_000, () => upstream.destroy(new Error("fixture upstream inactivity timeout")));
  upstream.on("error", (err) => {
    if (!res.headersSent) localReply(req, res, 502, "Fixture upstream unavailable\n", record, { error: err.message });
    else res.destroy();
  });
  res.on("close", () => { if (!res.writableFinished) upstream.destroy(); });
  upstream.once("response", (incoming) => {
    if (selected.kind === "injected-entry") { void injectEntry(req, res, incoming, record); return; }
    const headers = noHopByHop(incoming.headers);
    res.writeHead(incoming.statusCode, headers);
    if (selected.kind !== "prefixed-asset") {
      pipeline(incoming, res, (err) => record(replyEvidence(incoming.statusCode, headers, { complete: !err })));
      return;
    }
    const digest = createHash("sha256");
    let bytes = 0;
    const tap = new Transform({ transform(chunk, _encoding, done) {
      bytes += chunk.length;
      digest.update(chunk);
      done(null, chunk);
    } });
    pipeline(incoming, tap, res, (err) => record(replyEvidence(incoming.statusCode, headers,
      { bytes, sha256: digest.digest("hex"), complete: !err })));
  });
  req.pipe(upstream);
});

function responseHead(status, statusMessage, headers) {
  return `HTTP/1.1 ${status} ${statusMessage}\r\n${headers.map(([key, value]) => `${key}: ${value}\r\n`).join("")}\r\n`;
}
function rawPairs(rawHeaders) {
  return rawHeaders.filter((_, i) => i % 2 === 0).map((key, i) => [key, rawHeaders[i * 2 + 1]]);
}

server.on("upgrade", (req, socket, clientHead) => {
  const selected = route(req);
  const record = makeEvidence(req, selected, "websocket");
  function refused(status) {
    socket.end(responseHead(status, status === 502 ? "Bad Gateway" : status === 404 ? "Not Found" : "Bad Request",
      [["Connection", "close"], ["Content-Length", "0"]]));
    record(replyEvidence(status, {}, { complete: true }));
  }
  if (selected.kind !== "stock" || String(req.headers.upgrade).toLowerCase() !== "websocket") {
    refused(selected.status ?? 400);
    return;
  }
  const upstream = upstreamRequest(req, selected, true);
  let answered = false;
  upstream.on("error", () => { if (!answered && !socket.destroyed) refused(502); else socket.destroy(); });
  socket.on("error", () => upstream.destroy());
  socket.on("close", () => upstream.destroy());
  upstream.once("upgrade", (incoming, peer, upstreamHead) => {
    answered = true;
    peer.on("error", () => socket.destroy());
    peer.on("close", () => socket.destroy());
    socket.on("close", () => peer.destroy());
    if (socket.destroyed) { peer.destroy(); return; }
    socket.write(responseHead(incoming.statusCode, incoming.statusMessage, rawPairs(incoming.rawHeaders)));
    if (upstreamHead.length) socket.write(upstreamHead);
    if (clientHead.length) peer.write(clientHead);
    socket.pipe(peer).pipe(socket);
    record(replyEvidence(incoming.statusCode, incoming.headers, { complete: true }));
  });
  upstream.once("response", (incoming) => {
    answered = true;
    const headers = { ...noHopByHop(incoming.headers), connection: "close" };
    const pairs = Object.entries(headers).flatMap(([key, value]) => [value].flat().map((entry) => [key, entry]));
    socket.write(responseHead(incoming.statusCode, incoming.statusMessage, pairs));
    pipeline(incoming, socket, (err) => record(replyEvidence(incoming.statusCode, headers, { complete: !err })));
  });
  upstream.end();
});
server.on("connect", (_req, socket) => socket.destroy());
server.listen(Number(listenArg), loopback);

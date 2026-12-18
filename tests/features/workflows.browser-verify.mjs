// Real browser selection, input events, focus and layout. Only SiYuan's APIs are stubbed.
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/google-chrome-stable"].find(existsSync);
if (!chrome) throw Error("Chrome or Chromium required");

// A virtual-time DOM dump can finish before File.text() or ResizeObserver.
// Run on real time. Chrome's private DevTools pipe carries NUL-delimited JSON
// on fd 3/4, so the page can signal completion without a server or polling.
async function run(dir, url) {
  const browser = spawn(chrome, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--user-data-dir=" + join(dir, "profile"), "--remote-debugging-pipe", "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const closed = new Promise(resolve => browser.once("close", resolve));
  const [input, output] = browser.stdio.slice(3);
  let current = "page startup";
  const done = Promise.withResolvers();
  const timer = setTimeout(() => done.reject(Error("Browser workflow timed out during " + current)), 30000);
  browser.once("error", done.reject);
  browser.once("exit", (code, signal) => done.reject(Error(`Chrome exited during ${current} (${signal ?? code})`)));
  input.on("error", done.reject);
  output.on("error", done.reject);

  let sessionId;
  function send(id, method, params) {
    input.write(JSON.stringify({id, method, params, sessionId}) + "\0");
  }
  function receive({id, result, error, method, params}) {
    if (error) throw Error(error.message);
    if (id === 1) send(2, "Target.attachToTarget", {targetId:result.targetId, flatten:true});
    if (id === 2) {
      sessionId = result.sessionId;
      send(3, "Runtime.enable");
    }
    if (id === 3) send(4, "Runtime.addBinding", {name:"reportWorkflow"});
    if (id === 4) send(5, "Page.navigate", {url});
    if (id === 5 && result.errorText) throw Error(result.errorText);
    if (method === "Runtime.exceptionThrown") throw Error(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method !== "Runtime.bindingCalled" || params.name !== "reportWorkflow") return;
    const message = params.payload;
    if (message.startsWith("RUN ")) current = message.slice(4);
    else if (message.startsWith("PASS ")) done.resolve(message);
    else done.reject(Error(message));
  }
  let buffer = "";
  output.setEncoding("utf8").on("data", chunk => {
    const messages = (buffer + chunk).split("\0");
    buffer = messages.pop();
    try {
      for (const message of messages) receive(JSON.parse(message));
    } catch (error) { done.reject(error); }
  });
  try {
    send(1, "Target.createTarget", {url:"about:blank"});
    console.log(await done.promise);
  } finally {
    clearTimeout(timer);
    browser.kill();
    const force = setTimeout(() => browser.kill("SIGKILL"), 3000);
    await closed;
    clearTimeout(force);
  }
}

const dir = await mkdtemp(join(tmpdir(), "feature-workflows-"));
try {
  await build({
    entryPoints: [fileURLToPath(new URL("./workflows/main.mjs", import.meta.url))],
    bundle: true, platform: "browser", outfile: join(dir, "app.js"),
  });
  const page = join(dir, "index.html");
  await writeFile(page, '<!doctype html><meta charset="utf-8"><body><script src="app.js"></script>');
  await run(dir, pathToFileURL(page).href);
} catch (error) {
  throw Error(error.message.replaceAll(pathToFileURL(dir).href, ""));
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}

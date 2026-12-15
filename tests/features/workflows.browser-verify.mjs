// Real browser selection, input events, focus and layout. Only SiYuan's APIs are stubbed.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/google-chrome-stable"].find(existsSync);
if (!chrome) throw Error("Chrome or Chromium required");
const dir = await mkdtemp(join(tmpdir(), "feature-workflows-"));
try {
  await build({
    entryPoints: [fileURLToPath(new URL("./workflows/main.mjs", import.meta.url))],
    bundle: true, platform: "browser", outfile: join(dir, "app.js"),
  });
  const page = join(dir, "index.html");
  await writeFile(page, '<!doctype html><meta charset="utf-8"><body><script src="app.js"></script>');
  const html = execFileSync(chrome, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--user-data-dir=" + join(dir, "profile"), "--virtual-time-budget=5000",
    "--dump-dom", pathToFileURL(page).href,
  ], { encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"] });
  const title = html.match(/<title>([\s\S]*?)<\/title>/)?.[1];
  if (!title?.startsWith("PASS ")) throw Error(title?.replaceAll(pathToFileURL(dir).href, "") || "Browser workflows did not finish");
  console.log(title);
} finally {
  await rm(dir, { recursive: true, force: true });
}

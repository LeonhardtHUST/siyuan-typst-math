import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export const toolNames = ["formula_context", "formula_edit", "formula_number"];

// SiYuan assigns a hash suffix to the exposed tool name. Include the skill in
// the MCP description too, so callers need not infer a directory from the hash.
export async function buildCopilot(outDir) {
  const descriptions = {};
  for (const tool of toolNames) {
    const dir = resolve(outDir, "skills", tool);
    const text = (await readFile(resolve(root, "skills", tool, "SKILL.md"), "utf8")).replaceAll("\r\n", "\n");
    await mkdir(dir, { recursive: true });
    await writeFile(resolve(dir, "SKILL.md"), text);
    const match = /^---\nname: [\w-]+\ndescription: (.+)\n---\n([\s\S]+)$/.exec(text);
    if (!match) throw new Error("Invalid Copilot skill: " + tool);
    descriptions[tool] = match[1] + "\n" + match[2].trim();
  }
  await build({
    absWorkingDir: root, entryPoints: ["src/features/copilot/kernel.ts"], bundle: true,
    platform: "neutral", format: "iife", target: "es2018", charset: "utf8",
    define: { __COPILOT_SKILLS__: JSON.stringify(descriptions) },
    outfile: resolve(outDir, "kernel.js"),
  });
}

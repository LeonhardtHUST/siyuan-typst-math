import { normalizePath, type Plugin } from "vite";

const noargs = "const ret = new Function(getStringFromWasm0(arg0, arg1));";
const withargs = "const ret = new Function(getStringFromWasm0(arg0, arg1), getStringFromWasm0(arg2, arg3));";
const functionSites = new Map<string, readonly string[]>([
  ["/node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler.mjs", [noargs, withargs]],
  ["/node_modules/@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer.mjs", [noargs]],
]);
const fontInitSuffix = "/node_modules/@myriaddreamin/typst.ts/dist/esm/init.mjs";
const fontNodeFallback = /        const escapeImport = new Function\('m', 'return import\(m\)'\);\n        const fetcher = \(this\.fetcher \|\|= await \(async function \(\) \{[\s\S]+?\n        \}\)\(\)\);/g;
const workerBrowserShims = ["typst-ts-web-compiler", "typst-ts-renderer"].map((pkg) =>
  `/node_modules/@myriaddreamin/${pkg}/pkg/wasm-pack-shim.mjs`);
const wasmNodeFallback = /\nlet nodeJsImportWasmModule = async function\(wasm_name, url\) \{[\s\S]+?\n  setImportWasmModule\(nodeJsImportWasmModule\);\n\}/g;

function hasDirectDynamicFunction(ast: unknown): boolean {
  const pending = [ast];
  while (pending.length !== 0) {
    const value = pending.pop();
    if (value === null || typeof value !== "object") continue;
    const node = value as { type?: string; callee?: { type?: string; name?: string; property?: { name?: string; value?: unknown } } };
    if (node.type === "CallExpression" || node.type === "NewExpression") {
      const name = node.callee?.type === "Identifier" ? node.callee.name
        : node.callee?.type === "MemberExpression" ? node.callee.property?.name ?? node.callee.property?.value : undefined;
      if (name === "Function" || name === "eval") return true;
    }
    for (const child of Object.values(value)) if (child !== null && typeof child === "object") pending.push(child);
  }
  return false;
}

/** Rebind only the three exact wasm-bindgen imports from the pinned SDK, in the browser Worker build. */
export function typstWorkerCspPlugin(policyFile: string): Plugin {
  const expectedModules = [...functionSites.keys(), fontInitSuffix, ...workerBrowserShims];
  const transformed = new Set<string>();
  return {
    name: "typst-worker-pinned-wasm-bindgen-static-functions",
    enforce: "pre",
    transform(code, id) {
      const filename = normalizePath(id.split("?", 1)[0]);
      const module = expectedModules.find((suffix) => filename.endsWith(suffix));
      if (module === undefined) return null;
      transformed.add(module);
      const fontModule = module === fontInitSuffix;
      if (fontModule || workerBrowserShims.includes(module)) {
        const pattern = fontModule ? fontNodeFallback : wasmNodeFallback;
        const matches = [...code.matchAll(pattern)];
        const signature = fontModule ? "escapeImport('node-fetch-cache')" : "escapeImport('fs')";
        if (matches.length !== 1 || !matches[0][0].includes(signature)) {
          this.error(`Pinned Typst Node fallback changed in ${filename}; review before updating the SDK`);
        }
        // The browser constructor already supplies fetch; Worker WASM is passed
        // as verified bytes, never imported from the Node filesystem.
        const replacement = fontModule ? '        const fetcher = this.fetcher;\n        if (typeof fetcher !== "function") throw new TypeError("Typst Worker requires a browser font fetcher");' : "";
        return { code: code.replace(pattern, replacement), map: null };
      }
      const sites = functionSites.get(module);
      if (sites === undefined) return this.error(`Unaccounted browser Worker transform target: ${module}`);
      let patched = code;
      for (const site of sites) {
        const first = patched.indexOf(site);
        if (first < 0 || patched.indexOf(site, first + site.length) !== -1) {
          this.error(`Pinned Typst wasm-bindgen code changed in ${filename}; review its CSP Function binding before updating the SDK`);
        }
        patched = patched.replace(site, site.replace("new Function", "__typstAuditedWasmFunction"));
      }
      const importPolicy = `import { typstWasmStaticFunction as __typstAuditedWasmFunction } from ${JSON.stringify(normalizePath(policyFile))};`;
      return { code: `${importPolicy}\n${patched}`, map: null };
    },
    generateBundle(_output, bundle) {
      const missing = expectedModules.filter((suffix) => !transformed.has(suffix));
      if (missing.length !== 0) this.error(`Missing pinned Typst browser Worker modules: ${missing.join(", ")}`);
      const chunks = Object.values(bundle).filter((entry) => entry.type === "chunk");
      if (chunks.length === 0 || chunks.every((chunk) => !chunk.code.includes("Unsupported pinned Typst WASM Function descriptor"))) {
        this.error("The built Typst Worker lacks the exact static Function policy");
      }
      for (const chunk of chunks) {
        if (hasDirectDynamicFunction(this.parse(chunk.code))) {
          this.error(`Dynamic JavaScript construction remains in Typst Worker chunk ${chunk.fileName}`);
        }
      }
    },
  };
}

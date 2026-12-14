import { dirname, resolve } from "path";
import { copyFile, mkdir } from "node:fs/promises";

import { buildCopilot } from "./scripts/build-copilot.mjs";
import { defineConfig, loadEnv } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import livereload from "rollup-plugin-livereload";
import solidPlugin from "vite-plugin-solid";
import { deterministicReleaseZip } from "./scripts/deterministic-release-zip";
import { applyAssetStorageLayout, normalizeCodecMode, normalizeStorageMode } from "./scripts/build-asset-storage.mjs";
import fg from "fast-glob";

import vitePluginYamlI18n from "./yaml-plugin";
import { typstWorkerCspPlugin } from "./scripts/typst-worker-csp-plugin";
import { buildEvidenceCapture } from "./scripts/publication/capture-build-evidence.mjs";

const env = process.env;
const isSrcmap = env.VITE_SOURCEMAP === "inline";
const isDev = env.NODE_ENV === "development";

const outputDir = env.TYPST_OUTPUT_DIR ? resolve(env.TYPST_OUTPUT_DIR) : isDev ? "dev" : "dist";
// Packed assets are a production release layout. Dev builds (and explicit
// TYPST_ASSET_STORAGE=raw) keep the historic raw byte-for-byte tree.
const assetStorageMode = isDev ? "raw" : normalizeStorageMode(env.TYPST_ASSET_STORAGE);
// Per-asset codec policy: `auto` picks the smaller of gzip-9 and Brotli-11.
const assetCodecMode = normalizeCodecMode(env.TYPST_ASSET_CODEC);
const packageOutputDir = env.TYPST_OUTPUT_DIR ? dirname(resolve(env.TYPST_OUTPUT_DIR)) : "./";
// Opt-in E6-02 build capture. Absent unless an authorized private build sets it;
// the default build must produce identical output with or without this file.
const captureEvidencePath = env.TYPST_CAPTURE_BUILD_EVIDENCE
  ? resolve(env.TYPST_CAPTURE_BUILD_EVIDENCE)
  : null;
/**
 * OPT-TYPLET-01：把 typlet 的 MathML-only 发行文件作为**同源静态资源**发到 dist/vendor/。
 *
 * 为什么不打进主 bundle：轻量数学路径默认关闭（D1），把 240 KB 的第三方 JS 内联进
 * index.js 会让"没开开关的用户"也付这份传输。放到 asset 目录后由运行期 `import()` 按需拉取，
 * 与 wasm/字体同一套 asset_base_url 机制（同源、无 eval、不需要 blob:）。
 *
 * 它**不进** scripts/assets-lock.json：那张表是 Worker 编译器的"锁定运行资产"（字体+WASM），
 * 语义与这里的可选前端资源不同；本文件由构建产物与 release 校验覆盖。
 */
const typletAssetPlugin = (distDir: string) => ({
  name: "copy-typlet-mathml-asset",
  apply: "build" as const,
  // 用 writeBundle 而不是 closeBundle：release ZIP 在 closeBundle 里打包，
  // 若这里也放在 closeBundle，ZIP 先跑就会漏掉 vendor/（实测 gate 报 missing dist file）。
  async writeBundle() {
    const dir = resolve(__dirname, distDir, "vendor");
    await mkdir(dir, { recursive: true });
    await copyFile(resolve(__dirname, "node_modules/typlet/dist/mathml.js"), resolve(dir, "typlet-mathml.js"));
  },
});

const capturePlugin = (distDir: string) =>
  captureEvidencePath === null
    ? []
    : [buildEvidenceCapture({ outPath: captureEvidencePath, repoRoot: __dirname, distDir })];

console.log("isDev=>", isDev);
console.log("isSrcmap=>", isSrcmap);
console.log("outputDir=>", outputDir);

export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },

  plugins: [
    // solidPlugin(),
    // solidPlugin({
    //   babel: {
    //     plugins: ["solid-styled-jsx/babel"],
    //   },
    // }),

    // vitePluginYamlI18n({
    //   inDir: "public/i18n",
    //   outDir: `${outputDir}/i18n`,
    // }),

    ...capturePlugin(outputDir),
    typletAssetPlugin(outputDir),
    {
      name: "typst-copilot-kernel",
      async buildStart() {
        for (const path of await fg(["src/features/copilot/*.ts", "skills/*/SKILL.md"])) this.addWatchFile(path);
        await buildCopilot(outputDir);
      },
    },

    viteStaticCopy({
      targets: [
        { src: "./README*.md", dest: "./" },
        { src: "./MARKETPLACE.md", dest: "./" },
        { src: "./RELEASE_NOTES.md", dest: "./" },
        { src: "./CREDITS.md", dest: "./" },
        { src: "./plugin.json", dest: "./" },
        { src: "./preview.png", dest: "./" },
        { src: "./icon.png", dest: "./" },
        { src: "./asset/*.png", dest: "./asset" },
      ],
    }),
  ],

  define: {
    "process.env.DEV_MODE": JSON.stringify(isDev),
    "process.env.NODE_ENV": JSON.stringify(env.NODE_ENV),
    // The runtime bundle knows which transport layout it was built for; a
    // packed bundle fails closed if the manifest is missing.
    __TYPST_ASSET_STORAGE__: JSON.stringify(assetStorageMode),
  },

  worker: {
    format: "es",
    plugins: () => [typstWorkerCspPlugin(resolve(__dirname, "src/typst/wasm-bindgen-static-functions.ts")), ...capturePlugin(outputDir)],
    rollupOptions: {
      output: {
        entryFileNames: "typst-worker.mjs",
        inlineDynamicImports: true,
      },
    },
  },

  build: {
    outDir: outputDir,
    emptyOutDir: false,
    minify: true,
    sourcemap: isSrcmap ? "inline" : false,

    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      fileName: "index",
      formats: ["cjs"],
    },
    rollupOptions: {
      plugins: [
        ...(isDev
          ? [
              livereload(outputDir),
              {
                name: "watch-external",
                async buildStart() {
                  const files = await fg([
                    "public/i18n/**",
                    "./README*.md",
                    "./plugin.json",
                  ]);
                  for (let file of files) {
                    this.addWatchFile(file);
                  }
                },
              },
            ]
          : [
              // Clean up unnecessary files under dist dir
              cleanupDistFiles({
                patterns: ["i18n/*.yaml", "i18n/*.md"],
                distDir: outputDir,
              }),
              deterministicReleaseZip(outputDir, resolve(packageOutputDir, "package.zip"), {
                prepare: async (distDir) => {
                  await applyAssetStorageLayout({
                    distDir, mode: assetStorageMode, codec: assetCodecMode,
                    lockManifestPath: resolve(__dirname, "scripts/assets-lock.json"),
                    log: (line) => console.log(line),
                  });
                },
              }),
            ]),
      ],

      external: ["siyuan", "process"],

      output: {
        inlineDynamicImports: true,
        entryFileNames: "index.js",
        chunkFileNames: "index.js",
        assetFileNames: (assetInfo) => {
          if (assetInfo.name === "style.css") {
            return "index.css";
          }
          return assetInfo.name;
        },
      },
    },
  },
});

/**
 * Clean up some dist files after compiled
 * @author frostime
 * @param options:
 * @returns
 */
function cleanupDistFiles(options: { patterns: string[]; distDir: string }) {
  const { patterns, distDir } = options;

  return {
    name: "rollup-plugin-cleanup",
    enforce: "post",
    writeBundle: {
      sequential: true,
      order: "post" as "post",
      async handler() {
        const fg = await import("fast-glob");
        const fs = await import("fs");
        // const path = await import('path');

        // 使用 glob 语法，确保能匹配到文件
        const distPatterns = patterns.map((pat) => `${distDir}/${pat}`);
        console.debug("Cleanup searching patterns:", distPatterns);

        const files = await fg.default(distPatterns, {
          dot: true,
          absolute: true,
          onlyFiles: false,
        });

        // console.info('Files to be cleaned up:', files);

        for (const file of files) {
          try {
            if (fs.default.existsSync(file)) {
              const stat = fs.default.statSync(file);
              if (stat.isDirectory()) {
                fs.default.rmSync(file, { recursive: true });
              } else {
                fs.default.unlinkSync(file);
              }
              console.log(`Cleaned up: ${file}`);
            }
          } catch (error) {
            console.error(`Failed to clean up ${file}:`, error);
          }
        }
      },
    },
  };
}

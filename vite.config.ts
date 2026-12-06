import { dirname, resolve } from "path";

import { defineConfig, loadEnv } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import livereload from "rollup-plugin-livereload";
import solidPlugin from "vite-plugin-solid";
import { deterministicReleaseZip } from "./scripts/deterministic-release-zip";
import fg from "fast-glob";

import vitePluginYamlI18n from "./yaml-plugin";
import { typstWorkerCspPlugin } from "./scripts/typst-worker-csp-plugin";
import { buildEvidenceCapture } from "./scripts/publication/capture-build-evidence.mjs";

const env = process.env;
const isSrcmap = env.VITE_SOURCEMAP === "inline";
const isDev = env.NODE_ENV === "development";

const outputDir = env.TYPST_OUTPUT_DIR ? resolve(env.TYPST_OUTPUT_DIR) : isDev ? "dev" : "dist";
const packageOutputDir = env.TYPST_OUTPUT_DIR ? dirname(resolve(env.TYPST_OUTPUT_DIR)) : "./";
// Opt-in E6-02 build capture. Absent unless an authorized private build sets it;
// the default build must produce identical output with or without this file.
const captureEvidencePath = env.TYPST_CAPTURE_BUILD_EVIDENCE
  ? resolve(env.TYPST_CAPTURE_BUILD_EVIDENCE)
  : null;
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
              deterministicReleaseZip(outputDir, resolve(packageOutputDir, "package.zip")),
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

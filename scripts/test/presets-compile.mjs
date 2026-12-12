#!/usr/bin/env node
// E3-01 编译级校验：把「分层预设 preamble + 示例公式」真正喂给锁定的 wasm 编译器。
//
// 覆盖验收里的两条：
//   - 数学/线代/电磁场/信号示例可编译；
//   - 预设错误能定位（坏 preamble 的编译错误行 → 归属到具体层）。
//
// 用法：node scripts/test/presets-compile.mjs   失败时退出码非 0。
import { readFile, realpath, lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadManifest, verifyAssets } from "../verify-assets.mjs";
import { prepareMathSource } from "../../src/renderer/math-source-template.ts";
import { locatePreambleLine, resolvePresets } from "../../src/features/presets/presets.ts";
import { formatPresetMacroDefinitions, preparePresetMacros } from "../../src/features/presets/invalidation.ts";
import { describePresetLocation, mapPreparedPreset } from "../../src/features/presets/diagnostic-hint.ts";
import { t } from "../../src/i18n/index.ts";
import { createHash } from "node:crypto";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const manifest = await loadManifest(join(REPO, "scripts/assets-lock.json"));
const assets = await verifyAssets({ root: join(REPO, "public"), manifest });
const index = new Map();
for (const asset of manifest.assets) index.set(join(assets.root, ...asset.path.split("/")), asset);

const fetchBridge = async (target) => {
  const raw = typeof target === "string" ? target : target instanceof URL ? target.href : String(target?.url ?? target);
  const parsed = new URL(raw);
  if (parsed.protocol !== "file:") throw new Error("blocked");
  const requested = fileURLToPath(parsed);
  await lstat(requested);
  const resolved = await realpath(requested);
  const declared = index.get(resolved);
  if (declared === undefined) throw new Error("not in manifest");
  const bytes = new Uint8Array(await readFile(resolved));
  return new Response(bytes, {
    headers: { "content-type": declared.path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" },
  });
};
globalThis.fetch = fetchBridge;

const compilerModule = await import("@myriaddreamin/typst.ts/dist/esm/compiler.mjs");
const optionsModule = await import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs");
const compiler = compilerModule.createTypstCompiler();
await compiler.init({
  getModule: () => pathToFileURL(join(assets.root, "wasm/typst_ts_web_compiler_bg.wasm")).href,
  beforeBuild: [
    optionsModule.preloadFontAssets({
      assets: ["text", "cjk"],
      assetUrlPrefix: pathToFileURL(join(assets.root, "fonts") + "/").href,
      fetcher: fetchBridge,
    }),
  ],
});

const compile = async (source, queryInline = false, queryProcessor = false) => {
  const path = "/presets/example.typ";
  compiler.addSource(path, source);
  const out = await compiler.compile({ mainFilePath: path, inputs: {}, format: "vector", diagnostics: "full" });
  const errors = [];
  const entries = out?.diagnostics ?? [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry == null) break;
    const severity = typeof entry.severity === "string" ? entry.severity : entry.severity?.severity;
    if (severity === "error") errors.push({ range: entry.range ?? "?", message: String(entry.message ?? "") });
  }
  const output=out?.result;
  const inlineQuery = queryInline && output?.length > 0 ? await compiler.query({mainFilePath:path,selector:'<label>'}) : null;
  return { bytes: output?.length ?? 0, sha256: output?.length > 0 ? createHash('sha256').update(output).digest('hex') : null, errors,
    ...(queryInline ? {inlineQuery} : {}),
    ...(queryProcessor ? {invocations:output?.length > 0 ? await compiler.query({mainFilePath:path,selector:'<processor-hit>'}) : []} : {}) };
};

const preambleLayers = [
  {
    scope: "builtin",
    // 注意：Typst 代码模式里符号要走 sym.*（math.nabla 不存在），这是实测结论。
    preamble: [
      "#let grad = sym.nabla",
      "#let vecf = math.vec",
      "#let dif = math.dif",
      "#let half = 1/2",
    ].join("\n"),
    macros: { grad: "sym.nabla", vecf: "math.vec", dif: "math.dif", half: "1/2" },
  },
  {
    scope: "document",
    preamble: "#let R = $RR$",
    macros: { R: "$RR$" },
  },
];
const resolved = resolvePresets(preambleLayers);

const examples = [
  { name: "数学", content: "integral_0^1 x^2 dif x = 1/3" },
  { name: "线代", content: "mat(1, 2; 3, 4) vecf(x, y) = vecf(1, 2)" },
  { name: "电磁场", content: "grad phi + partial_t vecf(A) = 0" },
  { name: "信号", content: "s(t) = sum_(k=0)^n c_k e^(j 2 pi k f_0 t)" },
];

let failures = 0;
for (const example of examples) {
  const prepared = prepareMathSource({ content: example.content, raw: false, display: "block" });
  const composed = `${resolved.preamble}\n${prepared.source}`;
  const result = await compile(composed);
  if (result.errors.length > 0 || result.bytes === 0) {
    console.log(`FAIL  ${example.name}: ${example.content}`);
    for (const error of result.errors) console.log(`      ${error.range}: ${error.message}`);
    failures += 1;
    continue;
  }
  console.log(`OK    ${example.name}（含 ${Object.keys(resolved.macros).length} 个宏）`);
}

// 坏 preamble：错误行应能映射回具体层
const brokenPreamble = `${resolved.preamble}\n#let broken = (`;
const brokenPrepared = prepareMathSource({ content: "x + 1", raw: false, display: "block" });
const brokenResult = await compile(`${brokenPreamble}\n${brokenPrepared.source}`);
if (brokenResult.errors.length === 0) {
  console.log("FAIL  坏 preamble 竟然编译通过（预期失败）");
  failures += 1;
} else {
  const first = brokenResult.errors[0];
  const matched = /^(\d+):/.exec(String(first.range));
  const line = matched === null ? null : Number(matched[1]) + 1; // 引擎 0 基 → 1 基
  const located = line === null ? null : locatePreambleLine(resolved, line);
  const inBrokenTail = line !== null && line > countLines(resolved.preamble);
  if (located === null || (!inBrokenTail && located.scope === undefined)) {
    console.log(`FAIL  错误行无法定位：range=${first.range} line=${line} located=${JSON.stringify(located)}`);
    failures += 1;
  } else {
    console.log(`OK    坏 preamble 定位到 ${located.scope}:${located.localLine}（合并行号 ${line}）`);
  }
}

// The selected macro is used only via another macro. Exercise the real injected text,
// not a hand-written preamble that accidentally supplies the absent dependency.
const buildMacroPreamble=(source,macros)=>formatPresetMacroDefinitions(preparePresetMacros(source,macros));
for(const [label,display,raw,source] of [
  ['macro chain block','block',false,'Outer + 1'],['macro chain inline','inline',false,'Outer + 1'],
  ['macro chain raw','block',true,'#Outer'],
]) {
  const inputs={Outer:'Middle + 1',Middle:'Base + 1',Base:'2',Unused:'42'};
  const prepare=value=>prepareMathSource({content:source,raw,display,preamble:buildMacroPreamble(source,value)}).source;
  const a=prepare(inputs), b=prepare({...inputs, Base:'9'}), c=prepare({...inputs, Unused:'4'});
  const baseline=await compile(a), changed=await compile(b);
  if(!baseline.bytes||baseline.errors.length||!changed.bytes||changed.errors.length||baseline.sha256===changed.sha256||a!==c) {
    console.log(`FAIL  ${label}: ${JSON.stringify({baseline,changed,unrelatedStable:a===c})}`);failures++;
  } else console.log(`OK    ${label}: dependency changed output; unrelated input bytes identical`);
}

for (const [label,layers,required] of [
  ['transitive macro diagnostic',[{scope:'global',macros:{Outer:'Inner + 2',Inner:'MissingName'}}],t("presets.diagnostic.macro", { macro: "Inner" })],
  ['scoped preamble diagnostic after inserted macro',[{scope:'global',macros:{Outer:'2'}},
    {scope:'document',preamble:'#let probe = Outer\n#let broken = MissingName'}],'（预设 document 层第 2 行）'],
]) {
  const state=resolvePresets(layers),content='Outer + 1';
  const macros=preparePresetMacros(`${state.preamble}\n${content}`,state.macros);
  const prepared=prepareMathSource({display:'block',raw:false,content,preamble:`${formatPresetMacroDefinitions(macros)}${state.preamble}`});
  const result=await compile(prepared.source), first=result.errors[0];
  const mapped=first && describePresetLocation(mapPreparedPreset(prepared.source,state,macros),first.range);
  const span = /^(\d+):(\d+)-(\d+):(\d+)$/.exec(first?.range ?? "");
  const token = span && span[1] === span[3]
    ? prepared.source.split("\n")[Number(span[1])]?.slice(Number(span[2]), Number(span[4]))
    : null;
  if (token !== "MissingName" || mapped !== required || !/unknown variable/.test(first.message)) {
    console.log(`FAIL  ${label}: ${JSON.stringify({result,mapped})}`);failures++;
  } else console.log(`OK    ${label}: ${mapped}; ${first.range}`);
}

// Compiler metadata proves whether an equation hook ran; vector hashes alone
// can change when source locations move, even when plain markup is unaltered.
for (const [label,display,raw,content,expectChange] of [
  ['processor block','block',false,'x + y',true],['processor inline','inline',false,'x + y',true],
  ['processor raw equation','block',true,'$x + y$',true],['processor raw nonmath','block',true,'Arbitrary raw plain content',false],
]) {
  const preamble='#let frame-eq(eq) = [#metadata("called") <processor-hit>#box(eq, inset: 6pt, stroke: 0.75pt + red)]';
  const options={display,raw,content,preamble};
  const base=prepareMathSource(options), changed=prepareMathSource({...options,processor:'frame-eq'});
  const left=await compile(base.source,display==='inline',true), right=await compile(changed.source,display==='inline',true);
  const direct=changed.source.slice(changed.userOffset,changed.userOffset+content.length)===content;
  const pin=display!=='inline'||(JSON.stringify(left.inlineQuery).includes('pt')&&JSON.stringify(right.inlineQuery).includes('pt'));
  if (!(direct&&pin&&left.bytes&&right.bytes&&left.errors.length===0&&right.errors.length===0&&
      Array.isArray(left.invocations)&&left.invocations.length===0&&Array.isArray(right.invocations)&&
      (expectChange ? left.sha256!==right.sha256&&right.invocations.some(x=>x.value==='called') : right.invocations.length===0))) {
    console.log(`FAIL  ${label}: ${JSON.stringify({left,right,direct,pin})}`);failures++;
  } else console.log(`OK    ${label}: offsets unchanged for content; metric=${JSON.stringify(right.inlineQuery??null)}; calls=${right.invocations.length}`);
}
const badProcessor=await compile(prepareMathSource({display:'block',raw:false,content:'x + y',preamble:'#let non-function = 3',processor:'non-function'}).source);
if(badProcessor.bytes!==0||!badProcessor.errors.some(e=>/expected function/.test(e.message))){
  console.log(`FAIL  processor nonfunction: ${JSON.stringify(badProcessor)}`);failures++;
} else console.log(`OK    processor nonfunction returns compiler diagnostic: ${badProcessor.errors[0].message}`);

function countLines(text) {
  return text.length === 0 ? 0 : text.split(/\r\n|\r|\n/).length;
}

console.log(failures === 0 ? "\npresets-compile: all checks passed" : `\npresets-compile: ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);

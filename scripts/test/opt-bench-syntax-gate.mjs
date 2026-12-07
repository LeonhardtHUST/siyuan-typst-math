// OPT-B01 per-symbol Typst syntax gate.
//
// Compiles one symbol/construct per case against the SAME pinned full compiler
// used by the production worker (typst.ts 0.6.1-rc3, src/typst/worker-runtime.ts
// init sequence) and reports accept/reject with the first diagnostic line.
//
// Why this exists: the light fast path must not accept a construct that the real
// full compiler rejects. Merging symbols into one fixture hides exactly which
// constructs are safe to hand to the fast path, so every case here is single-purpose
// and excluded from throughput statistics.
//
// Read-only: writes only tmp/opt-bench/syntax-gate.json.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  REPOSITORY_ROOT,
  compileOne,
  createEngine,
  loadPinnedAssetBytes,
  sha256Hex,
} from "./opt-bench-engine.mjs";
import { BLOCK_TEMPLATE_PREFIX, renderMathSource } from "./opt-bench-fixtures.mjs";

export const SYNTAX_GATE_SCHEMA = "opt-bench-syntax-gate/v1";
export const SYNTAX_GATE_OUTPUT = join(REPOSITORY_ROOT, "tmp", "opt-bench", "syntax-gate.json");

const rawPreamble = ["#set page(height: auto, width: auto, margin: 0pt)", "#set text(size: 13pt)", ""].join("\n");

function rawDocument(body) {
  return `${rawPreamble}${body}\n`;
}

export const SYNTAX_GATE_CASES = Object.freeze([
  { id: "scr", construct: "scr(L)", mode: "math", source: "scr(L)" },
  { id: "cal", construct: "cal(L)", mode: "math", source: "cal(L)" },
  { id: "frak", construct: "frak(g)", mode: "math", source: "frak(g)" },
  { id: "bb", construct: "bb(R)", mode: "math", source: "bb(R)" },
  { id: "sect", construct: "sect", mode: "math", source: "sect" },
  { id: "angle-l", construct: "angle.l", mode: "math", source: "angle.l" },
  { id: "dot", construct: "dot", mode: "math", source: "dot" },
  { id: "arrow-v", construct: "arrow(v)", mode: "math", source: "arrow(v)" },
  { id: "mat", construct: "mat(1,2;3,4)", mode: "math", source: "mat(1, 2; 3, 4)" },
  {
    id: "cases",
    construct: "cases(...)",
    mode: "math",
    source: 'cases(x &"if" x > 0, -x &"otherwise")',
  },
  {
    id: "let-function",
    construct: "#let f(x) = x; f(1)",
    mode: "raw",
    source: "#let f(x) = x\n#f(1)",
  },
  {
    id: "for-loop",
    construct: "#for i in range(3) [#i]",
    mode: "raw",
    source: "#for i in range(3) [#i]",
  },
]);

function firstDiagnosticLine(diagnostics) {
  if (diagnostics === null || diagnostics === undefined) return null;
  const message = diagnostics.sampleMessages?.find((entry) => entry.severity === "error") ?? diagnostics.sampleMessages?.[0] ?? null;
  if (message === null) return null;
  return String(message.message).split("\n")[0].slice(0, 300);
}

export async function runSyntaxGate() {
  const startedAt = performance.now();
  const assets = await loadPinnedAssetBytes({ verify: true });
  const engine = await createEngine(assets);
  // One warm-up compile so JIT/WASM lazy initialization does not dominate the first
  // gate case. Acceptance is not a timing assertion, so this is only for consistency.
  await compileOne(engine, renderMathSource("a + b"), "/opt-bench/syntax-gate/warmup.typ");
  const cases = [];
  for (const gateCase of SYNTAX_GATE_CASES) {
    const templateSource = gateCase.mode === "raw" ? rawDocument(gateCase.source) : renderMathSource(gateCase.source);
    const record = await compileOne(engine, templateSource, `/opt-bench/syntax-gate/${gateCase.id}.typ`);
    const diagnostics = record.diagnostics;
    cases.push({
      id: gateCase.id,
      construct: gateCase.construct,
      mode: gateCase.mode,
      source: gateCase.source,
      templateSource,
      templateSha256: sha256Hex(templateSource),
      templateKind: gateCase.mode === "raw" ? "raw-document" : "production-block-math-template",
      status: record.status,
      accepted: record.status === "success",
      errorFirstLine: record.status === "success" ? null : record.failure === "error diagnostics" ? firstDiagnosticLine(diagnostics) : record.failure,
      failure: record.failure,
      diagnostics,
      diagnosticSeverities: diagnostics === null || diagnostics === undefined ? null : diagnostics.severities,
      compileMs: record.compileMs,
      renderMs: record.renderMs,
      svgBytes: record.svgBytes,
      svgSha256: record.svgSha256,
    });
  }
  const accepted = cases.filter((gateCase) => gateCase.accepted);
  return {
    schema: SYNTAX_GATE_SCHEMA,
    generatedAt: new Date().toISOString(),
    node: process.version,
    engine: {
      pinnedSdk: "typst.ts 0.6.1-rc3",
      compilerWasmBytes: assets.compilerWasmBytes,
      compilerWasmSha256: assets.compilerWasmSha256,
      rendererWasmBytes: assets.rendererWasmBytes,
      fontCount: assets.fontCount,
      fontBytes: assets.fontBytes,
      templatePrefix: BLOCK_TEMPLATE_PREFIX,
      init: "production worker-runtime.ts sequence: preloadRemoteFonts(23 pinned fonts) + disableDefaultFontAssets + deny-all access model + empty package registry",
      warmupCompiles: 1,
    },
    cases,
    summary: {
      total: cases.length,
      accepted: accepted.length,
      rejected: cases.length - accepted.length,
      acceptedIds: accepted.map((gateCase) => gateCase.id),
      rejectedIds: cases.filter((gateCase) => !gateCase.accepted).map((gateCase) => gateCase.id),
      durationMs: performance.now() - startedAt,
    },
    notes: [
      "one construct per case; no throughput statistics are derived from this file",
      "math cases use the production block-math template; code cases (#let/#for) use a raw document with only page/text setup",
      "a fast path must not claim success for any construct listed as rejected here",
    ],
  };
}

const invokedPath = process.argv[1] === undefined ? "" : process.argv[1];
if (invokedPath.length > 0 && (await import("node:path")).resolve(invokedPath) === (await import("node:url")).fileURLToPath(import.meta.url)) {
  try {
    const report = await runSyntaxGate();
    await mkdir(join(REPOSITORY_ROOT, "tmp", "opt-bench"), { recursive: true });
    await writeFile(SYNTAX_GATE_OUTPUT, JSON.stringify(report, null, 2));
    const lines = [
      "| construct | mode | result | error first line | svg bytes |",
      "| --- | --- | --- | --- | --- |",
      ...report.cases.map(
        (gateCase) =>
          `| ${gateCase.construct.replaceAll("|", "\\|")} | ${gateCase.mode} | ${gateCase.accepted ? "ok" : "error"} | ${
            gateCase.errorFirstLine === null ? "" : gateCase.errorFirstLine.replaceAll("|", "\\|")
          } | ${gateCase.accepted ? gateCase.svgBytes : ""} |`,
      ),
    ];
    console.log(lines.join("\n"));
    console.log(JSON.stringify(report.summary));
    console.error(`[opt-bench-syntax-gate] written to ${SYNTAX_GATE_OUTPUT}`);
    process.exit(0);
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    process.exit(1);
  }
}

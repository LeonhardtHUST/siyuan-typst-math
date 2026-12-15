import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { blockPresentationUnitsPerEm } from "../../src/renderer/block-presentation.ts";
import { parseInlineBaselineQuery } from "../../src/renderer/render-requests.ts";

const source = await readFile(
  new URL("../../src/index.ts", import.meta.url),
  "utf8",
);

const count = (pattern) => (source.match(pattern) ?? []).length;

test("worker em baseline round-trips to the pt baseline the host consumed", () => {
  // worker-runtime.ts 用同一 11 单位把 <label> 的 pt 基线折成 em：
  //   inlineBaselineEm = parseInlineBaselineQuery(query) / 11
  // apply_inline_svg_size 收的是 pt 绝对基线，按 (data-height - baselinePt) / 11 求
  // vertical-align；所以主线程必须把它换回 pt，直接传 em 会差 11 倍。
  assert.equal(blockPresentationUnitsPerEm, 11);
  for (const value of ["13pt", "12.5pt", "0.75pt", "0pt"]) {
    const queriedPt = parseInlineBaselineQuery([{ value }]);
    const workerEm = queriedPt / blockPresentationUnitsPerEm;
    const restoredPt = workerEm * blockPresentationUnitsPerEm;
    assert.ok(
      Math.abs(restoredPt - queriedPt) <= Number.EPSILON * Math.max(1, queriedPt) * 4,
      `${value} must round-trip through the worker em baseline`,
    );
  }
  assert.notEqual(13 / blockPresentationUnitsPerEm, 13);
});

test("entry composes one global service and one bounded scoped factory", () => {
  assert.match(
    source,
    /import \{[\s\S]*?createTypstCompileService,[\s\S]*?measureTypstCompileOutput,[\s\S]*?type TypstCompileResult,[\s\S]*?\} from "\.\/typst\/worker-service\.ts";/,
  );
  assert.match(
    source,
    /import \{ getTypstWorkerUrl \} from "\.\/typst\/worker-url\.ts";/,
  );
  assert.equal(count(/createTypstCompileService\(/g), 2);
  assert.match(source, /const compile_service\s*=\s*createTypstCompileService\(\{/);
  assert.match(source, /createDocumentWorkerPool\(\{create:route=>createTypstCompileService/);
  assert.match(source, /pluginName: this\.name/);
  assert.match(source, /assetBaseUrl: asset_base_url/);
  assert.match(source, /trustedOrigin: location\.origin/);
  assert.match(source, /workerUrl: `\$\{getTypstWorkerUrl\(asset_base_url\)\}\$\{asset_version_query\}`/);
  const created = source.indexOf("const compile_service=createTypstCompileService(");
  const stopRuntime = source.indexOf("const stop_runtime = () =>");
  const unload = source.indexOf("onunload() {");
  assert.ok(
    created >= 0 && stopRuntime > created && unload > stopRuntime,
    "the shared service is created in the composition root before shutdown wiring",
  );
});

test("entry routes block and inline rendering through the service", () => {
  // 编译收敛成单一漏斗：块级/行内/预览都经 run_compile 调 compileSvg。
  assert.equal(count(/compile_service\.compileSvg\(/g), 1);
  assert.match(source, /priority:"export",\s*execute:ownedSignal=>run_compile\(prepared\.source,display,display==='inline'&&!resolved\.raw,resolved\.raw\?'raw':'math',ownedSignal,resources,packageRoute\)/);
  assert.match(source, /run_compile\(displayMathTemplate, "block", false, is_raw_typst \? "raw" : "math", signal, snapshot\?\.resources,packageRoute\)/);
  assert.match(source, /run_compile\(template, "inline", !is_raw_typst, is_raw_typst \? "raw" : "math", signal, snapshot\?\.resources,packageRoute\)/);
  assert.equal(count(/if \(compiled\.kind === "cancelled" \|\| !request\.isCurrent\(\) \|\| !packageScopeCurrent\(\)\)/g), 2);
  assert.equal(count(/compiled\.kind === "compile-error"/g), 2);
  // E3-01：诊断先经 annotate_preset_diagnostics（剔除内部路径 + 预设层/行提示）再呈现。
  // 数学块、行内、共享基础设施失败、registry 呈现失败，以及代码预览的编译/基础设施失败。
  assert.equal(count(/presentCompileDiagnostic\(/g), 6);
  assert.match(source, /presentCompileDiagnostic\(shadow, infrastructureOutcome\(error\)\)/);
  // 调用点 2 处（块级 + 行内）；函数自身声明处也含该文本，故按 >=2 断言并单独钉住声明存在。
  assert.ok(
    count(/annotate_preset_diagnostics\(compiled\.outcome, mapPreparedPreset\(/g) >= 2,
    "两处呈现都必须经过预设诊断加工",
  );
  assert.match(source, /const annotate_preset_diagnostics = \(/);
  assert.equal(count(/presentInfrastructureFailure\(/g), 2);
  const renderRegion=source.slice(source.indexOf('const start_formula_render ='),source.indexOf('const render_inline_once ='));
  assert.equal(
    (renderRegion.match(/throw error;/g)??[]).length,
    4,
    "render and retry boundaries retain unrelated failures, as does cancellable scan preparation",
  );
});

test("entry routes both compileSvg calls through the compile scheduler adapter", () => {
  assert.match(
    source,
    /import \{ createCompileSchedulerAdapter \} from "\.\/renderer\/compile-scheduler-adapter\.ts";/,
  );
  assert.equal(count(/createCompileSchedulerAdapter</g), 1);
  assert.match(
    source,
    /createCompileSchedulerAdapter<TypstCompileResult>\(\{\s*measureOutput: measureTypstCompileOutput,\s*\}\)/,
  );
  assert.equal(count(/await compile_through_scheduler\(/g), 2);
  for (const call of source.split("await compile_through_scheduler(").slice(1)) {
    assert.match(call.slice(0, 300), /element,\s*request,\s*render_key,/);
    assert.match(call.slice(0, 300), /resolveRenderSurface\(options\.context \?\? null, element\)/);
    // 执行器参数从对象字面量改为漏斗调用（模板由调用点先合成好）。
    assert.match(call.slice(0, 700), /run_compile\((?:displayMathTemplate|template),/);
  }
  assert.equal(count(/scoped_worker_pool\.compileSvg\(route,request,signal\)/g),1);
  const compileCalls = source.split("compile_service.compileSvg(").slice(1);
  assert.equal(compileCalls.length, 1);
  for (const call of compileCalls) {
    // 真实 worker 入口仍是唯一的执行器；signal 由 run_compile 直接透传。
    // 资源存在时请求对象会带 resources；调用形态统一为 `compileSvg(request, signal)`。
    assert.match(call.slice(0, 200), /^request, signal\)/);
  }
  // 两条渲染路径都把调度器 relay 的 signal 交给 run_compile。
  assert.equal(count(/run_compile\(displayMathTemplate, "block", false, is_raw_typst \? "raw" : "math", signal, snapshot\?\.resources,packageRoute\)/g), 1);
  assert.equal(count(/run_compile\(template, "inline", !is_raw_typst, is_raw_typst \? "raw" : "math", signal, snapshot\?\.resources,packageRoute\)/g), 1);
  // gate revision 原样进入调度请求；区分被动可见表面和全部显式导出表面。
  assert.match(source, /revision: request\.revision,/);
  assert.match(source, /key: render_key,\s*source,/);
  assert.match(source, /surface === "export-bake" \|\| surface === "export-image" \|\| surface === "export-window" \? "export" : "visible"/);
});

test("entry owns scheduler shutdown and releases consumers only at invalidation boundaries", () => {
  const shutdown = /    const stop_runtime = \(\) => \{\n([\s\S]*?)\n    \};/.exec(source)?.[1];
  assert.ok(shutdown, "expected a bounded stop_runtime body");
  const steps = ["close_scoped_presets?.();","unsubscribe_worker_sessions();","compile_scheduler.dispose();","scoped_worker_pool.dispose();","compile_service.dispose();"];
  let previous = -1;
  for (const step of steps) {
    const index = shutdown.indexOf(step);
    assert.ok(index > previous, `missing or out-of-order shutdown step: ${step}`);
    previous = index;
  }
  const releaseStart = source.indexOf("const release_claim = (");
  const releaseEnd = source.indexOf("release_claims = (options", releaseStart);
  assert.ok(releaseStart >= 0 && releaseEnd > releaseStart);
  assert.match(
    source.slice(releaseStart, releaseEnd),
    /compile_scheduler\.releaseConsumer\(element\)/,
  );
  // cleanup_claim_output 服务 not-typst/cache-miss/cancelled 与宿主子树回填，
  // 不是 consumer 生命周期信号：这里不得调用 releaseConsumer。
  const cleanupStart = source.indexOf("const cleanup_claim_output = (");
  const cleanupEnd = source.indexOf("const apply_export_width_hint", cleanupStart);
  assert.ok(cleanupStart >= 0 && cleanupEnd > cleanupStart);
  assert.doesNotMatch(source.slice(cleanupStart, cleanupEnd), /releaseConsumer/);
});

test("entry releases destroyed protyle claims at the destroy boundary only", () => {
  const destroyStart = source.indexOf(
    "const on_destroy_protyle = (event: any) => {",
  );
  const destroyEnd = source.indexOf("// 全局兜底扫描", destroyStart);
  assert.ok(destroyStart >= 0 && destroyEnd > destroyStart);
  const destroyHandler = source.slice(destroyStart, destroyEnd);
  assert.match(destroyHandler, /observer\.disconnect\(\)/);
  assert.match(destroyHandler, /release_destroyed_protyle_claims\(p\)/);
  // 销毁只处理该 protyle 范围；全局 release_claims 只属于卸载/档位切换，
  // cleanup_claim_output 不是 consumer 生命周期信号。
  assert.doesNotMatch(destroyHandler, /release_claims\(/);
  assert.doesNotMatch(destroyHandler, /cleanup_claim_output/);

  const helperStart = source.indexOf("const release_destroyed_protyle_claims = (");
  const helperEnd = source.indexOf("const render_registry_call = async (", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = source.slice(helperStart, helperEnd);
  // 只把已认领/有在途请求的节点纳入候选，避免遍历整棵树。
  assert.match(helper, /for \(const element of claimed_elements\)/);
  assert.match(helper, /for \(const element of registry_claims\)/);
  assert.match(helper, /for \(const element of active_render_requests\.keys\(\)\)/);
  assert.match(helper, /for \(const element of active_render_keys\.keys\(\)\)/);
  // 销毁范围只认 protyle.wysiwyg.element：contentElement 是外层编辑器容器，
  // 拿它当 scope 会把范围放大到相邻视图的子树。
  assert.match(helper, /detail\?\.wysiwyg\?\.element/);
  assert.doesNotMatch(helper, /contentElement/);
  // 归属优先级：实时最近 wysiwyg 根优先（已移动但尚未重认领也按新根算），
  // 没有实时根时才退回认领记录；两者都不落在销毁范围内就不释放。
  assert.match(helper, /element\.closest\?\.\("\.protyle-wysiwyg"\)/);
  assert.match(helper, /claimed_protyle_roots\.get\(element\)/);
  assert.match(helper, /scope\.contains\(root\)/);
  // 断连 + 在途请求不再是归属证据：A/B 共享编译时摘出 B 不能被误杀。
  assert.doesNotMatch(helper, /allowDetached/);
  assert.doesNotMatch(helper, /isConnected/);
  // 释放动作复用 release_claim（invalidate + releaseConsumer + 清预览），
  // 但不使用 deferToActiveRender：要取消的正是销毁范围内在途的请求。
  assert.equal((helper.match(/release_claim\(element, \{ clearFallbackExemption: true \}\)/g) ?? []).length, 1);
  assert.doesNotMatch(helper, /deferToActiveRender/);
  assert.doesNotMatch(helper, /compile_scheduler\.releaseConsumer\(/);
  assert.doesNotMatch(helper, /release_claims\(/);

  // 归属记录在认领时写入、在 release 边界清除；销毁范围据此回收懒加载摘出的节点。
  const releaseStart = source.indexOf("const release_claim = (");
  const releaseEnd = source.indexOf("release_claims = (options", releaseStart);
  assert.ok(releaseStart >= 0 && releaseEnd > releaseStart);
  assert.match(source.slice(releaseStart, releaseEnd), /claimed_protyle_roots\.delete\(element\);/);
  // One shared formula entry captures ownership before any asynchronous preflight.
  assert.match(source, /active_render_requests\.set\(element, request\);[\s\S]{0,220}remember_claim_scope\(element\);/);
  assert.ok(count(/remember_claim_scope\(/g) >= 4);
});

test("entry unload precisely unsubscribes and clears only its own strong references", () => {
  const stopStart = source.indexOf("const stop_runtime = () => {");
  const stopEnd = source.indexOf("this.runtimeStop = stop_runtime;", stopStart);
  assert.ok(stopStart >= 0 && stopEnd > stopStart);
  const stop = source.slice(stopStart, stopEnd);

  // 四个 protyle 事件都按“注册时保存的同一函数引用”退订；不按事件名清空，
  // 因此宿主/其他插件挂在同名事件上的监听器不会被误删。
  for (const name of [
    "loaded-protyle-static",
    "loaded-protyle-dynamic",
    "switch-protyle",
    "destroy-protyle",
  ]) {
    assert.equal(
      count(new RegExp(`this\\.eventBus\\.on\\("${name}", on_`, "g")),
      1,
      `${name} must be registered with a named handler`,
    );
    assert.equal(
      count(new RegExp(`track_event_unsubscribe\\("${name}", on_`, "g")),
      1,
      `${name} must be tracked for an exact off()`,
    );
  }
  assert.match(
    source,
    /stop_event_subscriptions\.add\(\(\) => this\.eventBus\.off\(name, handler\)\);/,
  );
  assert.match(stop, /for \(const unsubscribe of stop_event_subscriptions\) \{/);
  assert.match(stop, /stop_event_subscriptions\.clear\(\);/);

  // 调度与在途记录是强引用，卸载时清零。
  for (const container of [
    "active_render_keys",
    "active_render_requests",
    "active_registry_renders",
  ]) {
    assert.match(stop, new RegExp(`${container}\\.clear\\(\\);`));
  }
  // fallback_notice_roots 是 WeakSet，两个 WeakMap 也同样不构成强引用：
  // 它们不可枚举，也没有 clear()，不得据此假装清理了强引用。
  assert.doesNotMatch(source, /fallback_notice_roots\.(clear|delete)\(/);
  assert.doesNotMatch(source, /katex_fallback_keys\.(clear|delete)\(/);
  assert.doesNotMatch(source, /claimed_protyle_roots\.clear\(/);

  // 停机顺序保持 release_claims → 调度器 → service；自有的 registry 在
  // stop_runtime 结束后注销，同名 window API 只在仍指向本插件时删除。
  const releaseIndex = stop.indexOf(
    "release_claims({ removeHostClaim: true, rerender: true, clearFallbackExemption: true });",
  );
  assert.ok(releaseIndex >= 0);
  const unloadStart = source.indexOf("onunload() {");
  assert.ok(unloadStart > stopEnd);
  const unload = source.slice(unloadStart);
  assert.match(unload, /unregisterMathRenderer\("siyuan-typst-math"\)/);
  assert.equal(
    count(/unregisterMathRenderer\("siyuan-typst-math"\)/g),
    1,
    "the registry entry is removed exactly once",
  );
  assert.ok(
    source.indexOf("stop_runtime();") <
      source.lastIndexOf('unregisterMathRenderer("siyuan-typst-math")'),
    "registry unregister must follow the release/scheduler/service shutdown",
  );
  assert.match(stop, /__typstNextRenderMode === render_mode_api/);
  assert.match(stop, /render_mode_api = null;/);

  // 卸载自己的宿主恢复是显式的（rerender: true）；在途 promise 的收尾被 stopped 拦住，
  // 不会重新打 fallback 标记、弹提示或排定 3 秒重试。
  assert.match(
    source,
    /if \(stopped\) \{\s*\/\/ 卸载后在途编译的收尾不再打标、排队或触发宿主恢复/,
  );
  assert.equal(
    count(/if \(stopped\) \{\s*\/\/ 卸载后遗留的在途 promise：不呈现诊断/g),
    2,
  );
});

test("entry delegates the source templates to the renderer module and keeps cache key inputs", () => {
  assert.match(
    source,
    /import \{\s*cjkTextRule,\s*defaultFontFamilies,\s*prepareMathSource,\s*isFormulaProcessorName,\s*\} from "\.\/renderer\/math-source-template\.ts";/,
  );
  // 块级、行内和编辑器预览共用同一计划。
  assert.match(source, /prepareMathSource\(\{content, display, raw:false, fonts:font_families\}\)/);
  assert.match(source, /prepareMathSource\(\{content,raw:resolved\.raw,display,preamble:preset\.preamble,fonts,processor:preset\.processor\}\)/);
  assert.match(
    source,
    // E3-01：模板合成会带上预设 preamble（无预设时为空串，前缀与历史一致）。
    // E3-01（复核高危）：宏定义必须排在 preamble **之前**，且选取范围含 preamble
    /preamble:`\$\{formatPresetMacroDefinitions\(macros\)\}\$\{resolved\.preamble\}`/,
  );
  assert.match(source, /preparePresetMacros\(`\$\{resolved\.preamble\}\\n\$\{source\}\\n\$\{resolved\.processor/);
  assert.match(source, /const prepared = prepareMathSource\(\{ content: resolved\.content, raw: resolved\.raw, display, preamble: preset\.preamble, fonts: font_families, processor: preset\.processor \}\)/);
  assert.match(source, /const displayMathTemplate = prepared\.source;/);
  assert.match(source, /const template = prepared\.source;/);
  assert.equal(count(/#set page\(height: auto, width: auto, margin: 0pt\)/g), 0);
  assert.equal(count(/#set text\(size: 13pt\)/g), 0);
  assert.equal(count(/\$\{cjkTextRule\}/g), 0);
  assert.equal(count(/\$pin\("l1"\)/g), 0);
  assert.equal(count(/#metadata\(s\.final\(\)\.at\("l1"\)\) <label>/g), 0);
  assert.doesNotMatch(source, /const displayMathTemplate = is_raw_typst/);
  assert.doesNotMatch(source, /const inlineRawTemplate = `/);
  assert.doesNotMatch(source, /const inlineMathTemplate = `/);
  assert.match(source, /preambleVersion: cjkTextRule/);
  assert.match(source, /maxEntries: 1024/);
  assert.match(source, /maxBytes: 16 \* 1024 \* 1024/);
});

test("entry keeps no main-thread Typst SDK path", () => {
  assert.doesNotMatch(source, /@myriaddreamin\/typst\.ts/);
  for (const symbol of [
    "createTypstCompiler",
    "createTypstRenderer",
    "preloadFontAssets",
    "TypstCompiler",
    "TypstRenderer",
    "SerialContextExecutor",
    "withTemporarySource",
    "compiler_executor",
    "init_context",
    "classifyCompileOutcome",
    "parseInlineBaselineQuery",
    "renderSvg",
    "manipulateData",
    "runWithSession",
    "data_selection",
    "font_bytes_cache",
    "cached_font_fetcher",
  ]) {
    assert.equal(
      source.includes(symbol),
      false,
      `${symbol} must not appear in src/index.ts`,
    );
  }
  assert.doesNotMatch(source, /\/tmp\//);
  assert.doesNotMatch(source, /rotateAfter: 400/);
  assert.doesNotMatch(source, /maxQueued: 4096/);
});

test("entry converts the worker em baseline back to presentation units", () => {
  assert.match(source, /const baseline_position_pt =/);
  assert.match(
    source,
    /compiled\.inlineBaselineEm === null\s*\?\s*null\s*:\s*compiled\.inlineBaselineEm \* blockPresentationUnitsPerEm/,
  );
  assert.match(source, /apply_inline_svg_size\(svg, display === "block",/);
  assert.match(source, /apply_inline_svg_size\(svgElem, is_raw_typst, baseline_position_pt\)/);
  assert.equal(count(/run_compile\(template, "inline", !is_raw_typst, is_raw_typst \? "raw" : "math", signal, snapshot\?\.resources,packageRoute\)/g), 1);
});

test("entry reacquires owned previews for start, success, source errors and infrastructure errors", () => {
  assert.match(source, /import \{\s*clearRenderPreview,\s*ensureEditingPreview as mountEditingPreview,\s*ensureRenderPreview as mountRenderPreview,\s*isOwnedPreviewMutation,\s*observePreviewSelection,\s*renderPreviewOutputOf,\s*renderPreviewRootOf,\s*\} from "\.\/renderer\/render-preview\.ts"/);
  assert.match(source, /mountRenderPreview\(element, display, request, mobile_frontend \? \{ \.\.\.options, nativeCaret: true \} : options\)/);
  for (const display of ["block", "inline"]) {
    // 4 个常规路径 + 空源占位 + 空输出兜底；编辑中不再冻结，因此没有第 7 个编辑冻结分支。
    assert.equal(
      count(new RegExp(`ensureRenderPreview\\(element, "${display}", request, options\\)`, "g")),
      6,
    );
    assert.match(source, new RegExp(`renderPreviewRootOf\\(element, "${display}"\\)`));
  }
  assert.match(source, /const allow_detached = explicit_surface === "export-bake";/);
  assert.match(source, /allowDetached: allow_detached, isProjectionCurrent/);
  assert.match(source, /if \(active\?\.isProjectionCurrent !== undefined\) \{\s*if \(!active\.isProjectionCurrent\(\)\) return null;/);
  assert.match(source, /if \(stopped\) \{\s*return null;\s*\}\s*const active = active_render_keys\.get\(element\);/);
  assert.match(source, /active_render_requests\.set\(element, request\);/);
  assert.match(source, /if \(request !== undefined && active_render_requests\.get\(element\) !== request\) \{/);
  assert.match(source, /const mutations = records\.filter\(\(mutation\) => !isOwnedPreviewMutation\(mutation\)\)/);
  assert.match(source, /const normal_block = elements\.filter\([\s\S]*?element\.getAttribute\("data-type"\) === "NodeMathBlock"/);
  assert.match(source, /normal_block\s*\.concat\(normal_first_block\)\s*\.concat\(normal_second_block\)/);
  assert.doesNotMatch(source, /claimed_container/);
  assert.match(source, /clearRenderPreview\(element, display\)/);
  assert.match(source, /renderPreviewOutputOf\(element, display\)/);
});

test("entry adapts the registry renderer to commit-only semantics and context fields", () => {
  assert.match(source, /import \{\s*docEngineFromAttributes,\s*hasAssistantTypographyAncestor,\s*nativePreviewContentOf,\s*queryEmbedResultOf,\s*queryEmbedSourceRoot,\s*isEditableRenderSurface,\s*normalizeRenderSurface,\s*resolveRenderDocMode,\s*resolveRenderSurface,\s*type RenderDocMode,\s*\} from "\.\/renderer\/render-surface\.ts"/);
  assert.match(
    source,
    /registerMathRenderer\("siyuan-typst-math", \{[\s\S]*?render: \(context: MathRenderContext\) => render_claim\(context\),[\s\S]*?isRendered: \(element: HTMLElement\) => is_claim_rendered\(element\),[\s\S]*?release: \(element: HTMLElement\) =>\s*release_claim\(element, \{ deferToActiveRender: true \}\),/,
  );
  assert.match(source, /const render_claim = \(context: MathRenderContext\): Promise<boolean> => \{/);
  assert.match(source, /call\.result = render_registry_call\(context, call\)/);
  assert.match(source, /key === null \|\| active_render_requests\.has\(element\)/);
  assert.match(source, /inline_svg_keys\.get\(output\) === key/);
  assert.match(source, /attempt\.status === "abandoned"/);
  assert.match(source, /return abandonedAttempt\("global-default-fallback"\)/);
  assert.match(
    source,
    /if \(\s*attempt\.status === "committed" &&\s*display === "inline" &&\s*queryEmbedResultOf\(element\) === null &&\s*doc_mode === "editable" &&\s*isEditableRenderSurface\(surface\) &&\s*resolveRenderDocMode\(null, element, surface\) === "editable"\s*\)/,
  );
  assert.match(source, /context\.applyInlineMathBoundaries\?\.\(\);/);
  assert.match(source, /const is_extended_context =/);
  assert.match(source, /typeof context\.docMode === "string"/);
  assert.match(source, /const explicit_surface = normalizeRenderSurface\(context\?\.surface\);/);
  assert.match(source, /const allow_detached = explicit_surface === "export-bake";/);
  assert.match(source, /engineDecision: decision/);
  assert.match(source, /fallback_global_errors = registry_supported;/);
  assert.match(source, /katex_fallback_keys\.get\(element\) === render_key/);
  assert.equal(count(/request_katex_fallback\(element, render_key\)/g), 2);
  assert.match(source, /if \(!active_registry_renders\.has\(element\)\) \{/);
  // 3 处：render_mode 切换、light_math 切换、以及宿主 KaTeX 回退豁免清理。
  // 每一处都必须是"用户可见的引擎语义变化"，不得被渲染主路径随意调用。
  assert.equal(count(/release_claims\(\{ removeHostClaim: true, rerender: true, clearFallbackExemption: true \}\)/g), 3);
  assert.match(source, /release: \(element: HTMLElement\) =>\s*release_claim\(element, \{ deferToActiveRender: true \}\),/);
  assert.match(source, /const host_math_render = \(\s*element: HTMLElement,[\s\S]{0,150}\): boolean =>/);
  assert.match(source, /host\.mathRender\(element, undefined, replay\.maxWidth, replay\.options\)/);
  assert.match(source, /registry_refresh_pending\.has\(element\)/);
  assert.match(source, /window as any\)\?\.Protyle/);
  assert.match(source, /const is_claim_rendered = \(element: HTMLElement\): boolean =>/);
  assert.match(source, /output\.getAttribute\("data-typst-diagnostic"\) !== null/);
});

test("entry exempts KaTeX fallback nodes from the typst-math hide rule and refuses AI surfaces", () => {
  assert.match(source, /const KATEX_FALLBACK_ATTR = "data-typst-katex-fallback";/);
  assert.equal(count(/:not\(\[data-typst-katex-fallback\]\)/g), 2);
  assert.equal(count(/:not\(\[data-type="NodeBlockQueryEmbed"\] > \.protyle-wysiwyg__embed \*\)/g), 2);
  assert.match(source, /element\.setAttribute\(KATEX_FALLBACK_ATTR, "1"\);/);
  assert.match(source, /notify_global_fallback_once\(element\);/);
  assert.ok(count(/element\.removeAttribute\(KATEX_FALLBACK_ATTR\);/g) >= 3);
  assert.match(source, /const is_unclaimable_surface = \(/);
  assert.match(source, /resolveRenderSurface\(context \?\? null, element\) === "ai-message"/);
  assert.match(source, /hasAssistantTypographyAncestor\(element\)/);
  assert.ok(count(/is_unclaimable_surface\(/g) >= 4);
  assert.match(source, /const mark_katex_fallback = \(element: HTMLElement\): void => \{[\s\S]{0,300}claimed_elements\.add\(element\);/);
  assert.ok(count(/mark_katex_fallback\(/g) >= 8);
  assert.equal(count(/options\.clearFallbackExemption === true/g), 2);
  assert.ok(source.includes('document.querySelectorAll<HTMLElement>(`[${KATEX_FALLBACK_ATTR}]`)'));
  assert.equal(count(/presentInfrastructureFailure\([\s\S]{0,400}mark_katex_fallback\(element\);/g), 2);
  assert.doesNotMatch(source, /attempt\.reason === "global-default-fallback"/);
});

test("entry owns one lazy native-editor enhancer and its exact event subscription", () => {
  assert.match(source, /import \{ createNativeMathEditorEnhancer(?:, type NativeMathEditorEnterTarget)? \} from "\.\/editor\/native-math-editor\.ts"/);
  assert.match(source, /enter: \{\s*resolve: \(shiftKey: boolean\)/);
  assert.match(source, /labels: \(\) => \(\{ autoRefresh: t\("editor\.autoRefresh"\) \}\)/);
  assert.equal(count(/installFormulaPanelExport\(/g), 1, "the panel export menu is installed exactly once per editor");
  assert.match(source, /onPanelReady: \(panel, renderElement\) =>/);
  assert.match(source, /resolveFormats: \(\) => export_settings_store\.get\(\)\.formats/);
  assert.match(source, /mime: "image\/webp"/);
  assert.equal(count(/createNativeMathEditorEnhancer\(/g), 1);
  assert.equal(count(/this\.eventBus\.on\("open-noneditableblock", on_native_editor_open\)/g), 1);
  assert.equal(count(/this\.eventBus\.off\("open-noneditableblock", on_native_editor_open\)/g), 1);
  assert.equal(count(/native_editor\.dispose\(\)/g), 1);
  const openHandler = /const on_native_editor_open = \(event: CustomEvent\) => \{([\s\S]*?)\n    \};/.exec(source)?.[1];
  assert.match(openHandler ?? "", /if \(!stopped\) \{[\s\S]*attach_observer\(event\.detail\?\.protyle\);\s*native_editor\.enhance\(event\.detail\)/);
  assert.match(source, /const stop_editor = stop_native_editor;\s*stop_native_editor = null;/);
  assert.doesNotMatch(source, /console\.[a-z]+\([^\n]*(?:expectedValue|actualValue|context\.source)/);
});

test("entry wires the version-pinned static asset source before creating the compiler service", () => {
  assert.match(source, /assetSource: startup_asset_source/);
  assert.match(source, /parseAssetSettings\(\(startup_settings as Record<string, unknown>\)\.assets\)/);
  assert.match(source, /onAssetSourceFallback: \(\{ reason, detail \}/);
  assert.ok(source.indexOf("startup_asset_source") < source.indexOf("const compile_options"), "the setting is read before the service is created");
});

test("entry owns the service shutdown exactly once", () => {
  assert.equal(count(/compile_service\.dispose\(\);/g), 1);
  const shutdown = /    const stop_runtime = \(\) => \{\n([\s\S]*?)\n    \};/.exec(source)?.[1];
  assert.ok(shutdown?.includes("compile_service.dispose();"));
  assert.ok(shutdown?.includes("close_conversion_preview?.();"));
  assert.doesNotMatch(source, /编译实例轮换失败/);
});

test("导出菜单：不依赖调试钩子，且每个入口都有错误处理（上一轮功能回退的结构性防护）", () => {
  // 上一轮把调试入口收进 ?typst-debug=1 后，两个 PNG 菜单项仍在调 window.__typstNextExport，
  // 导致生产点「下载 PNG」必抛且静默。任何门禁都没拦住——因为没有菜单层断言。
  const start = source.indexOf('label: t("index.copy-svg")');
  const end = source.indexOf('label: t("index.save-png-to-assets")');
  assert.ok(start > 0 && end > start, "找不到导出菜单区域");
  const menuSection = source.slice(start, end + 600);
  assert.equal(menuSection.includes("__typstNextExport"), false, "菜单不得依赖调试钩子（生产会被开关切断）");

  // 标签已走 i18n；这里按 key 定位，并检查每个处理器都有失败出口。
  for (const [label, key] of [
    ["复制公式 SVG", "index.copy-svg"],
    ["下载公式 SVG", "index.download-svg"],
    ["下载公式 PNG", "index.download-png"],
    ["下载公式 PNG（白底）", "index.download-png-white"],
    ["保存为图片并插入", "index.save-png-to-assets"],
  ]) {
    const at = source.indexOf(`label: t("${key}")`);
    assert.ok(at > 0, `找不到菜单项 ${label}`);
    const handler = source.slice(at, at + 900);
    assert.ok(
      /safe_export\(|\.catch\(/.test(handler),
      `${label} 的处理器既没有 safe_export 也没有 .catch —— 失败会静默`,
    );
  }
});

test("调试钩子只在显式调试参数下安装", () => {
  assert.match(source, /typst-debug/);
  const hookAt = source.indexOf("__typstNextExport");
  assert.ok(hookAt > 0);
  const before = source.slice(Math.max(0, hookAt - 400), hookAt);
  assert.match(before, /typst-debug/, "安装调试钩子前必须有 typst-debug 判断");
});

test("registry 空输出不再回退到空 KaTeX（0.1.4 真机消失路径的结构性防护）", () => {
  const start = source.indexOf("const render_registry_call = async (");
  const end = source.indexOf("const render_claim = ", start);
  assert.ok(start > 0 && end > start, "找不到 registry 渲染函数");
  const section = source.slice(start, end);
  const emptyAt = section.indexOf("isEmptyRenderFailure(error)");
  assert.ok(emptyAt > 0, "registry catch 必须先分类空输出");
  assert.match(section.slice(emptyAt), /preserve_last_good_or_empty\(element, display\)/);
  assert.match(source, /presentEmptyFormula\(shadow, display/);
  assert.match(section.slice(emptyAt), /return true;/);
  // 空输出分支必须在通用 KaTeX 回退之前；否则宿主仍会写入空 katex-display。
  const fallbackAt = section.indexOf('console.warn("[typst] 注册表渲染失败，回退 KaTeX:"');
  assert.ok(fallbackAt > emptyAt, "空输出分支必须早于通用回退");
});

test("data-editing 残留但公式面板不可见时解除冻结", () => {
  const start = source.indexOf("const host_formula_editor_visible");
  const end = source.indexOf("const on_formula_editing_change", start);
  assert.ok(start > 0 && end > start, "找不到编辑面板可见性判定");
  const section = source.slice(start, end);
  assert.match(section, /display\\s\*:\\s\*none/);
  assert.match(section, /isEditingFormula\(element\)/);
});

test("formula toolbar hints preserve host pin state and leave document typing to SiYuan", () => {
  const start = source.indexOf("onPanelReady: (panel, renderElement) =>");
  const panel = source.slice(start, source.indexOf("onNotice: (reason) =>", start));
  assert.ok(panel.includes("applyShortcutHints()"));
  const hints = panel.slice(panel.indexOf("const applyHoverHint"), panel.indexOf("applyShortcutHints();"));
  assert.ok(hints.includes("applyHoverHint(pinButton"));
  assert.doesNotMatch(hints, /(?:set|remove)Attribute\(["']aria-label["']/);
  assert.doesNotMatch(panel, /document\.addEventListener\(["'](?:keydown|paste)["']/);
});

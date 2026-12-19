/*
 * Copyright (c) 2024 by frostime. All Rights Reserved.
 * @Author       : frostime
 * @Date         : 2024-06-12 19:48:53
 * @FilePath     : /src/index.ts
 * @LastEditTime : 2024-07-12 18:25:44
 * @Description  :
 */
import { Plugin, Setting, fetchPost, showMessage as showHostMessage } from "siyuan";
import { installFormulaCopy } from "./editor/formula-copy.ts";
import { installFormulaSelectionKeys } from "./editor/formula-selection-keys.ts";
import { installFormulaTypeSelect } from "./editor/formula-type-select.ts";
import { convertMathType, hasLineComment } from "./editor/convert-math-type.ts";
import { editorActionNotice, formatNotification } from "./notifications.ts";
import { exportFailureDetail } from "./features/export-notices.ts";
import * as siyuanApi from "siyuan";
import type { IEventBusMap, IProtyle } from "siyuan";
import { createUsageController } from "./features/usage/index.ts";
import { motionDuration, motionProperty } from "./editor/motion.ts";
import { animatePanelIn, panelPopupMotion } from "./editor/panel-motion.ts";
import { contextualDialogMotion, mountToolPopup, toolPopupCss, type ToolAnchor } from "./editor/tool-popup.ts";
import { installPluginSelectControls, selectControlsCss } from "./editor/select-controls.ts";
import { pluginScrollbarCss } from "./editor/scrollbars.ts";
import { installPanelCloseAnimation } from "./editor/panel-close.ts";
import { createNativeMathSave, DetachedFormulaError } from "./editor/native-math-save.ts";
import { installFormulaPanelTools, formulaToolbarCss } from "./editor/formula-panel-tools.ts";
import { createNativeMathEditorEnhancer, type NativeMathEditorEnterTarget } from "./editor/native-math-editor.ts";
import { t, currentLocale } from "./i18n/index.ts";
import { defaultFormat, readFormat } from "./features/structure-tags/template.ts";
import { createTagSession } from "./features/structure-tags/session.ts";
import { catalogDelta, maxCatalogBytes, readCatalog } from "./features/structure-tags/catalog.ts";
import { mountTagSettings } from "./features/structure-tags/settings.ts";
import { installMarkdownNavigation } from "./features/native-export/markdown.ts";
import type { ConversionDirection } from "./features/conversion/plan.ts";
import { previewFormulaConversion } from "./features/conversion/preview.ts";
import { buildDiffRows, renderDiff } from "./features/conversion/diff-view.ts";
import {
  createFormulaEditorModel,
  editDraft,
  setComposing,
  validateDraft,
  type FormulaEditorModel,
  type ValidationResult,
} from "./features/formula-editor/editor.ts";
import { createFormulaEditorDialog, type EditorElementLike } from "./features/formula-editor/dialog.ts";
import { libraryCompletionSource, readSymbolLibrary, type SymbolLibrary } from "./features/symbol-library/library.ts";
import { createSnippetPreferenceStore, readSnippetPreferenceFile, snippetPreferencesFilename } from "./features/snippets/preferences.ts";
import {
  buildEditorSettingsItems,
  createEditorSettingsStore,
  defaultEditorSettings,
  parseEditorSettings,
} from "./features/settings/editor-settings.ts";
import {
  buildExportSettingsItems,
  createExportSettingsStore,
  defaultExportSettings,
  parseExportSettings,
} from "./features/settings/export-settings.ts";
import {
  buildAssetSettingsItems,
  createAssetSettingsStore,
  defaultAssetSettings,
  parseAssetSettings,
  type AssetSource,
} from "./features/settings/asset-settings.ts";
import { createSettingsNavigation, prepareSettingsActionElement, typstSettingsStyles } from "./features/settings/settings-layout.ts";
import { fullwidthPunctuationBlankSide, normalizeInlineMarginSettings, punctuationAdjacentToFormulaBlank, resolveInlineMarginPlan } from "./features/inline-margin.ts";
import { matchesShortcut, shortcutHint } from "./features/settings/shortcut-settings.ts";
import {
  buildColorSchemeItems,
  colorSchemeVariables,
  createColorSchemeStore,
  defaultColorScheme,
  parseColorScheme,
  type ColorScheme,
} from "./features/settings/color-scheme-settings.ts";
import {
  buildHistorySettingsItems,
  createHistorySettingsStore,
  defaultHistorySettings,
  parseHistorySettings,
  retentionPolicyFromSettings,
} from "./features/settings/history-settings.ts";
import { installEditorInput } from "./features/editor-input/index.ts";
import { createFormulaSessions, sessionKey } from "./features/formula-history/session.ts";
import { createHistoryCapture } from "./features/formula-history/capture.ts";
import { readFormulaCapture } from "./features/formula-history/capture-context.ts";
import { createFormulaHistoryStore } from "./features/formula-history/store.ts";
import { createHostHistoryIo } from "./features/formula-history/host-store.ts";
import { inspectInlineRestore, restoreCheckpoint } from "./features/formula-history/restore.ts";
import { createFormulaHistoryPanel, createHistoryBrowser } from "./features/formula-history/ui.ts";
import { failed, type FormulaCheckpoint } from "./features/formula-history/types.ts";
import { privateFontRegistryMaxBytes, privatePackageRegistryMaxBytes, privateSettingsMaxBytes, readPluginPrivateJson } from "./features/resources/plugin-private-json.ts";
import { checkDelimiterBalance } from "./features/formula-editor/syntax.ts";
import { resolveEditorTypstDraft } from "./features/formula-editor/preview-source.ts";
import { parseUserRange, resolveDiagnosticTargets } from "./features/formula-editor/diagnostics.ts";
import { draftHighlightStyles } from "./features/formula-editor/highlight.ts";
import { presetFingerprint, resolvePresets, type PresetLayer, type ResolvedPreset } from "./features/presets/presets.ts";
import { selectLayersForContext, type PresetTarget } from "./features/presets/targets.ts";
import { scopedDraft, scopedRevision, updateScopedPreset } from "./features/presets/scoped-editor.ts";
import { showScopedPresetDialog, type ScopedPresetSaveResult, type ScopedPresetView } from "./features/presets/scoped-dialog.ts";
import { describePresetLocation, isInternalJobPath, mapPreparedPreset, sanitizeDiagnosticMessage, type PresetLineMapping } from "./features/presets/diagnostic-hint.ts";
import { migratePresetPayload, readPresetLayers, serializePresetState, type PresetState } from "./features/presets/storage.ts";
import { applyGlobalLayer, parseMacroLines } from "./features/presets/editor-form.ts";
import { buildFontStack, describeFontBudget, type FontFace } from "./features/fonts/stack.ts";
import { installLocalPackage, installPackage } from "./features/packages/install.ts";
import { findPackageDependencies, planPackageLockChange, verifyInstallDependencies, type LockedDependencyRecord } from "./features/packages/dependencies.ts";
import { packageKey } from "./features/packages/manager.ts";
import { createPackageSnapshot, type VerifiedPackageInput } from "./features/packages/snapshot.ts";
import { createDocumentWorkerPool, type DocumentPackageSnapshot } from "./typst/document-worker-pool.ts";
import { validate_installed_package, validatePackageSpec } from "./features/packages/validate.ts";
import { computeBoundPackageDigest, isPackageDocumentId, verifyStoredPackageIntegrity } from "./features/packages/integrity.ts";
import { describeVisiblePackages, selectPackagesForDocument } from "./features/packages/scope.ts";
import { detectTypstBlock } from "./features/typst-block/detect.ts";
import { typstBlockExportFileName, isTypstBlockRenderKey } from "./features/typst-block/isolation.ts";
import {
  buildTypstBlockPreviewRequest,
  normalizeTypstBlockView,
  toggleTypstBlockView,
  typstBlockViewAttribute,
} from "./features/typst-block/preview.ts";
import { describeMissingGlyphs, missingGlyphsWithImported, parseCoverageIndex } from "./features/fonts/coverage-index.ts";
import { readFontCoverage, readFontFamilyName } from "./features/fonts/ttf.ts";
import { defaultCustomFontLimits } from "./features/fonts/custom.ts";
import { formatFontBudgetSummary, parseFontManifest } from "./features/fonts/manifest.ts";
import {
  addImportedFont,
  checkImportedFontSize,
  decodeBase64Length,
  emptyImportedFonts,
  parseImportedFonts,
  removeImportedFont,
  serializeImportedFonts,
  type ImportedFontState,
} from "./features/fonts/imported-store.ts";
import { collectResourceLiterals, resolveResourcePath, workerMainSourceFilename, type ResourceLiteral } from "./features/resources/paths.ts";
import { classifyKernelFile, toWorkspacePath } from "./features/resources/kernel-file.ts";
import { decideResourceAccess } from "./features/resources/policy.ts";
import { resourceCandidates, storageDirOf } from "./features/resources/doc-dir.ts";
import { formatPresetMacroDefinitions, preparePresetMacros, type PreparedPresetMacro } from "./features/presets/invalidation.ts";
import { buildExportSvg, exportFileName, readThemeColors } from "./features/formula-export/svg-export.ts";
import { installKeywordTracker } from "./editor/keyword-tracker.ts";
import { openFormulaIndexDialog } from "./features/formula-index/dialog.ts";
import { summarizeFormulaCompileError, type ObservedFormulaDiagnostic } from "./features/agent-api/diagnostics.ts";
import { showTypstDocumentDialog } from "./features/typst-document/dialog.ts";
import { copyToClipboard, rasterizePng, savePngToAssets, triggerDownload } from "./features/formula-export/export-actions.ts";
import { copyFormulaPng, readFormulaPngOptions, uploadedFormulaPngPath } from "./features/formula-export/single-formula-options.ts";
import { installFormulaPanelExport } from "./features/formula-export/export-menu.ts";
import { numberedDisplayWidth, withEquationNumber } from "./features/formula-export/numbered-svg.ts";
import { resolveEquationNumber } from "./features/equation-reference/caption.ts";
import { visitBacklink } from "./features/equation-reference/links.ts";
import { createEquationPicker, pickerText, equationShortcut, pasteEquationReference } from "./features/equation-reference/picker.ts";
import {keyOf} from "./features/equation-reference/interdoc.ts";
import { defaultReferenceTemplates, referenceTemplateFor, isReferenceTemplate, referenceTemplateAttribute } from "./features/equation-reference/template.ts";
import { createReferenceSettings, templateEditorCss } from "./features/equation-reference/template-editor.ts";
import { openReferenceEditor } from "./features/equation-reference/template-dialog.ts";
import { inlineTemplateTarget } from "./features/equation-reference/inline-template.ts";
import { saveReferenceFormat } from "./features/equation-reference/attributes.ts";
import { installEquationPreview } from "./features/equation-reference/preview.ts";
import { createEquationSession } from "./features/equation-reference/session.ts";
import { equationLinksCss, affectsEquationDisplay, clearEquationDisplay } from "./features/equation-reference/display.ts";
import { parseEquationRows } from "./features/equation-reference/row-labels.ts";
import { backlinkCss, installBacklinkCounter, openLabelDialog, saveEquationLabel, saveEquationReference } from "./features/equation-reference/label.ts";
import { equationSource, parseEquationReference, parseInlineEquationAnchor, defaultEquationStyle, formatEquationNumber, equationStyle, equationStyleAttribute, equationLabelAttribute, equationRefAttribute } from "./features/equation-reference/outline.ts";
import { buildPresetBackup, readPresetBackup } from "./features/presets/backup.ts";
import { installCopilotChat, listenForGlobalMode } from "./features/copilot/chat.ts";
import { installFormulaDebugClient, katexDebug, typstDebug } from "./features/copilot/debug-client.ts";
import type { DebugResult } from "./features/copilot/debug-bridge.ts";
import { installFormulaExportClient } from "./features/copilot/export-client.ts";
import { createPortableDocumentExporter, type ExportPipelineOptions } from "./features/formula-export/document-export-pipeline.ts";
import { installNativeExportTakeoverOn } from "./features/native-export/native-export-hooks.ts";
import { hasNativeMobilePrint, isMobileFrontend, readHostFrontend } from "./features/host-platform.ts";
import { createAbortScope, throwIfAborted, withAbortScope } from "./libs/abort-compat.ts";
import type { NativeExportDocument } from "./features/native-export/export-math-transform.ts";
import { FormulaExportFailure, type ExportPlan, type ExportFormula } from "./features/formula-export/document-export-job.ts";
import { nativeDocumentExportInput, readBoundedExportResponse } from "./features/formula-export/document-export-input.ts";
import { prepareNativeKatexExport, readExportKatexSettings } from "./features/formula-export/native-katex-export.ts";
import { openDocumentExportDialog } from "./features/formula-export/document-export-dialog.ts";
import { compileExportedNotePdf } from "./features/formula-export/note-pdf-export.ts";
import { createDocumentExportMenuInstaller } from "./features/formula-export/document-export-menu.ts";
import type { ExportFormat } from "./features/settings/export-settings.ts";
import { sanitizeSvg } from "./renderer/svg-sanitizer.ts";
import { layoutBlockMathSvg } from "./renderer/svg-layout.ts";
import { createDocumentModeHost } from "./features/document-mode/host.ts";
import {
  documentModeSignalKey,
  parseDocumentModeSignal,
  publishDocumentModeSignal,
} from "./features/document-mode/sync.ts";
import {
  blockOverrideMenuItems,
  documentModeAttributes,
  documentModeMenuItems,
  isAttributeEnabled,
  readBlockOverride,
} from "./features/document-mode/mode.ts";
import type { DocumentMode, DocumentModeState } from "./features/document-mode/mode.ts";
import { createKernelPost } from "./features/conversion/kernel-post.ts";
import { createCompileContextKey, StringLruCache } from "./renderer/cache.ts";
import { createCompileSchedulerAdapter } from "./renderer/compile-scheduler-adapter.ts";
import { classifyMathSource, createLightMathBackend } from "./renderer/fastpath/index.ts";
import {
  clearLightMathMarkers,
  lightMathRenderKey,
  markLightMathEngine,
  mountLightMathMl,
  presentLightBlockMath,
  shouldSkipLightMath,
} from "./renderer/light-math-presentation.ts";
import { ScanAdmission } from "./renderer/scan-admission.ts";
import type { JobPriority } from "./renderer/scheduler.ts";
import {
  applyBlockPresentationTheme,
  beginBlockPresentation,
  blockPresentationStateAttribute,
  blockPresentationRenderingAttribute,
  clearBlockPresentation,
  blockPresentationThemeAttribute,
  blockPresentationUnitsPerEm,
  guardBlockPresentationPreview,
  presentBlockMath,
  shouldSkipBlockPresentation,
} from "./renderer/block-presentation.ts";
import type { CompileOutcome } from "./renderer/compile-outcome.ts";
import { locateCompileDiagnostic, locateCompileOutcome, type UserSourceContext } from "./renderer/diagnostic-source-map.ts";
import type { CompileDiagnostic } from "./renderer/compile-outcome.ts";
import { presentCompileDiagnostic, presentCompileWarnings } from "./renderer/diagnostic-view.ts";
import { hasRenderPreviewOutput, isEmptyFormulaView, presentEmptyFormula } from "./renderer/empty-formula-view.ts";
import { isEmptyRenderFailure, isEditingFormula } from "./renderer/render-failure.ts";
import { clearGhost, decideCompileFailure, ghostAttribute, markGhost } from "./renderer/failure-policy.ts";
import { typstMathBlockLayoutStyles } from "./renderer/math-block-style.ts";
import {
  cjkTextRule,
  defaultFontFamilies,
  prepareMathSource,
  isFormulaProcessorName,
} from "./renderer/math-source-template.ts";
// 用户内容起始下标只取决于模板变体（前缀长度），与内容无关；
// 与 prepareMathSource 返回的 source 共用同一套前缀/后缀常量。
import {
  RenderRequestGate,
  type RenderRequest,
} from "./renderer/render-requests.ts";
import {
  clearRenderPreview,
  ensureEditingPreview as mountEditingPreview,
  ensureRenderPreview as mountRenderPreview,
  isOwnedPreviewMutation,
  observePreviewSelection,
  renderPreviewOutputOf,
  renderPreviewRootOf,
} from "./renderer/render-preview.ts";
import {
  docEngineFromAttributes,
  hasAssistantTypographyAncestor,
  nativePreviewContentOf,
  queryEmbedResultOf,
  queryEmbedSourceRoot,
  isEditableRenderSurface,
  normalizeRenderSurface,
  resolveRenderDocMode,
  resolveRenderSurface,
  type RenderDocMode,
} from "./renderer/render-surface.ts";
import {
  createTypstCompileService,
  createTypstDocumentCompileService,
  createTypstNotePdfCompileService,
  measureTypstCompileOutput,
  TypstCompileServiceError,
  type TypstCompileRequest,
  type TypstCompileResult,
  type TypstCompileSessionEvent,
} from "./typst/worker-service.ts";
import {
  getRuntimeEngineIdentity,
  runtimeAssets,
  runtimePluginVersion,
  runtimeSdkVersion,
} from "./typst/runtime-assets.ts";
import { getTypstWorkerUrl } from "./typst/worker-url.ts";
import { resolveTypstPluginAssetBase, typstAssetPrefixMetaName } from "./typst/plugin-asset-base.ts";
import type { ResourceManifestEntry } from "./typst/worker-protocol.ts";
import {
  mountSanitizedSvg,
  secureExistingSvg,
  serializePresentedSvg,
  SvgPresentationError,
  svgPresentationPolicyVersion,
} from "./renderer/svg-presentation.ts";

type RenderMode = "katex-first" | "typst-first";
type RenderModeApi = {
  get: () => RenderMode;
  set: (mode: RenderMode) => Promise<void>;
};

/** 引擎判定来源；进入渲染键，避免同一源在刷新间反复切换引擎。 */
type TypstEngineDecision =
  | "raw-prefix"
  | "t-prefix"
  | "doc-attribute"
  | "block-attribute"
  | "doc-marker"
  | "global-default";

type ResolvedTypstSource = {
  readonly raw: boolean;
  readonly content: string;
  readonly decision: TypstEngineDecision;
  /** true 表示用户/文档显式要求 Typst；false 表示仅全局默认档。 */
  readonly explicit: boolean;
};

/** patched 宿主可能传入的 registry context；旧补丁只有 element 等少量字段。 */
type MathRenderContext = {
  element: HTMLElement;
  mathContent?: string;
  source?: string;
  isBlock?: boolean;
  maxWidth?: boolean;
  applyInlineMathBoundaries?: () => void;
  signal?: AbortSignal;
  surface?: string;
  rootID?: string | null;
  docMode?: string;
  docAttributes?: Readonly<Record<string, string>>;
};

type RenderAttemptStatus = "committed" | "diagnostic" | "abandoned";

type RenderAttempt = {
  readonly status: RenderAttemptStatus;
  readonly reason: string;
};

type RenderOnceOptions = {
  readonly context?: MathRenderContext | null;
  readonly resolved?: ResolvedTypstSource | null;
  readonly allowDetached?: boolean;
  readonly isProjectionCurrent?: () => boolean;
  readonly scan?: { readonly signal: AbortSignal; readonly isCurrent: () => boolean };
};

type ClaimReleaseOptions = {
  /** 旧宿主没有 releaseClaim；档位切换/卸载时由插件连宿主标记一起清掉。 */
  readonly removeHostClaim?: boolean;
  readonly rerender?: boolean;
  /**
   * 插件主动释放（档位切换/卸载）时清掉 KaTeX 回退豁免；宿主在 render=false
   * 后调用的 release 要保留豁免，否则同一次 KaTeX 回退会被 CSS 再次隐藏。
   */
  readonly clearFallbackExemption?: boolean;
  /** 宿主对已返回 false 的旧调用做 release 时，若新 run 已接管则让位。 */
  readonly deferToActiveRender?: boolean;
};

const showMessage: typeof showHostMessage = (message, ...options) =>
  showHostMessage(formatNotification(message), ...options);

const committedAttempt: RenderAttempt = { status: "committed", reason: "committed" };

const abandonedAttempt = (reason: string): RenderAttempt => ({
  status: "abandoned",
  reason,
});

/**
 * 行内公式判定：`data-type` 是**空格分隔的 token 列表**，加粗里的行内公式是
 * `"strong inline-math"`。用精确相等会漏掉这一类（真机已证实），因此统一按 token 判定。
 */
const is_inline_math_element = (element: Element | null | undefined): element is HTMLElement => {
  const type = element?.getAttribute?.("data-type");
  // data-type 可能是 "strong inline-math" 这类多 token；按空白正则拆分，不能用字面量 "\s+"。
  return typeof type === "string" && type.split(/\s+/).includes("inline-math");
};

const is_block_math_element = (element: Element | null | undefined): element is HTMLElement =>
  element?.getAttribute?.("data-type") === "NodeMathBlock";

/**
 * 行内/块级不能只看标签名：patched 宿主/DOM 重建可能把行内公式放进 div。
 * registry 的 MathRenderContext.isBlock 是权威来源；没有它时再看插件已挂的预览容器。
 */
const math_display_of = (
  element: HTMLElement,
  context?: { isBlock?: boolean } | null,
): "block" | "inline" => {
  if (typeof context?.isBlock === "boolean") return context.isBlock ? "block" : "inline";
  const owner = element.querySelector?.("[data-typst-preview]")?.getAttribute?.("data-typst-preview");
  if (owner === "block" || owner === "inline") return owner;
  const tagName = element.tagName;
  if (is_inline_math_element(element)) return "inline";
  if (is_block_math_element(element)) return "block";
  return tagName === "DIV" ? "block" : "inline";
};

const explicitDecisions: ReadonlySet<TypstEngineDecision> = new Set<TypstEngineDecision>([
  "raw-prefix",
  "t-prefix",
  "doc-attribute",
  "block-attribute",
  "doc-marker",
]);

export default class TypstPlugin extends Plugin {
  private runtimeStop: (() => void) | null = null;
  private nativeExportStop: (() => void) | null = null;
  private disposed = false;
  private loadEpoch = 0;

  async onload() {
    const previous_stop = this.runtimeStop;
    this.runtimeStop = null;
    const previous_native_export_stop = this.nativeExportStop;
    this.nativeExportStop = null;
    try { previous_native_export_stop?.(); } catch (error) { console.warn("[typst] 清理上次原生导出接管失败:", error); }
    if (previous_stop !== null) {
      try {
        previous_stop();
      } catch (error) {
        console.warn("[typst] 停止旧运行时失败:", error);
      }
    }
    this.disposed = false;
    const epoch = ++this.loadEpoch;
    const loadCurrent = () => !this.disposed && this.loadEpoch === epoch;
    const host_frontend = () => readHostFrontend(document.documentElement, siyuanApi.getFrontend);
    const mobile_frontend = isMobileFrontend(host_frontend()) || hasNativeMobilePrint(window);
    const ensureRenderPreview: typeof mountRenderPreview = (element, display, request, options) =>
      mountRenderPreview(element, display, request, mobile_frontend ? { ...options, nativeCaret: true } : options);
    const ensureEditingPreview: typeof mountEditingPreview = (element, display) =>
      mountEditingPreview(element, display, mobile_frontend);
    const decode = (encodedString: string) => {
      return encodedString
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
    };

    const lru_cache = new StringLruCache({
      maxEntries: 1024,
      maxBytes: 16 * 1024 * 1024,
    });
    /** 缓存 SVG 时同步记住警告；命中缓存时重新挂警告面板，避免警告随缓存丢失。 */
    const warning_cache = new Map<string, readonly CompileDiagnostic[]>();
    const cache_warnings = (key: string, warnings: readonly CompileDiagnostic[]): void => {
      if (warnings.length === 0) warning_cache.delete(key);
      else {
        warning_cache.delete(key);
        warning_cache.set(key, warnings.slice(0, 32));
        while (warning_cache.size > 1024) {
          const oldest = warning_cache.keys().next().value;
          if (oldest === undefined) break;
          warning_cache.delete(oldest);
        }
      }
    };

    // E1-02：缓存键还要绑定实际 runtime 资产身份。compiler/renderer 取锁定清单里的
    // SHA-256；字体/资源清单摘要由 shared runtime-assets 的 WebCrypto 摘要提供。
    // 摘要解析失败时退回明确的锁清单稳定版本和计数，不猜测动态文件哈希。
    const locked_compiler_asset = runtimeAssets.find(
      (asset) => asset.path === "wasm/typst_ts_web_compiler_bg.wasm",
    );
    const locked_renderer_asset = runtimeAssets.find(
      (asset) => asset.path === "wasm/typst_ts_renderer_bg.wasm",
    );
    const locked_font_assets = runtimeAssets.filter((asset) =>
      asset.path.startsWith("fonts/"),
    );
    let render_asset_identity: Readonly<Record<string, string | number>> =
      Object.freeze({
        sdkVersion: runtimeSdkVersion,
        compilerSha256: locked_compiler_asset?.sha256 ?? "missing-compiler-asset",
        rendererSha256: locked_renderer_asset?.sha256 ?? "missing-renderer-asset",
        fontAssetCount: locked_font_assets.length,
        fontAssetBytes: locked_font_assets.reduce(
          (total, asset) => total + asset.size,
          0,
        ),
        lockedAssetCount: runtimeAssets.length,
        fontDigest: "font-digest-unavailable",
        resourceLockDigest: "resource-lock-digest-unavailable",
      });
    try {
      const engine_identity = await getRuntimeEngineIdentity();
      render_asset_identity = Object.freeze({
        ...render_asset_identity,
        fontDigest: engine_identity.fontDigest,
        resourceLockDigest: engine_identity.resourceLockDigest,
      });
    } catch (error) {
      console.warn(
        "[typst] 运行时资产摘要不可用，缓存键使用锁清单稳定版本:",
        error,
      );
    }
    if (!loadCurrent()) return;

    const RENDER_TEMPLATE_VERSION = "template-v1";
    const RENDER_POSTPROCESS_VERSION = "svg-ink-v1-static-safe";
    const RENDER_FONT_ASSETS_VERSION = "fonts-v0.13.1";
    const RENDER_ENGINE_VERSION = runtimeSdkVersion;
    const RENDER_OUTPUT_FORMAT = "svg";
    const RENDER_PRESET_VERSION = "preset-v1";
    const RENDER_THEME_VERSION = "typst-color-v2";
    // 预设是编译/呈现的稳定假设，不是运行时动态值；改这里必须同时改版本号。
    const RENDER_PRESET = Object.freeze({
      version: RENDER_PRESET_VERSION,
      textSizePt: 13,
      unitsPerEm: 11,
      displayScale: 1,
      colorMode: "theme",
    });
    // 主题替换发生在呈现完成、序列化进入缓存之前：applyBlockPresentationTheme 把
    // --glyph_fill/--glyph_stroke 映射为宿主 CSS 变量。缓存里保存的 SVG 仍引用
    // 宿主动态变量，因此浅色/深色切换不需要逐条失效；只有映射策略本身变化
    // （版本或目标变量）才需要新缓存键。
    const RENDER_THEME = Object.freeze({
      version: RENDER_THEME_VERSION,
      attribute: blockPresentationThemeAttribute,
      glyphFillVariable: "--typst-math-fill",
      glyphStrokeVariable: "--typst-math-stroke",
      application: "before-cache-serialization",
    });
    const RENDER_STYLE = {
      textSizePt: 13,
      unitsPerEm: 11,
      postprocessVersion: RENDER_POSTPROCESS_VERSION,
      presentationPolicyVersion: svgPresentationPolicyVersion,
      presetVersion: RENDER_PRESET_VERSION,
    };
    const RENDER_DEPENDENCIES = {
      "font-assets": RENDER_FONT_ASSETS_VERSION,
      "web-compiler": `typst-ts-web-compiler@${RENDER_ENGINE_VERSION}`,
      renderer: `typst-ts-renderer@${RENDER_ENGINE_VERSION}`,
    };
    type RenderKeyPresentation = {
      readonly surface: string;
      readonly maxWidth: boolean;
    };
    const render_key_presentation = (
      element: HTMLElement,
      context?: MathRenderContext | null,
    ): RenderKeyPresentation => ({
      // 旧调用点没有 surface 字段时由 DOM 推断；推断不出时写稳定的 "unknown"，
      // 不省略字段，避免“缺字段”和“显式空值”共用缓存。
      surface: resolveRenderSurface(context ?? null, element),
      maxWidth: context?.maxWidth === true,
    });
    const createRenderKey = (
      display: "inline" | "block",
      raw: boolean,
      source: string,
      decision: TypstEngineDecision,
      presentation: RenderKeyPresentation,
      preset?: { readonly preamble: string; readonly macros: readonly PreparedPresetMacro[]; readonly processor?: string },
    ) => {
      const processor = preset === undefined ? preset_resolved_state?.processor : preset.processor;
      return createCompileContextKey({
        keyKind: "math-render",
        source,
        display,
        mode: raw ? "raw" : "math",
        engine: "typst",
        engineDecision: decision,
        surface: presentation.surface,
        maxWidth: presentation.maxWidth,
        templateVersion: RENDER_TEMPLATE_VERSION,
        engineVersion: RENDER_ENGINE_VERSION,
        fontVersion: RENDER_FONT_ASSETS_VERSION,
        fontStack: font_families.join("\u0000"),
        // 同一家族可以有多个字面；按 Worker 加载顺序绑定全部摘要，不能只取最后一个。
        fontStackFingerprint: JSON.stringify(["math", font_families, imported_fonts.contentDigests]),
        preambleVersion: cjkTextRule,
        // 只把**该公式引用到的宏**放进键：改别的宏不会影响它的缓存命中（E3-01「只失效相关结果」）。
        // 但"引用"必须与注入侧**同口径**（正文 ∪ preamble）：只按正文取会让"仅 preamble 引用的宏"
        // 不进键 → 改宏值不重编译，屏幕停在旧效果（独立复核实测）。
        // 必须用**该元素**解析出的预设（全局 + 命中的作用域层）：用全局合并态会让不同文档
        // 得到同一个键（跨文档串味），也会让"改某个文档层 → 全部公式失效"（复核实测）。
        presetPreamble: preset?.preamble ?? preset_preamble,
        presetMacros: (preset?.macros ?? preparePresetMacros(`${preset_preamble}\n${source}\n${processor ?? ""}`,preset_macro_values))
          .map(({name,value})=>`${name}=${value}`),
        presetVersion: processor === undefined ? RENDER_PRESET_VERSION : `${RENDER_PRESET_VERSION}:processor=${processor}`,
        preset: RENDER_PRESET,
        themeVersion: RENDER_THEME_VERSION,
        theme: RENDER_THEME,
        style: RENDER_STYLE,
        output: RENDER_OUTPUT_FORMAT,
        postprocessVersion: RENDER_POSTPROCESS_VERSION,
        assets: render_asset_identity,
        dependencies: RENDER_DEPENDENCIES,
      });
    };

    const previous_resource_keys = new WeakMap<HTMLElement, string>();
    /** 最近一次仍有效的资源快照检查，仅用于调试。 */
    let last_resource_check = { digestChanged: false, calls: 0, cacheHit: false };
    type FormulaResources = NonNullable<TypstCompileRequest["resources"]>;
    const resource_render_key = (baseKey: string, resources: FormulaResources): string =>
      `math-resources/v1:${JSON.stringify([baseKey, resources.map(({ path, bytes, sha256, role }) =>
        [path, bytes.byteLength, sha256, role ?? "asset"])])}`;
    const apply_resource_render_key = (element: HTMLElement, baseKey: string, resources: FormulaResources): string => {
      const key = resource_render_key(baseKey, resources);
      const previous = previous_resource_keys.get(element);
      last_resource_check = { digestChanged: previous !== undefined && previous !== key, calls: last_resource_check.calls + 1, cacheHit: lru_cache.has(key) };
      previous_resource_keys.set(element, key);
      return key;
    };

    // Worker 承载 SDK/WASM/字体：主线程只合成源模板、门控请求、呈现诊断与 SVG。
    // 客户端按需创建 Worker（首个公式才拉取并校验锁资产），这里不预热任何 wasm。
    // 同一个绝对同源 base 用于 Worker、清单和字体元数据；不允许 HTML <base>
    // 改写浏览器 Worker/fetch 的 URL 解析结果。协议仍独立校验 trustedOrigin。
    let asset_base_url: string;
    try {
      const metadata = Array.from(document.head.querySelectorAll(`meta[name="${typstAssetPrefixMetaName}"]`));
      const assetPath = resolveTypstPluginAssetBase(this.name, metadata.map((item) => item.getAttribute("content")));
      asset_base_url = new URL(assetPath, location.origin).href;
    } catch (error) {
      // Invalid deployment metadata is an operator error, not permission to fall back to root.
      const detail = error instanceof Error ? error.message : "invalid asset prefix";
      console.error("[typst] 无效的资源部署配置:", detail);
      showMessage(t("notice.assetConfig", { detail }), 8000);
      return;
    }
    /** 插件版本查询串：静态文件 URL 必须随插件包版本变化，避免浏览器复用旧文件。 */
    const asset_version_query = `?v=${encodeURIComponent(runtimePluginVersion)}`;
    const versioned_asset_url = (path: string): string => `${asset_base_url}${path}${asset_version_query}`;
    /**
     * E3-05：导入字体的状态与下发。持久化格式由 imported-store 统一解析，
     * 下发时把每条 base64 解成字节并算 SHA-256（worker 会校验摘要）。
     */
    let imported_font_state: ImportedFontState = emptyImportedFonts();
    const read_font_store = () => readPluginPrivateJson(fetch, this.name, "fonts.json");
    // Absence is equivalent to an empty registry only for startup and preflight.
    const read_font_store_for_baseline = async (): Promise<unknown> => {
      const read = await read_font_store();
      return read.missing === true ? emptyImportedFonts() : read.data;
    };
    let font_storage_baseline: string | undefined;
    let font_save_pending = false;
    const save_imported_font_state = async (state: ImportedFontState, base: ImportedFontState): Promise<void> => {
      if (font_save_pending || base !== imported_font_state) throw Error(t("index.fontListChanged"));
      if (font_storage_baseline === undefined) throw Error(t("index.fontRegistryUnconfirmed"));
      font_save_pending = true;
      let wrote = false;
      try {
        const text = serializeImportedFonts(state);
        if (new Blob([text]).size > privateFontRegistryMaxBytes) throw Error(t("index.fontRegistryTooLarge"));
        if (JSON.stringify(await read_font_store_for_baseline()) !== font_storage_baseline) {
          font_storage_baseline = undefined;
          throw Error(t("index.fontRegistryChanged"));
        }
        if (stopped) throw Error(t("index.pluginStoppedFonts"));
        wrote = true;
        const receipt: unknown = await this.saveData("fonts.json", JSON.parse(text));
        if (typeof receipt !== "object" || receipt === null || (receipt as {code?: unknown}).code !== 0) {
          throw Error(t("index.fontRegistryWriteUnconfirmed"));
        }
        const readback = await read_font_store();
        if (readback.missing === true || JSON.stringify(readback.data) !== text) throw Error(t("index.fontRegistryReadback"));
        if (!stopped) {
          font_storage_baseline = text;
          imported_font_state = state;
        }
      } catch (error) {
        if (wrote) font_storage_baseline = undefined;
        throw error;
      } finally { font_save_pending = false; }
    };
    const load_imported_fonts = async () => {
      // 家族名用于宿主缓存；严格的 Worker 资源清单不允许携带该字段。
      const entries: { family: string | null; manifest: ResourceManifestEntry }[] = [];
      const active: FontFace[] = [];
      const failed: string[] = [];
      try {
        const saved = await read_font_store_for_baseline();
        const raw = JSON.stringify(saved);
        imported_font_state = parseImportedFonts(raw);
        // `parseImportedFonts` is deliberately forgiving: garbage and "no fonts"
        // both collapse to an empty list, which looks like the user's fonts vanished.
        // Only the canonical empty shape is an acceptable "nothing saved"; anything
        // else that yields no fonts is reported.
        const isCanonicalEmpty = typeof saved === "object" && saved !== null && !Array.isArray(saved)
          && Object.keys(saved).length === 1 && Array.isArray((saved as ImportedFontState).fonts)
          && (saved as ImportedFontState).fonts.length === 0;
        if (imported_font_state.fonts.length === 0 && !isCanonicalEmpty) {
          console.warn("[typst] 字体注册表内容无法识别；未载入导入字体，且不会覆盖原文件");
          try {
            showMessage(t("index.font-registry-unreadable-imported-fonts-were-skipped-and"), 12000);
          } catch { /* a failed notice must not break startup */ }
        }
        if (typeof saved === "object" && saved !== null && !Array.isArray(saved) &&
          Object.keys(saved).length === 1 && Array.isArray((saved as ImportedFontState).fonts) &&
          (saved as ImportedFontState).fonts.length === imported_font_state.fonts.length &&
          (saved as ImportedFontState).fonts.every(record => Object.keys(record).every(key => ["fileName","family","ranges","base64"].includes(key)))) {
          font_storage_baseline = raw;
        }
      } catch {
        // Same rule as presets and packages: an unreadable store must be visible, not
        // silently empty, otherwise imported fonts look like they vanished.
        console.warn("[typst] 无法确认字体注册表；不加载或覆盖缓存");
        // `notify_user` is declared later in onload than this call site, so use the
        // host hook directly (same guard) instead of hitting a temporal-dead-zone error.
        try {
          showMessage(t("index.font-registry-unreadable-imported-fonts-were-skipped-and"), 12000);
        } catch { /* a failed notice must not break startup */ }
      }
      let total = 0;
      for (const record of imported_font_state.fonts) {
        try {
          const size = decodeBase64Length(record.base64);
          if (size <= 0 || size > defaultCustomFontLimits.maxSingleBytes || total + size > defaultCustomFontLimits.maxTotalBytes) {
            throw Error(t("index.fontBudgetInvalid"));
          }
          const binary = atob(record.base64);
          const bytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
          // A legacy record can contain filename-derived aliases, stale ranges
          // or invalid bytes. Verify the actual font before constructing a Worker asset.
          const coverage = readFontCoverage(bytes);
          if (coverage === null) throw Error(t("index.fontCmapUnreadable"));
          const family = readFontFamilyName(bytes);
          const digest = await crypto.subtle.digest("SHA-256", bytes);
          const sha256 = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
          entries.push({
            family,
            manifest: {
              // The SDK only needs the bytes. Use an opaque, protocol-safe path even
              // for legacy filenames containing reserved characters or duplicate bytes.
              virtualPath: `/project/custom-fonts/${entries.length}-${sha256}`,
              role: "font",
              sizeBytes: bytes.byteLength,
              sha256,
              payload: { type: "bytes", bytes: bytes.buffer },
            },
          });
          total += size;
          active.push({family:family??"",digest:sha256,sizeBytes:bytes.byteLength,codepoints:coverage.codepoints});
        } catch {
          failed.push(record.fileName);
        }
      }
      return { entries, failed, active, contentDigests: entries.map(({manifest})=>manifest.sha256) };
    };
    const imported_fonts = await load_imported_fonts();
    if (!loadCurrent()) return;
    if (imported_fonts.failed.length > 0) {
      console.warn("[typst] 以下导入字体无法读取，已跳过:", imported_fonts.failed.join("、"));
    }

    // settings.json 里同时有渲染档位、字体栈等字段。宿主缓存读取失败会回退到
    // 空串/旧值，拿它做合并写会静默丢掉其它字段，所以只信权威文件读取。
    // Startup diagnostics must not depend on a host notification API: a missing
    // showMessage must degrade to a console warning, never abort plugin load.
    const notify_user = (message: string, timeout: number): void => {
      // Use the `showMessage` that the plugin already imports from "siyuan". Looking
      // it up on globalThis silently degraded every startup notice to a console
      // warning, because the host exposes it through the module, not the global.
      try {
        showMessage(message, timeout);
      } catch (error) {
        console.warn("[typst] 提示显示失败:", error);
        console.warn(message);
      }
    };
    let settings_writable = true;
    let settings_save_pending = false;
    const write_settings_patch = async (patch: Record<string, unknown>): Promise<void> => {
      if (!settings_writable) throw Error(t("index.settingsUnconfirmed"));
      if (settings_save_pending) throw Error(t("index.anotherSavePending"));
      settings_save_pending = true;
      let wrote = false;
      try {
        const read = () => readPluginPrivateJson(fetch, this.name, "settings.json");
        const before = await read();
        if (before.missing !== true &&
          (typeof before.data !== "object" || before.data === null || Array.isArray(before.data))) {
          settings_writable = false;
          throw Error(t("index.settingsInvalid"));
        }
        const next = { ...(before.missing === true ? {} : before.data as Record<string, unknown>), ...patch };
        const text = JSON.stringify(next);
        if (new Blob([text]).size > privateSettingsMaxBytes) throw Error(t("index.settingsTooLarge"));
        if (stopped) throw Error(t("index.pluginStoppedSettings"));
        wrote = true;
        const receipt: unknown = await this.saveData("settings.json", next);
        if (typeof receipt !== "object" || receipt === null || (receipt as { code?: unknown }).code !== 0) {
          throw Error(t("index.settingsWriteUnconfirmed"));
        }
        const after = await read();
        if (after.missing === true || JSON.stringify(after.data) !== text) {
          settings_writable = false;
          throw Error(t("index.settingsReadback"));
        }
      } catch (error) {
        if (wrote) settings_writable = false;
        throw error;
      } finally { settings_save_pending = false; }
    };

    /**
     * E3-04：读取预置包（packages.json：spec + 文件 base64），交给 worker 装进内存 access model。
     * 解包与校验在离线工具里完成，这里只负责"把它们送进去"；任何一项读取失败都跳过并记录。
     */
    const digestPackageBytes=async (bytes:Uint8Array)=>{
      const copy=new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest=await crypto.subtle.digest("SHA-256",copy.buffer);
      return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
    };
    const lockedGlobalPackages=new Map<string,LockedDependencyRecord>();
    const mutationLocks=new Map<string|null,ReadonlyMap<string,LockedDependencyRecord>>([[null,lockedGlobalPackages]]);
    type StartupPackage = VerifiedPackageInput & {readonly lock?:LockedDependencyRecord};
    const globalStartupPackages:StartupPackage[]=[];
    const privateStartupPackages=new Map<string,StartupPackage[]>();
    const unusablePackageDocuments=new Set<string>();
    const rejectPrivateArchive=(item:unknown)=>{
      if(typeof item!=="object"||item===null)return;
      const record=item as {documentId?:unknown};
      // Any rejected document-scoped record forbids falling back to a global
      // same-spec package for that document, including pre-v2 records.
      if(isPackageDocumentId(record.documentId))unusablePackageDocuments.add(record.documentId);
    };
    const load_preset_packages = (verified: readonly unknown[]): { packages: { namespace: string; name: string; version: string; files: { path: string; bytes: ArrayBuffer }[] }[]; failed: string[] } => {
      const packages: { namespace: string; name: string; version: string; files: { path: string; bytes: ArrayBuffer }[] }[] = [];
      const failed: string[] = [];
      const bootstrapKeys = new Set<string>();
      const duplicateKeys = new Set<string>();
      for (const item of verified) {
        if (typeof item !== "object" || item === null || Object.prototype.hasOwnProperty.call(item,"documentId")) continue;
        const candidate=item as {namespace?:string;name:string;version:string};
        const key=JSON.stringify([candidate.namespace??"preview",candidate.name,candidate.version]);
        if (bootstrapKeys.has(key)) duplicateKeys.add(key);
        bootstrapKeys.add(key);
      }
      for (const item of verified) {
        if (typeof item !== "object" || item === null) continue;
        const record = item as { namespace?: unknown; name?: unknown; version?: unknown; files?: unknown; archiveSha256?:unknown;
          documentId?:unknown;sha256:string };
        const isScoped=Object.prototype.hasOwnProperty.call(record,"documentId");
        const owner=isScoped&&isPackageDocumentId(record.documentId)?record.documentId:null;
        if(isScoped&&owner===null)continue;
        // Only newly locked private records can opt into document compilation.
        if(isScoped&&record.archiveSha256===undefined)continue;
        const namespace = typeof record.namespace === "string" ? record.namespace : "preview";
        const name = typeof record.name === "string" ? record.name : "";
        const version = typeof record.version === "string" ? record.version : "";
        if (!isScoped && duplicateKeys.has(JSON.stringify([namespace,name,version]))) { failed.push(`${namespace}/${name}@${version}：重复包键`); continue; }
        const files = Array.isArray(record.files) ? record.files : [];
        if (name.length === 0 || version.length === 0 || files.length === 0) { failed.push(`${name || "<unnamed>"}@${version || "?"}`); continue; }
        const decoded: { path: string; bytes: ArrayBuffer }[] = [];
        for (const file of files) {
          if (typeof file !== "object" || file === null) continue;
          const fileRecord = file as { path?: unknown; base64?: unknown };
          const path = typeof fileRecord.path === "string" ? fileRecord.path : "";
          const base64 = typeof fileRecord.base64 === "string" ? fileRecord.base64 : "";
          if (path.length === 0 || base64.length === 0) { failed.push(`${name}/${path || "?"}`); continue; }
          try {
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
            decoded.push({ path, bytes: bytes.buffer });
          } catch {
            failed.push(`${name}/${path}`);
          }
        }
        if (decoded.length !== files.length) { failed.push(`${name}@${version}：文件解码不完整`);if(owner!==null)unusablePackageDocuments.add(owner);continue; }
        const spec={namespace,name,version};
        let lock:LockedDependencyRecord|undefined;
        // Derive edges from validated file bytes; never trust a cached edge list.
        if (record.archiveSha256!==undefined) {
          try {
            if(typeof record.archiveSha256!=="string"||!/^[a-f0-9]{64}$/i.test(record.archiveSha256))throw Error("Invalid archive lock");
            const dependencies=findPackageDependencies(new Map(decoded.map(file=>[file.path,new Uint8Array(file.bytes)])));
            lock={spec,archiveSha256:record.archiveSha256,dependencies};
          } catch {failed.push(`${packageKey(spec)}：归档锁或依赖不可验证`);if(owner!==null)unusablePackageDocuments.add(owner);continue;}
        }
        const catalogEntry={spec,contentSha256:record.sha256,files:decoded,...(lock===undefined?{}:{lock})};
        if(owner!==null){
          const owned=privateStartupPackages.get(owner)??[];
          owned.push({...catalogEntry,documentId:owner});
          privateStartupPackages.set(owner,owned);
        }else{
          if(lock!==undefined)lockedGlobalPackages.set(packageKey(spec),lock);
          globalStartupPackages.push(catalogEntry);
          packages.push({ ...spec, files: decoded });
        }
      }
      const locks=[...lockedGlobalPackages.values()];
      const excluded = new Set<string>();
      for (const lock of locks) {
        const key=packageKey(lock.spec);
        const issue=verifyInstallDependencies(lock,locks.filter(other=>other!==lock));
        if(issue!==null){failed.push(`${key}：${issue}`);excluded.add(key);}
      }
      for(const key of excluded)lockedGlobalPackages.delete(key);
      for(let i=globalStartupPackages.length-1;i>=0;i--)if(excluded.has(packageKey(globalStartupPackages[i].spec)))globalStartupPackages.splice(i,1);
      return {packages:packages.filter(spec=>!excluded.has(packageKey(spec))),failed};
    };
    /** 已安装包的状态（与 packages.json 同形状）。 */
    let installed_packages_state: { packages: unknown[] } = { packages: [] };
    let packageRegistryWritable = true;
    const bootstrapVerifiedPackages: unknown[] = [];
    type PackageIdentity={name:string;version:string;namespace?:string;documentId?:string};
    const matchingPackage = (item:unknown,target:PackageIdentity) => {
      if (typeof item !== "object" || item===null) return false;
      const record=item as PackageIdentity;
      return record.name===target.name && record.version===target.version &&
        (record.namespace??"preview")===(target.namespace??"preview") && record.documentId===target.documentId;
    };
    let packageSavePending=false;
    const save_installed_packages = async (state: { packages: unknown[] },commitLocks:()=>void,
      assertTarget?:()=>Promise<void>): Promise<void> => {
      if (!packageRegistryWritable) throw Error(t("index.unverified-package-records-registry-preserved"));
      if (packageSavePending) throw Error("Another package save is pending");
      packageSavePending=true;
      let writeStarted=false;
      try {
        const expected=JSON.stringify(state);
        if(new Blob([expected]).size>privatePackageRegistryMaxBytes) throw Error(t("index.package-registry-exceeds-64-mib"));
        if(assertTarget)await assertTarget();
        const read = () => readPluginPrivateJson(fetch,this.name,"packages.json");
        const before=await read();
        const disk=before.missing===true ? {packages:[]} : before.data;
        if(JSON.stringify(disk)!==JSON.stringify(installed_packages_state)) {
          packageRegistryWritable=false;
          throw Error(t("index.package-registry-changed-reload-to-continue"));
        }
        if(stopped)throw Error("Plugin stopped; registry not written");
        writeStarted=true;
        const receipt: unknown = await this.saveData("packages.json", state);
        if (typeof receipt !== "object" || receipt===null || (receipt as {code?:unknown}).code!==0) throw Error("Package storage write not acknowledged");
        const after=await read();
        if(after.missing===true || JSON.stringify(after.data)!==expected) throw Error(t("index.package-registry-readback-differs"));
        if(!stopped){installed_packages_state=state;commitLocks();}
      } catch(error) {
        if(writeStarted)packageRegistryWritable=false;
        throw error;
      } finally {packageSavePending=false;}
    };
    const uninstall_package = async (name: string, version: string, namespace="preview", documentId?:string): Promise<{ ok: boolean; detail?: string; remaining?: number }> => {
      const current = installed_packages_state.packages;
      const filtered = current.filter(item => !matchingPackage(item,{name,version,namespace,documentId}));
      if (filtered.length === current.length) return { ok: false, detail: t("index.packageNotFound") };
      const key=packageKey({namespace,name,version});
      const owner=documentId??null;
      const plan=documentId===undefined||isPackageDocumentId(documentId)?planPackageLockChange(mutationLocks,owner,key,null):null;
      if(plan?.ok===false) return {ok:false,detail:t("index.packagesStillRequired", { issue: plan.issue })};
      try {
        await save_installed_packages({ packages: filtered },()=>{if(plan)mutationLocks.set(owner,plan.world);});
      } catch (error) {
        return { ok: false, detail: `写入 packages.json 失败：${error instanceof Error ? error.message : String(error)}` };
      }
      return { ok: true, remaining: filtered.length };
    };

    /**
     * E3-04 安装入口：下载 → 解包 → entrypoint 校验 → 写入 packages.json。
     * 授权边界：远程包必须 https；**同源 http** 允许（就是宿主/插件自己的资产，信任级别等同站点本身）。
     */
    const install_selected_package = async (input: {
      namespace?: string; name: string; version: string; url?: string; file?: File; sha256: string; maxBytes?: number;
      /** 可选：只对该文档可见（缺省 = 全局可见）。 */
      documentId?: string;
      verifyTarget?: (documentId:string)=>Promise<void>;
    }): Promise<{ ok: boolean; reason?: string; detail?: string; stage?: string; entrypoint?: string }> => {
      if (!packageRegistryWritable) return {ok:false,reason:"registry-unverified",detail:t("index.unverified-registry-no-download-was-started")};
      const {documentId:owner,verifyTarget,file}=input;
      if(owner!==undefined&&!isPackageDocumentId(owner))return {ok:false,reason:"invalid-document",detail:t("index.invalid-document-id")};
      const identity={namespace:input.namespace??"preview",name:input.name,version:input.version,
        expectedSha256:input.sha256,maxBytes:input.maxBytes??32*1024*1024};
      const url=input.url?.trim()??"";
      const assertTarget=owner!==undefined&&verifyTarget!==undefined?()=>verifyTarget(owner):undefined;
      if(assertTarget){
        try {await assertTarget();}
        catch(error){return {ok:false,reason:"invalid-document",detail:error instanceof Error?error.message:String(error)};}
      }
      if(stopped)return {ok:false,reason:"stopped",detail:t("index.pluginStoppedInstall")};
      let result;
      if(file!==undefined){
        result=await installLocalPackage(identity,file,digestPackageBytes);
      }else{
        if(url==="")return {ok:false,reason:"empty-url",detail:t("index.packageUrlRequired")};
        let parsed:URL;
        try{parsed=new URL(url,location.href);}
        catch{return {ok:false,reason:"bad-url",detail:t("index.packageUrlInvalid")};}
        const sameOriginHttp=parsed.protocol==="http:"&&parsed.origin===location.origin;
        result=await installPackage({...identity,url:parsed.href,...(sameOriginHttp?{allowInsecure:true}:{})},{
          fetch:(target,init)=>fetch(target,{signal:init.signal,redirect:"error",credentials:"same-origin"}),sha256:digestPackageBytes,
        });
      }
      if(result.ok===false){
        const hint=file===undefined&&["network","timeout","http-error"].includes(result.reason)
          ? t("index.packageOfflineHint") : "";
        return {ok:false,reason:result.reason,detail:`${result.stage} 阶段失败：${result.detail}${hint}`,stage:result.stage};
      }
      if (stopped) return {ok:false,reason:"stopped",detail:t("index.pluginStoppedRegistry")};
      // 落盘前先校验：协议侧对 name/semver 是硬拒绝，若把坏值写进 packages.json，
      // 之后每次 initialize 都会失败——整个插件的所有公式一起报错（复核发现的高危）。
      const invalid = validate_installed_package(result.package.spec, result.package.files);
      if (invalid !== null) {
        return { ok: false, reason: "invalid-package", detail: invalid };
      }
      // A v2 digest binds the content, its archive pin and its exact owner.
      const binding={...result.package.spec,archiveSha256:identity.expectedSha256.toLowerCase(),
        ...(owner===undefined?{}:{documentId:owner})};
      const entry={...binding,digestVersion:2 as const,files:result.package.files,
        sha256:await computeBoundPackageDigest(binding,result.package.files,digestPackageBytes)};
      const current=installed_packages_state.packages;
      const previous=current.filter(item=>matchingPackage(item,entry)) as {archiveSha256?:string;sha256?:string;digestVersion?:number}[];
      if (previous.length!==0) {
        if (previous.length===1 && previous[0].digestVersion===2 && previous[0].archiveSha256===entry.archiveSha256 && previous[0].sha256===entry.sha256) {
          return {ok:true,entrypoint:result.package.entrypoint};
        }
        return {ok:false,reason:"lock-conflict",detail:t("index.this-package-identity-already-has-a-different-archive")};
      }
      const lock={spec:result.package.spec,archiveSha256:entry.archiveSha256,dependencies:result.package.dependencies};
      const targetOwner=owner??null;
      const plan=planPackageLockChange(mutationLocks,targetOwner,packageKey(lock.spec),lock);
      if(plan.ok===false) return {ok:false,reason:"dependency-lock",detail:t("index.installLockedArchive", { issue: plan.issue })};
      try {
        await save_installed_packages({ packages: [...current, entry] },()=>mutationLocks.set(targetOwner,plan.world),assertTarget);
      } catch (error) {
        return { ok: false, reason: "persist-failed", detail: `写入 packages.json 失败：${error instanceof Error ? error.message : String(error)}` };
      }
      return { ok: true, entrypoint: result.package.entrypoint };
    };

    try {
      // Plugin.loadData can return its cached empty string or a stale record
      // on errors. Only the private file response can prove absence at startup.
      const startup=await readPluginPrivateJson(fetch,this.name,"packages.json");
      if (!loadCurrent()) return;
      const savedPackages=startup.missing===true?{packages:[]}:startup.data;
      if (savedPackages!==null&&typeof savedPackages==="object"&&!Array.isArray(savedPackages)&&Array.isArray((savedPackages as {packages?:unknown}).packages)) {
        // 加载侧也用同一套校验：手改或旧版本留下的坏条目会让**每次** initialize 失败，
        // 进而全插件公式一起报错（复核指出）。坏条目丢弃并告警，不静默放行。
        const candidates = (savedPackages as { packages: unknown[] }).packages;
        const kept: unknown[] = [];
        const dropped: string[] = [];
        for (const item of candidates) {
          const record = item as { namespace?: unknown; name?: unknown; version?: unknown; files?: unknown };
          const spec = {
            namespace: typeof record?.namespace === "string" ? record.namespace : "preview",
            name: typeof record?.name === "string" ? record.name : "",
            version: typeof record?.version === "string" ? record.version : "",
          };
          const files = Array.isArray(record?.files)
            ? (record.files as { path?: unknown; base64?: unknown }[]).map((file) => ({
              path: typeof file?.path === "string" ? file.path : "",
              base64: typeof file?.base64 === "string" ? file.base64 : "",
            }))
            : [];
          const invalid = validate_installed_package(spec, files);
          if (invalid === null) kept.push(item);
          else {rejectPrivateArchive(item);dropped.push(`${spec.name || "<unnamed>"}@${spec.version || "?"}：${invalid}`);}
        }
        // 加载复核：摘要对不上（被手改/损坏）或没有摘要（旧记录）就丢弃，并明确告警。
        const verified: unknown[] = [];
        let unlockedLegacyCount = 0;
        let unboundLockCount = 0;
        for (const item of kept) {
          const record = item as { name?: unknown; version?: unknown; files?: unknown; sha256?: unknown };
          const name = typeof record?.name === "string" ? record.name : "";
          const version = typeof record?.version === "string" ? record.version : "";
          const files = Array.isArray(record?.files)
            ? (record.files as { path?: unknown; base64?: unknown }[]).map((file) => ({
              path: typeof file?.path === "string" ? file.path : "",
              base64: typeof file?.base64 === "string" ? file.base64 : "",
            }))
            : [];
          const integrity = await verifyStoredPackageIntegrity({...record,name,version,files},digestPackageBytes);
          if (!loadCurrent()) return;
          if (integrity.ok === true) {
            verified.push(item);
            bootstrapVerifiedPackages.push(item);
            continue;
          }
          rejectPrivateArchive(item);
          if (integrity.reason === "unbound-lock") {
            // Keep the exact bytes and identity for deliberate removal/reinstall, not for compilation.
            verified.push(item);
            unboundLockCount+=1;
            continue;
          }
          if (integrity.reason === "missing-digest") {
            // Preserve the old record without turning an unpinned value into trust.
            verified.push(item);
            unlockedLegacyCount += 1;
            continue;
          }
          dropped.push(`${name}@${version}：${integrity.detail}`);
        }
        installed_packages_state = { packages: verified };
        if(unboundLockCount>0) showMessage(t("notice.packageScope", { count: unboundLockCount }),10000);
        if (unlockedLegacyCount > 0) {
          packageRegistryWritable = false;
          showMessage(t("notice.packageDigest", { count: unlockedLegacyCount }),10000);
        }
        if (dropped.length > 0) {
          packageRegistryWritable = false;
          console.warn("[typst] 以下包条目未载入，原文件保留:", dropped.join("；"));
          showMessage(t("notice.invalidPackages", { count: dropped.length, detail: dropped.slice(0, 2).join(", ") }), 10000);
        }
      } else {
        packageRegistryWritable = false;
        console.warn("[typst] 包注册表格式无效；不覆盖原文件。");
        notify_user(t("index.packageRegistryUnreadable"), 12000);
      }
    } catch {
      if (!loadCurrent()) return;
      installed_packages_state = { packages: [] };
      bootstrapVerifiedPackages.length=0;
      packageRegistryWritable=false;
      console.warn("[typst] 不能确认包注册表读取；不使用缓存，不尝试写入。");
      notify_user(t("index.packageRegistryUnconfirmed"), 12000);
    }
    const preset_packages = load_preset_packages(bootstrapVerifiedPackages);
    for(const [owner,records] of privateStartupPackages){
      const locks=new Map<string,LockedDependencyRecord>();
      for(const record of records)if(record.lock!==undefined)locks.set(packageKey(record.spec),record.lock);
      if(locks.size!==0)mutationLocks.set(owner,locks);
    }
    if (preset_packages.failed.length > 0) {
      console.warn("[typst] 以下预置包无法读取，已跳过:", preset_packages.failed.join("、"));
    }

    type PackageRoute = DocumentPackageSnapshot | {readonly key:string;readonly failure:string} | null;
    const packageRoutes=new Map<string,PackageRoute>();
    const routeForDocument=(docId:string|null):PackageRoute=>{
      if(docId===null||(!privateStartupPackages.has(docId)&&!unusablePackageDocuments.has(docId)))return null;
      if(packageRoutes.has(docId))return packageRoutes.get(docId)??null;
      const owned=privateStartupPackages.get(docId)??[];
      const fail=(reason:string)=>({key:JSON.stringify(["package-scope-rejected",docId]),failure:reason});
      const selected=createPackageSnapshot([...globalStartupPackages,...owned],docId);
      let route:PackageRoute=null;
      if(unusablePackageDocuments.has(docId))route=fail("Document has unverifiable locked packages");
      else if(selected.ok===false)route=fail(`Ambiguous document package lock: ${selected.conflict}`);
      else if(selected.scoped){
        const byKey=new Map([...globalStartupPackages,...owned].map(record=>[packageKey(record.spec),record.lock]));
        const locks=[...byKey.values()].filter((item):item is LockedDependencyRecord=>item!==undefined);
        const issue=locks.map(lock=>verifyInstallDependencies(lock,locks.filter(item=>item!==lock))).find(item=>item!==null);
        route=issue==null?selected.snapshot:fail(issue);
      }
      packageRoutes.set(docId,route);
      return route;
    };
    const scopedRenderKey=(key:string,route:PackageRoute):string=>route===null?key:JSON.stringify(["typst-scoped-render/v1",route.key,key]);
    // #10 / ADR-012：资产源要在创建编译服务前确定（切换需重载）。CDN 只影响主线程
    // fetch 前缀；Worker 脚本与协议里的 assetBaseUrl 始终是同源部署前缀。
    let startup_asset_source: AssetSource = "direct";
    try {
      const startup_settings = await this.loadData("settings.json");
      if (startup_settings !== null && startup_settings !== undefined && typeof startup_settings === "object") {
        startup_asset_source = parseAssetSettings((startup_settings as Record<string, unknown>).assets).source;
      }
    } catch (error) {
      console.warn("[typst] 读取静态资产源设置失败，本次使用服务器资产:", error);
    }
    if (!loadCurrent()) return;
    const compile_options = {
      pluginName: this.name,
      assetBaseUrl: asset_base_url,
      trustedOrigin: location.origin,
      workerUrl: `${getTypstWorkerUrl(asset_base_url)}${asset_version_query}`,
      hostPostProcessVersion: RENDER_POSTPROCESS_VERSION,
      assetSource: startup_asset_source,
      onAssetSourceFallback: ({ reason, detail }: { reason: string; detail: string }) => {
        console.warn("[typst] jsDelivr CDN 加载失败", reason, detail);
        try { showMessage(t("settings.assets.fallbackNotice", { detail: detail.slice(0, 240) }), 6000); } catch { /* 提示失败可忽略 */ }
      },
      ...(imported_fonts.entries.length === 0 ? {} : {
        extraFonts: imported_fonts.entries.map(({ manifest }) => manifest),
      }),
    };
    const compile_service=createTypstCompileService({...compile_options,
      ...(preset_packages.packages.length===0?{}:{extraPackages:preset_packages.packages})});
    const scoped_worker_pool=createDocumentWorkerPool({create:route=>createTypstCompileService({...compile_options,extraPackages:route.packages})});
    // E1-03.a：两处真实 compileSvg 调用统一经过调度适配层。适配层负责
    // element→consumerId、gate revision→调度 revision、render_key/source 共享与
    // request.signal 取消；模板、缓存键、呈现与诊断仍由本文件原有路径处理。
    // 成功输出预算显式采用 success SVG 的 UTF-8 字节，compile-error/cancelled 计 0，
    // 不把诊断文本冒充成功输出（见 measureTypstCompileOutput）。
    const compile_scheduler = createCompileSchedulerAdapter<TypstCompileResult>({
      measureOutput: measureTypstCompileOutput,
    });

    let stopped = false;
    /** 渲染异常记录（调试入口 __typstErrors 读取；用来定位"块不被认领"这类静默失败）。 */
    const typst_render_errors: { stage: string; message: string }[] = [];
    const note_typst_render_error = (stage: string, error: unknown): void => {
      typst_render_errors.push({ stage, message: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });
      if (typst_render_errors.length > 20) typst_render_errors.shift();
    };
    /** E2-01 的跨标签同步监听器；unload 时必须移除（window 级监听不看 eventBus）。 */
    let storage_listener: ((event: StorageEvent) => void) | null = null;
    /** E2-02 的双击入口监听器（document 级，unload 时必须移除）。 */
    let dblclick_listener: ((event: MouseEvent) => void) | null = null;
    /** E3-06 代码块源/预览切换的点击处理器（onunload 时移除）。 */
    let typst_block_click_handler: ((event: Event) => void) | null = null;
    let tracker: ReturnType<typeof installKeywordTracker> | undefined;
    let stopPreviewSelection: (() => void) | undefined;
    let stopSelectControls: (() => void) | undefined;
    /** 键盘入口监听器（document 级）。 */
    let keydown_listener: ((event: KeyboardEvent) => void) | null = null;
    /** 文档 id → 视图根；跨标签同步时用它定位要重扫的视图（DOM 里拿不到可靠的 doc id 选择器）。 */
    const doc_root_map = new Map<string, Set<HTMLElement>>();
    const root_doc_ids = new WeakMap<HTMLElement, string>();
    /**
     * 根元素 → 宿主 protyle。公式输入快捷建式需要调用宿主自身的 inline-mark 事务
     * （`protyle.toolbar.setInlineMark`）与撤销栈（`protyle.undo.undo`）：这是内部接口，
     * 只做能力探测，找不到就完全不改 DOM。WeakMap 只随事件积累，不阻止节点回收。
     */
    const protyle_roots = new WeakMap<Element, unknown>();
    const remember_protyle_root = (protyle: any): void => {
      const root = protyle?.wysiwyg?.element;
      // 不用 `instanceof Element`：该文件会被 Node 测试 VM 按源码执行，VM 里没有 Element 全局。
      if (root !== null && typeof root === "object" && (root as { nodeType?: unknown }).nodeType === 1) {
        protyle_roots.set(root as Element, protyle);
      }
    };
    const pending_mode_reads = new Map<string, object>();
    const pending_mode_writes = new Set<string>();
    const dirty_mode_reads = new Set<string>();

    /**
     * 显式编辑状态：宿主在关闭公式面板后可能仍留下 `data-editing="true"`（3.8.10 实测），
     * 只读 DOM 会让冻结永久生效并把公式留在 KaTeX 错误视图。native editor 回调是更权威的
     * 生命周期；未回调时仍退回 DOM 属性，保持旧宿主兼容。
     */
    const explicit_editing_state = new WeakMap<HTMLElement, boolean>();
    /** 最近一次进入呈现请求的渲染键；registry catch 用它锁住空输出负缓存。 */
    const latest_render_keys = new WeakMap<HTMLElement, string>();
    /** 最近一次真正挂上 SVG 的 key；宿主重绘后 restore 必须用它查缓存，而不是在途的新 key。 */
    const last_good_keys = new WeakMap<HTMLElement, string>();
    /** 成功 key 对应的公式源；宿主重绘后只有源未变才允许挂回，避免把旧图盖在新错误源上。 */
    const last_good_sources = new WeakMap<HTMLElement, string>();
    /** 开始新编译前节点上的旧 key；失败时保留它，避免在途新 key 把 last-good 缓存查丢。 */
    const previous_render_keys = new WeakMap<HTMLElement, string>();
    const last_good_outputs = new WeakMap<HTMLElement, Element>();
    const light_outputs = new WeakMap<HTMLElement, {
      math: Element; key: string; content: string | null; display: "block" | "inline";
      source: string; packageRoute: PackageRoute;
    }>();
    const forget_light_output = (element: HTMLElement) => {
      if (light_outputs.delete(element)) clearLightMathMarkers(element);
    };
    const forget_preview_history = (element: HTMLElement) => {
      forget_light_output(element);
      last_good_keys.delete(element);
      last_good_sources.delete(element);
      last_good_outputs.delete(element);
      previous_render_keys.delete(element);
      latest_render_keys.delete(element);
      element.removeAttribute("data-typst-empty-output");
      clearGhost(element);
    };
    const remember_last_good = (element: HTMLElement, key: string): void => {
      const output = renderPreviewOutputOf(element, math_display_of(element));
      if (output?.tagName.toLowerCase() !== "svg") return;
      last_good_outputs.set(element, output);
      element.removeAttribute("data-typst-empty-output");
      last_good_keys.set(element, key);
      last_good_sources.set(element, (element.getAttribute("data-content") ?? "").trim());
    };
    /** 编辑器面板可见时才算“真在编辑”；宿主关闭后可能残留 data-editing。 */
    const host_formula_editor_visible = (): boolean => {
      try {
        if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return true;
        const panels = Array.from(document.querySelectorAll(mobile_frontend
          ? ".protyle-util, .editor-tool-sheet" : ".protyle-util"));
        if (panels.length === 0) {
          // 真实浏览器里面板可被宿主整个移除；焦点已不在编辑器时不能永久冻结。
          // 测试夹具没有 defaultView/getComputedStyle，保守保持冻结。
          if (typeof document.defaultView?.getComputedStyle !== "function") return true;
          const active = document.activeElement as HTMLElement | null;
          return active !== null && (active.tagName === "TEXTAREA" || active.isContentEditable === true);
        }
        return panels.some((panel) => {
          const element = panel as HTMLElement;
          if (element.classList?.contains?.("fn__none") === true) return false;
          const style = element.getAttribute?.("style") ?? "";
          if (/display\s*:\s*none/i.test(style)) return false;
          const view = document.defaultView;
          if (view?.getComputedStyle) {
            try {
              if (view.getComputedStyle(element).display === "none") return false;
            } catch {
              // 面板在宿主销毁中不可测量时按可见处理，避免误解除冻结。
            }
          }
          const selector = element.classList?.contains("editor-tool-sheet")
            ? "textarea.editor-tool-sheet__source" : "textarea";
          return element.querySelector?.(selector) != null;
        });
      } catch {
        return true;
      }
    };
    const is_formula_editing = (element: HTMLElement): boolean => {
      const explicit = explicit_editing_state.get(element);
      if (explicit !== undefined) return explicit;
      if (!isEditingFormula(element)) return false;
      // 0.1.4 真机证据：关闭面板后 data-editing 可能残留；面板已不可见时不能永久冻结。
      return host_formula_editor_visible();
    };
    const on_formula_editing_change = (open: boolean, renderElement: HTMLElement): void => {
      if (stopped) return;
      explicit_editing_state.set(renderElement, open);
      if (open) {
        const root = scan_root_of(renderElement);
        queueMicrotask(() => {
          if (stopped || !renderElement.isConnected || !explicit_editing_state.get(renderElement) ||
              root === null || scan_root_of(renderElement) !== root || is_retired_scan_root(root)) return;
          const display = math_display_of(renderElement);
          // 观察器挂载前，宿主可能克隆了预览壳，或在聚焦时用空 span 和光标替换了整个预览。
          // 只认空占位，避免移动正在为面板定位的 KaTeX 输出。
          const frame = display === "block" ? renderElement.firstElementChild : null;
          const emptyFocusFrame = frame?.children.length === 2 && frame.firstElementChild?.tagName === "SPAN" &&
            !frame.firstElementChild.childNodes.length && !frame.firstElementChild.textContent &&
            frame.children[1]?.classList.contains("protyle-cursor");
          if (renderElement.hasAttribute("data-render-typst") &&
              (emptyFocusFrame || renderElement.querySelector("[data-typst-preview]")) &&
              renderPreviewOutputOf(renderElement, display) === null && !active_render_requests.has(renderElement)) {
            if (is_registry_claimed(renderElement)) heal_missing_claimed_preview(renderElement);
            else enqueue_scan(renderElement, display, "mutation");
            return;
          }
          if (host_formula_editor_visible()) return;
          restore_editing_preview(renderElement, display);
        });
        return;
      }
      clearGhost(renderElement);
      // 提交事务可能仍在同一事件栈内；微任务里再按最终源重扫一次。
      queueMicrotask(() => {
        if (stopped || !renderElement.isConnected) return;
        const root = renderElement.closest<HTMLElement>(".protyle-wysiwyg");
        if (root !== null) scan_element(root);
      });
    };

    // E1-03.e：卸载时按注册时保存的精确回调退订 eventBus。只移除本插件注册的
    // 函数引用，其他插件/宿主挂在同名事件上的监听器保持不动。
    const stop_event_subscriptions = new Set<() => void>();
    const track_event_unsubscribe = (
      name: keyof IEventBusMap,
      handler: (event: any) => void,
    ): void => {
      stop_event_subscriptions.add(() => this.eventBus.off(name, handler));
    };

    // Worker 会话代际可观察（E1-03.c4）。正常轮换/活动 job 超时重启时 client 保留
    // 自己的排队任务（recoverable=true），此时重置调度器会把仍在排队的可见请求一起
    // 取消，所以不 reset；只有初始化失败/重试用尽/Worker 创建失败这类 client 已整体
    // 放弃的态才推进调度代际，让旧请求不再提交。
    const unsubscribe_worker_sessions = compile_service.subscribeSessionEvents(
      (event: TypstCompileSessionEvent) => {
        if (stopped || privateStartupPackages.size!==0 || event.type !== "session-closed" || event.recoverable) {
          return;
        }
        try {
          compile_scheduler.reset(`worker-session-${event.reason}`);
        } catch (error) {
          console.warn("[typst] 重置编译调度代际失败:", error);
        }
      },
    );

    const protyle_observer_map = new Map<object, MutationObserver>();
    const pending_timers = new Set<ReturnType<typeof setTimeout>>();
    const retry_marked_roots = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
    const retired_scan_roots = new WeakSet<Element>();
    const retired_protyles = new WeakMap<object, Element>();
    const scan_root_of = (element: Element): Element | null => element.closest?.(".protyle-wysiwyg") ?? null;
    const is_retired_scan_root = (root: Element | null): boolean => {
      for (let ancestor = root; ancestor !== null; ancestor = ancestor.parentElement) {
        if (retired_scan_roots.has(ancestor)) return true;
      }
      return false;
    };
    let restore_color_scheme_vars: (() => void) | null = null;
    let restore_inline_margins: (() => void) | null = null;
    let restore_color_theme_observer: (() => void) | null = null;
    let stop_light_load: (() => void) | undefined;
    let stop_history_capture: (() => void) | undefined;
    const window_apis = new Map<string, object>();
    const publish_window_api = (name: string, api: object) => {
      window_apis.set(name, api);
      (window as any)[name] = api;
    };
    let stop_scan_admission = () => {};
    let style: HTMLStyleElement | null = null;
    let render_mode_api: RenderModeApi | null = null;
    let disposeSettingsNavigation: (() => void) | undefined;
    let stop_native_editor: (() => void) | null = null;
    /** 公式输入快捷建式/符号回退的监听器（document 捕获阶段，卸载时必须移除）。 */
    let stop_editor_input: (() => void) | null = null;
    /** 历史浏览器/公式历史面板的关闭器（卸载时统一关闭，避免残留覆盖层）。 */
    let close_history_browser: (() => void) | null = null;
    let close_dialog_history: (() => void) | null = null;
    // 已认领节点（registry canRender 或插件自身扫描都会登记），用于档位切换、
    // 卸载与 destroy-protyle 时释放，避免节点停留在空白或过期输出上。
    const claimed_elements = new Set<HTMLElement>();
    /**
     * 宿主编辑提交/重建子树后，已认领节点的预览容器可能被替换而留下孤立的
     * `data-render="true"`。自愈按节点计数：连续缺失时最多补 3 次；
     * 一旦恢复出输出就清零，避免与观察器形成往返循环。
     */
    const preview_heal_attempts = new WeakMap<HTMLElement, number>();
    const registry_claims = new Set<HTMLElement>();
    // 认领时记录所属 protyle 根：懒加载会把滚出视口的节点摘出 DOM，
    // destroy-protyle 仍要能按归属释放这些不再 connected 的 consumer，
    // 而不是只能靠 root.contains（脱离后也失去了归属证据）。
    const claimed_protyle_roots = new WeakMap<HTMLElement, Element>();
    const remember_claim_scope = (element: HTMLElement): void => {
      try {
        const root = element.closest?.(".protyle-wysiwyg") ?? null;
        if (root !== null) {
          claimed_protyle_roots.set(element, root);
        }
      } catch {
        // closest 不可用时退回 scope.contains 判定，不影响主流程。
      }
    };
    type NativePreviewClaim = {
      readonly context: MathRenderContext;
      readonly owner: Element;
      readonly current: () => boolean;
    };
    const native_preview_contexts = new WeakMap<MathRenderContext, NativePreviewClaim>();
    // Keep the admitted native options for the KaTeX → Typst roundtrip; never scan
    // typography for new formulas. Stale entries are released on the next host pass.
    const native_preview_claims = new Map<HTMLElement, NativePreviewClaim>();
    const native_preview_prune_pending = new WeakSet<Element>();
    const retired_native_preview_owners = new WeakSet<Element>();
    // 当前请求的渲染键：gate 用它判断"同一元素是否已被新请求取代"，同时让
    // detached 的 export-bake 认领与 context.docAttributes 决策也能参与键比较。
    const active_render_keys = new Map<
      HTMLElement,
      { readonly key: string; readonly allowDetached: boolean; readonly isScanCurrent?: () => boolean;
        readonly isProjectionCurrent?: () => boolean; readonly isScopeCurrent?: () => boolean }
    >();
    // 同一个渲染键也可能被"释放后重扫"重复使用；用当前在途 request 区分新旧 run。
    const active_render_requests = new Map<HTMLElement, RenderRequest>();
    // 全局默认档回退 KaTeX 后记住该渲染键：同一源不得在刷新/复扫间反复切换引擎。
    const katex_fallback_keys = new WeakMap<HTMLElement, string>();
    // 正在被 registry render 等待的元素：扫描路径失败时由宿主同次调用回退，
    // 插件只在这条路径之外主动触发一次 host.mathRender。
    const active_registry_renders = new Set<HTMLElement>();
    type RegistryRenderCall = {
      readonly context: MathRenderContext;
      result: Promise<boolean> | null;
      finished: boolean;
      presentationKey: string | null;
    };
    const latest_registry_render = new WeakMap<HTMLElement, RegistryRenderCall>();
    const registry_refresh_pending = new WeakSet<HTMLElement>();
    const fallback_notice_roots = new WeakSet<object>();
    // patched 宿主存在时，全局默认档的编译失败交给宿主同次调用回退 KaTeX；
    // 官方版没有 registry，保留可见诊断，避免节点直接空白。
    let fallback_global_errors = false;
    let release_claims: (options?: ClaimReleaseOptions) => void = () => {
      claimed_elements.clear();
    };

    type RegistryRenderOptions = Pick<MathRenderContext, "surface" | "rootID" | "docMode" | "docAttributes">;
    const host_math_render = (
      element: HTMLElement,
      replay?: { readonly options: RegistryRenderOptions; readonly maxWidth: boolean },
    ): boolean => {
      try {
        // Contextual replay uses the public adapter first. Older stock builds can
        // still expose only window.Protyle; frozen Web has only ProtyleMethod,
        // including for plain KaTeX restoration on release or unload.
        const api = (siyuanApi as { ProtyleMethod?: { mathRender?: unknown } }).ProtyleMethod;
        const legacy = (window as any)?.Protyle;
        const host = typeof api?.mathRender === "function" &&
          (replay !== undefined || typeof legacy?.mathRender !== "function") ? api : legacy;
        if (host !== null && host !== undefined && typeof host.mathRender === "function") {
          const rendered = replay === undefined ? host.mathRender(element)
            : host.mathRender(element, undefined, replay.maxWidth, replay.options);
          if (rendered !== null && typeof rendered === "object" && typeof (rendered as Promise<unknown>).catch === "function") {
            (rendered as Promise<unknown>).catch(() => undefined);
          }
          return true;
        }
      } catch (error) {
        console.warn("[typst] 触发宿主重新渲染失败:", error);
      }
      return false;
    };
    let copilotChat: ReturnType<typeof installCopilotChat> | undefined;
    let stop_document_export: (() => void) | null = null;
    let close_formula_editor: (() => void) | null = null;
    let equationSession: ReturnType<typeof createEquationSession> | undefined;
    const contextMotion = contextualDialogMotion();
    const numberingMotion = panelPopupMotion("typst-numbering");
    let close_equation_label: ((immediate?: boolean) => void) | null = null;
    let close_formula_png_options: (() => void) | null = null;
    let close_scoped_presets: (() => void) | null = null;
    let close_conversion_preview: (() => void) | null = null;
    let close_typst_document: (() => void) | null = null;
    let retire_code_previews: (scope?:Element)=>void = ()=>{};
    const stop_runtime = () => {
      if (stopped) {
        return;
      }
      stopped = true;
      this.disposed = true;
      for (const [name, api] of window_apis) {
        if ((window as any)[name] === api) delete (window as any)[name];
      }
      window_apis.clear();
      tracker?.dispose();
      stopPreviewSelection?.();
      stopSelectControls?.();
      stop_light_load?.();
      for (const restore of [restore_color_theme_observer, restore_color_scheme_vars, restore_inline_margins]) {
        try { restore?.(); } catch (error) { console.warn("[typst] 清理主题或行内间距失败:", error); }
      }
      close_formula_editor?.();
      equationSession?.dispose();
      close_equation_label?.(true);
      numberingMotion.reset();
      close_formula_png_options?.();
      close_scoped_presets?.();
      close_conversion_preview?.();
      contextMotion.reset();
      close_typst_document?.();
      stop_scan_admission();
      retire_code_previews();
      const stopExport = stop_document_export;
      stop_document_export = null;
      stopExport?.();
      // 先释放已认领节点：移除插件标记和预览子树，并把 data-render 交给宿主/KaTeX 重渲染。
      try {
        release_claims({ removeHostClaim: true, rerender: true, clearFallbackExemption: true });
      } catch (error) {
        console.warn("[typst] 释放已认领公式失败:", error);
      }
      // 先结算调度队列，再释放真实编译服务。
      try {
        unsubscribe_worker_sessions();
      } catch (error) {
        console.warn("[typst] 取消编译会话订阅失败:", error);
      }
      try {
        compile_scheduler.dispose();
      } catch (error) {
        console.warn("[typst] 编译调度器释放失败:", error);
      }
      try {
        scoped_worker_pool.dispose();
        compile_service.dispose();
      } catch (error) {
        console.warn("[typst] 编译服务释放失败:", error);
      }
      disposeSettingsNavigation?.();
      const stop_editor = stop_native_editor;
      stop_native_editor = null;
      if (stop_editor !== null) {
        try {
          stop_editor();
        } catch {
          console.warn("[typst] 公式编辑增强释放失败");
        }
      }
      const stop_input = stop_editor_input;
      stop_editor_input = null;
      if (stop_input !== null) {
        try {
          stop_input();
        } catch {
          console.warn("[typst] 公式输入快捷建式释放失败");
        }
      }
      try {
        close_dialog_history?.();
        close_history_browser?.();
      } catch {
        console.warn("[typst] 公式历史面板关闭失败");
      }
      try {
        stop_history_capture?.();
      } catch {
        console.warn("[typst] 公式历史捕获释放失败");
      }
      lru_cache.clear();
      // 精确退订本插件注册的事件监听器；同名的其他 owner 监听器保留。
      for (const unsubscribe of stop_event_subscriptions) {
        try {
          unsubscribe();
        } catch (error) {
          console.warn("[typst] 取消事件订阅失败:", error);
        }
      }
      stop_event_subscriptions.clear();
      // 调度/会话遗留的强引用清零。katex_fallback_keys、claimed_protyle_roots
      // 是 WeakMap，fallback_notice_roots 是 WeakSet：它们不阻止节点回收，也不可
      // 枚举，因此不参与强引用清理（不是本轮要 clear 的对象）。
      active_render_keys.clear();
      active_render_requests.clear();
      active_registry_renders.clear();
      pending_mode_reads.clear();
      pending_mode_writes.clear();
      dirty_mode_reads.clear();
      doc_root_map.clear();
      for (const observer of protyle_observer_map.values()) {
        observer.disconnect();
      }
      protyle_observer_map.clear();
      clearEquationDisplay(document.body);
      for (const timer of pending_timers) {
        clearTimeout(timer);
      }
      pending_timers.clear();
      for (const marked_root of retry_marked_roots.keys()) {
        marked_root.removeAttribute("data-typst-retry");
      }
      retry_marked_roots.clear();
      style?.remove();
      style = null;
      // 只删除仍指向本插件对象的窗口 API；同名对象被其他 owner 接管时保留。
      if (
        render_mode_api !== null &&
        (window as any).__typstNextRenderMode === render_mode_api
      ) {
        delete (window as any).__typstNextRenderMode;
      }
      render_mode_api = null;
      try {
        if (keydown_listener !== null) {
          document.removeEventListener("keydown", keydown_listener, true);
          keydown_listener = null;
        }
      } catch (error) {
        console.warn("[typst] 移除键盘入口监听失败:", error);
      }
      try {
        if (dblclick_listener !== null) {
          document.removeEventListener("dblclick", dblclick_listener, true);
          dblclick_listener = null;
        }
        if (typst_block_click_handler !== null) {
          document.removeEventListener("click", typst_block_click_handler, true);
          typst_block_click_handler = null;
        }
      } catch (error) {
        console.warn("[typst] 移除双击入口监听失败:", error);
      }
      try {
        if (storage_listener !== null) {
          window.removeEventListener("storage", storage_listener);
          storage_listener = null;
        }
      } catch (error) {
        console.warn("[typst] 移除档位同步监听失败:", error);
      }
    };
    this.runtimeStop = stop_runtime;

    // 文档级开关标记：文档头部（首个非空段落）为 `<!-- typst-math -->` 时，
    // 该文档内所有公式块（无论是否带 \t 前缀）都交由 Typst 渲染。
    // 允许标记前存在空段落；遇到第一个有实际内容的非标记块即停止查找（标记必须在"头部"）。
    const TYPST_MATH_MARKER = /^<!--\s*typst-math\s*-->$/;
    const MARKER_ATTR = "data-typst-math-marker";
    // 全局默认档编译失败回退 KaTeX 后的豁免标记：CSS 的“未渲染公式隐藏”规则
    // 必须放过这些节点，否则 KaTeX 输出会被 color:transparent 藏掉。
    const KATEX_FALLBACK_ATTR = "data-typst-katex-fallback";
    // 思源在块内附带零宽字符占位（protyle-attr 的 \u200b），trim() 不会清除，
    // 必须显式剥掉，否则标记匹配永远失败。
    const clean_text = (s: string | null | undefined) =>
      (s || "").replace(/[\u200b\u200c\u200d\ufeff]/g, "").trim();

    const find_marker_block = (wysiwyg: HTMLElement): HTMLElement | null => {
      for (const el of Array.from(wysiwyg.children).slice(0, 5)) {
        const text = clean_text(el.textContent);
        // 标记可能以两种形态存在：
        //   1) 普通段落（文本节点）——用户手动输入或 createDocWithMd 生成
        //   2) HTML 块（内核 Markdown 导入把 <!-- --> 解析为 NodeHTMLBlock，
        //      注释不在 textContent 里，需要检查 innerHTML）
        const in_html_block = /<!--\s*typst-math\s*-->/.test(
          (el as HTMLElement).innerHTML || "",
        );
        if (TYPST_MATH_MARKER.test(text) || in_html_block) {
          return el as HTMLElement;
        }
        // 跳过空段落，遇到第一个有内容的块则停止（标记必须位于文档头部）
        if (text !== "") {
          return null;
        }
      }
      return null;
    };

    // 文档是否启用 typst-math 的判定缓存。注册表的 canRender 会在
    // loaded-protyle-static（标记同步时机）之前被调用，此时属性尚未写入，
    // 因此需要按需直接检测头部标记并缓存结果。
    // ── 渲染档位 ───────────────────────────────────────────────────────────────
    // katex-first：默认 KaTeX；文档加 custom-typstmath 才用 Typst
    // typst-first：默认 Typst；文档加 custom-katexmath 才用 KaTeX
    // 无论哪档，公式内容带 \t{} / \traw{} 前缀时一律 Typst（显式意图优先）
    /** E3-05：字体覆盖索引（懒加载一次；失败就跳过缺字检查，不阻断渲染）。 */
    let font_coverage_index: Awaited<ReturnType<typeof parseCoverageIndex>> | null = null;
    let font_coverage_pending: Promise<void> | undefined;
    const reported_missing_glyphs = new Set<string>();
    /** 调试：最近一次缺字提示文本（snackbar 8 秒后会消失，靠它才能核对）。 */
    let last_glyph_warning: string | null = null;
    const ensure_font_coverage = (): Promise<void> => font_coverage_pending ??= (async () => {
      try {
        const response = await fetch(versioned_asset_url("font-coverage.json"), { cache: "force-cache", redirect: "error" });
        if (!response.ok || stopped) return;
        const content = await response.text();
        if (!stopped) font_coverage_index = parseCoverageIndex(content);
      } catch (error) {
        console.warn("[typst] 字体覆盖索引不可用，跳过缺字检查:", error);
      }
    })();
    const check_missing_glyphs = async (text: string): Promise<void> => {
      await ensure_font_coverage();
      if (font_coverage_index === null || stopped) return;
      const missing = missingGlyphsWithImported(text, font_families, font_coverage_index, imported_fonts.active);
      const message = describeMissingGlyphs(missing);
      if (message === null) return;
      const signature = missing.map((entry) => entry.codePoint).join(",");
      if (reported_missing_glyphs.has(signature)) return;
      reported_missing_glyphs.add(signature);
      last_glyph_warning = message;
      showMessage(message, 8000);
    };

    /** E3-05：当前字体栈（显式配置优先，其次内置，最后是本次启动加载的导入字体）。 */
    const boot_font_fallbacks = [
      ...defaultFontFamilies,
      ...imported_fonts.entries.flatMap(({ family }) => family === null ? [] : [family]),
    ];
    const resolve_font_stack = (primary: readonly string[]) => buildFontStack("math", primary, boot_font_fallbacks).families;
    let font_families = resolve_font_stack([]);
    let render_mode: RenderMode = "katex-first";
    // OPT-WIRE-01：轻量 Typst 数学路径（实验，默认关闭）。默认 off 时本文件新增
    // 的所有分支都不会执行，宿主可见行为与改动前完全一致。
    type LightMathMode = "off" | "on";
    let light_math_mode: LightMathMode = "off";
    /** 轻量路径的独立缓存：键已带引擎身份后缀，绝不与 SVG 的 lru_cache 混用。 */
    const light_math_cache = new Map<string, string>();
    const light_math_cache_limit = 256;
    /** 公式编辑体验设置（editor.*）；解析失败逐字段回落，绝不阻止插件加载。 */
    let initialUsage: unknown;
    let editor_settings = defaultEditorSettings;
    /** 公式历史设置（history.*）；默认开启但保守，用户可在设置里收窄或关闭。 */
    let history_settings = defaultHistorySettings;
    /** 公式块导出格式（export.*）；默认 PNG，至少一项。 */
    let export_settings = defaultExportSettings;
    const initialReferenceTemplate = t("equation.anchor") + " {number}";
    const templateDefaults = defaultReferenceTemplates(initialReferenceTemplate);
    let templates = {...templateDefaults};
    const normalizeEquationInset = (value: unknown): number =>
      typeof value === "number" && Number.isFinite(value) ? Math.min(8, Math.max(0, value)) : 2;
    let equationInsetEm = 2;
    /** 静态资产源（assets.*）；默认同源服务器，CDN 需真机验证。 */
    let asset_settings = defaultAssetSettings;
    /** 公式颜色方案：auto 跟随宿主，light/dark/sepia/high-contrast 固定值，custom 可覆盖。 */
    let color_scheme = defaultColorScheme;
    const tagEnglish = currentLocale() === "en_US";
    let tagFormat = defaultFormat(tagEnglish);
    const tagEngine = () => render_mode === "typst-first" ? "typst" as const : "katex" as const;
    const catalogFile = "structure-tags.json";
    let tagTypes = readCatalog(await this.loadData(catalogFile).catch(() => undefined));
    if (!loadCurrent()) return;
    let tags:ReturnType<typeof createTagSession> | undefined;
    try {
      const saved = await this.loadData("settings.json");
      if (!loadCurrent()) return;
      if (saved !== null && saved !== undefined && typeof saved === "object") {
        initialUsage = saved.usage;
        tagFormat = readFormat(saved.tagFormat,tagEnglish);
        for (const key of Object.keys(templates) as (keyof typeof templates)[]) {
          if (isReferenceTemplate(saved[key])) templates[key] = saved[key];
        }
        equationInsetEm = normalizeEquationInset(saved.equationInsetEm);
        editor_settings = parseEditorSettings((saved as Record<string, unknown>).editor);
        history_settings = parseHistorySettings((saved as Record<string, unknown>).history);
        export_settings = parseExportSettings((saved as Record<string, unknown>).export);
        asset_settings = parseAssetSettings((saved as Record<string, unknown>).assets);
        color_scheme = parseColorScheme((saved as Record<string, unknown>).colorScheme);
      }
      if (saved !== null && saved !== undefined && Array.isArray((saved as { fonts?: unknown }).fonts)) {
        font_families = resolve_font_stack((saved as { fonts: string[] }).fonts);
      }
      if (saved && (saved as { lightMath?: unknown }).lightMath === "on") {
        light_math_mode = "on";
      } else if (saved && (saved as { lightMath?: unknown }).lightMath !== undefined &&
        (saved as { lightMath?: unknown }).lightMath !== "off") {
        // 只接受明确的 "on"；非法值按 off 处理并留痕，不猜测用户意图。
        console.warn("[typst] 设置里的轻量数学路径取值无法识别，按 off 处理");
      }
      if (saved && (saved.mode === "katex-first" || saved.mode === "typst-first")) {
        render_mode = saved.mode;
      } else if (saved !== null && saved !== undefined && typeof saved === "object" &&
        "mode" in (saved as Record<string, unknown>)) {
        // A mode field that exists but is unusable would otherwise switch every
        // formula to the default engine with no explanation.
        console.warn("[typst] 设置里的渲染档位无法识别，已使用默认 katex-first");
        notify_user(t("index.unrecognised-render-mode-in-settings-using-the-default"), 10000);
      }
    } catch (e) {
      console.warn("[typst] 读取渲染档位失败，使用默认 katex-first", e);
      notify_user(t("index.could-not-read-settings-using-the-default-render"), 10000);
    }
    if (stopped) {
      return;
    }
    const previous_color_vars = new Map<string, string>();
    const parseCssColor = (value: unknown): [number, number, number] | null => {
      if (typeof value !== "string") return null;
      const text = value.trim().toLowerCase();
      const rgb = text.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
      if (rgb !== null) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
      const hex = text.match(/^#([0-9a-f]{3,8})$/);
      if (hex === null) return null;
      const h = hex[1];
      const expand = h.length === 3 || h.length === 4 ? h.slice(0, 3).split("").map((c) => c + c).join("") : h.slice(0, 6);
      return [parseInt(expand.slice(0, 2), 16), parseInt(expand.slice(2, 4), 16), parseInt(expand.slice(4, 6), 16)];
    };
    const contrastRatio = (a: string, b: string): number => {
      const left = parseCssColor(a);
      const right = parseCssColor(b);
      if (left === null || right === null) return 1;
      const lum = ([r, g, b]: [number, number, number]): number => {
        const channel = (c: number): number => {
          const v = c / 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      };
      const l1 = lum(left), l2 = lum(right);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    /**
     * auto 不能盲信宿主主题变量：某些自定义 dark 主题的 --b3-theme-on-background
     * 是深色，和正文实际颜色不一致，公式会黑成一片。这里按正文/背景的真实
     * computed color 做对比度兜底，必要时换成正文色或黑/白。
     */
    const resolve_auto_color_scheme = (scheme: ColorScheme): ColorScheme => {
      if (scheme.preset !== "auto" || typeof getComputedStyle !== "function") return scheme;
      const rootStyle = getComputedStyle(document.documentElement);
      const bodyStyle = getComputedStyle(document.body);
      const background = bodyStyle.backgroundColor !== "rgba(0, 0, 0, 0)" && bodyStyle.backgroundColor !== "transparent"
        ? bodyStyle.backgroundColor : (rootStyle.backgroundColor !== "rgba(0, 0, 0, 0)" ? rootStyle.backgroundColor : "#ffffff");
      const hostInk = rootStyle.getPropertyValue("--b3-theme-on-background").trim() || String(bodyStyle.color ?? "");
      const bodyInk = String(bodyStyle.color ?? "");
      const rgb = parseCssColor(background) ?? [255, 255, 255];
      const backgroundLum = (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) / 255;
      // 加载早期 body 可能还是浏览器默认白底，不能只凭背景亮度判断；
      // 宿主已经标成 dark 时，兜底应取白而不是深色。
      const root_element = document.documentElement;
      const host_theme_mode = root_element !== undefined && root_element !== null && typeof root_element.getAttribute === "function"
        ? root_element.getAttribute("data-theme-mode") : null;
      const host_mode = (window as any).siyuan?.config?.appearance?.mode;
      const host_dark = host_theme_mode === "dark" || (host_theme_mode !== "light" && (host_mode === 1 || host_mode === "dark"));
      const dark = host_dark || backgroundLum < 0.5;
      const ink = contrastRatio(hostInk, background) >= 3 ? hostInk
        : contrastRatio(bodyInk, background) >= 3 ? bodyInk
        : (dark ? "#ffffff" : "#111111");
      const safe = (preferred: string): string => contrastRatio(preferred, background) >= 2.5 ? preferred : (dark ? "#ffffff" : "#111111");
      return {
        ...scheme,
        fill: ink,
        stroke: ink,
        error: safe(dark ? "#ff7b72" : "#d32f2f"),
        warning: safe(dark ? "#d29922" : "#9a6700"),
        muted: safe(dark ? "#8b949e" : "#6b7280"),
      };
    };
    const follows_host_theme = () => color_scheme.preset === "auto" || color_scheme.editor?.follow !== false;
    const editor_dark_mode = () => {
      const mode = document.documentElement?.getAttribute?.("data-theme-mode");
      if (mode === "light" || mode === "dark") return mode === "dark";
      const configured = (window as any).siyuan?.config?.appearance?.mode;
      return configured === 1 || configured === "dark";
    };
    const apply_color_scheme = (scheme: ColorScheme): void => {
      const resolved = resolve_auto_color_scheme(scheme);
      const root = document.documentElement;
      for (const [name, value] of Object.entries(colorSchemeVariables(resolved, editor_dark_mode()))) {
        if (!previous_color_vars.has(name)) previous_color_vars.set(name, root.style.getPropertyValue(name));
        root.style.setProperty(name, value);
      }
    };
    apply_color_scheme(color_scheme);
    /** 主题可能通过换 stylesheet / 改 computed 变量发生，不保证有 class 变更。 */
    let color_theme_timer: number | null = null;
    let color_theme_listeners: Array<{ target: EventTarget; type: string; listener: EventListener }> = [];
    const theme_signature = (): string => {
      try {
        const root = document.documentElement;
        const body = document.body;
        const rootStyle = getComputedStyle(root);
        const bodyStyle = getComputedStyle(body);
        return [
          editor_dark_mode() ? "dark" : "light",
          rootStyle.getPropertyValue("--b3-theme-on-background").trim(),
          bodyStyle.color,
          bodyStyle.backgroundColor,
        ].join("|");
      } catch {
        return "";
      }
    };
    let last_theme_signature = theme_signature();
    const refresh_auto_theme = (): void => {
      if (stopped || !follows_host_theme()) return;
      const signature = theme_signature();
      if (signature.length === 0 || signature === last_theme_signature) return;
      last_theme_signature = signature;
      apply_color_scheme(color_scheme);
    };
    // 宿主主题可能在插件 onload 之后才写入 body；补一次 load/延迟重算，
    // 避免启动瞬间用白底算出深色公式后一直不刷新。
    const reapply_auto_colors = (): void => {
      if (!stopped && follows_host_theme()) apply_color_scheme(color_scheme);
    };
    if (document.readyState === "complete") reapply_auto_colors();
    else if (typeof window.addEventListener === "function") {
      window.addEventListener("load", reapply_auto_colors, { once: true });
      stop_event_subscriptions.add(() => window.removeEventListener("load", reapply_auto_colors));
    }
    if (typeof window.setTimeout === "function") {
      const timer = window.setTimeout(reapply_auto_colors, 120);
      stop_event_subscriptions.add(() => window.clearTimeout(timer));
    }
    if (typeof MutationObserver === "function" && typeof document.defaultView?.getComputedStyle === "function" && document.body !== null && document.body !== undefined) {
      let queued = false;
      const observer = new MutationObserver(() => {
        if (queued || !follows_host_theme()) return;
        queued = true;
        queueMicrotask(() => {
          queued = false;
          if (stopped) return;
          // 等宿主主题 stylesheet/class 生效一帧后再读 computed 值。
          if (typeof requestAnimationFrame === "function") requestAnimationFrame(refresh_auto_theme);
          else refresh_auto_theme();
        });
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme-mode", "data-light-theme", "data-dark-theme"] });
      observer.observe(document.body, { attributes: true, attributeFilter: ["class", "style"] });
      const add_theme_listener = (target: EventTarget | null, type: string): void => {
        if (target === null || typeof target.addEventListener !== "function") return;
        const listener: EventListener = () => refresh_auto_theme();
        target.addEventListener(type, listener);
        color_theme_listeners.push({ target, type, listener });
      };
      add_theme_listener(window, "focus");
      add_theme_listener(document, "visibilitychange");
      if (typeof window.setInterval === "function") {
        color_theme_timer = window.setInterval(refresh_auto_theme, 300);
      }
      restore_color_theme_observer = () => {
        observer.disconnect();
        if (color_theme_timer !== null) {
          try { clearInterval(color_theme_timer); } catch { /* ignore */ }
          color_theme_timer = null;
        }
        for (const { target, type, listener } of color_theme_listeners) {
          try { target.removeEventListener(type, listener); } catch { /* ignore */ }
        }
        color_theme_listeners = [];
      };
    }
    restore_color_scheme_vars = () => {
      const root = document.documentElement;
      for (const [name, previous] of previous_color_vars) {
        if (previous === "") root.style.removeProperty(name);
        else root.style.setProperty(name, previous);
      }
      previous_color_vars.clear();
    };
    const color_scheme_store = createColorSchemeStore(color_scheme, async (patch) => {
      try {
        await write_settings_patch(patch);
        color_scheme = patch.colorScheme;
        apply_color_scheme(color_scheme);
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) };
      }
    });
    const inline_margin_adjacent_text = (element: HTMLElement, key: "previousSibling" | "nextSibling"): boolean => {
      // 只检查紧邻节点；空格/制表符/零宽字符本身就是“没有文字相邻”，
      // 不能越过它去寻找更远的文字，否则用户手动留白也会被加 margin。
      const node = (element as unknown as Record<string, Node | null>)[key] ?? null;
      if (node === null) return false;
      const raw = node.nodeType === 3 ? (node.nodeValue ?? "")
        : node.nodeType === 1 ? (node.textContent ?? "") : "";
      // 只取紧邻的边缘字符：左侧取末尾，右侧取开头；整段空白不算邻接。
      const edge = key === "previousSibling" ? raw.replace(/\u200b/g, "").trimEnd().slice(-1)
        : raw.replace(/\u200b/g, "").trimStart().slice(0, 1);
      if (edge.length === 0 || /\s/.test(edge)) return false;
      if (punctuationAdjacentToFormulaBlank(edge, key === "previousSibling" ? "left" : "right")) return true;
      // 已知全角标点但没有朝公式的留白，不按普通文字处理（如公式右侧的 》）。
      if (fullwidthPunctuationBlankSide(edge) !== null) return false;
      return true;
    };
    const apply_inline_margin = (element: HTMLElement): void => {
      if (!element.getAttribute?.("data-type")?.split(/\s+/).includes("inline-math")) return;
      const margin = normalizeInlineMarginSettings(editor_settings);
      const plan = resolveInlineMarginPlan(margin, {
        leftText: inline_margin_adjacent_text(element, "previousSibling"),
        rightText: inline_margin_adjacent_text(element, "nextSibling"),
      });
      for (const [side, apply] of [["left", plan.applyLeft], ["right", plan.applyRight]] as const) {
        if (apply) element.setAttribute(`data-typst-inline-margin-${side}`, "1");
        else element.removeAttribute(`data-typst-inline-margin-${side}`);
      }
    };
    const apply_plugin_appearance = (settings: typeof editor_settings): void => {
      const root = document.documentElement;
      if (!root?.style) return;
      root.style.setProperty(motionProperty, String(settings.motionFactor));
      const ui = settings.uiFont.trim();
      const mono = settings.monoFont.trim();
      root.style.setProperty("--typst-math-ui-font", ui.length > 0 ? ui : "var(--b3-font-family, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif)");
      root.style.setProperty("--typst-math-mono", mono.length > 0 ? mono : "var(--b3-font-family-code, \"SFMono-Regular\", Consolas, monospace)");
    };
    const apply_inline_margin_settings = (settings: typeof editor_settings): void => {
      const margin = normalizeInlineMarginSettings(settings);
      const root = document.documentElement;
      root?.style?.setProperty("--typst-inline-margin-left", `${margin.left}px`);
      root?.style?.setProperty("--typst-inline-margin-right", `${margin.right}px`);
      for (const element of Array.from(document.querySelectorAll?.<HTMLElement>('span[data-type~="inline-math"]') ?? [])) {
        apply_inline_margin(element);
      }
    };
    const applyEquationInset = () => document.documentElement?.style?.setProperty("--typst-equation-inset", `${equationInsetEm}em`);
    applyEquationInset();
    restore_inline_margins = () => {
      document.documentElement?.style?.removeProperty(motionProperty);
      document.documentElement?.style?.removeProperty("--typst-equation-inset");
      for (const element of Array.from(document.querySelectorAll<HTMLElement>('span[data-type~="inline-math"]'))) {
        element.removeAttribute("data-typst-inline-margin-left");
        element.removeAttribute("data-typst-inline-margin-right");
      }
      document.documentElement?.style?.removeProperty("--typst-inline-margin-left");
      document.documentElement?.style?.removeProperty("--typst-inline-margin-right");
    };
    apply_inline_margin_settings(editor_settings);
    apply_plugin_appearance(editor_settings);
    const usage = createUsageController({
      initial: initialUsage,
      preset: context => resolvePresets(selectLayersForContext(preset_all_layers, context)),
      save: value => write_settings_patch({ usage: value }),
      typstFirst: () => render_mode === "typst-first",
      active: () => !stopped,
    });
    const appearanceListeners = new Set<() => void>();
    const editorAppearance = {
      async setWordWrap(wordWrap: boolean) {
        const result = await editor_settings_store.update({ wordWrap });
        if (result.ok === false) showMessage(t("settings.editor.saveFailed", { reason: result.reason }), 4000);
      },
      read: () => editor_settings,
      subscribe: (listener: () => void) => {
        appearanceListeners.add(listener);
        return () => { appearanceListeners.delete(listener); };
      },
    };
    const editor_settings_store = createEditorSettingsStore(editor_settings, async (patch) => {
      await write_settings_patch(patch);
      const next = (patch as { editor?: typeof editor_settings }).editor;
      if (next !== undefined) {
        editor_settings = next;
        apply_inline_margin_settings(next);
        apply_plugin_appearance(next);
        for (const refresh of appearanceListeners) {
          try { refresh(); } catch (error) { console.warn("[typst] 更新公式框排版失败", error); }
        }
      }
    });
    const export_settings_store = createExportSettingsStore(export_settings, async (patch) => {
      await write_settings_patch(patch);
    });
    const asset_settings_store = createAssetSettingsStore(asset_settings, async (patch) => {
      await write_settings_patch(patch);
    });
    // 历史存储：分片有界 + gzip + 摘要校验；路径扁平，避免依赖宿主对子目录的行为。
    const sessions = createFormulaSessions(history_settings);
    const history_store = createFormulaHistoryStore({
      io: createHostHistoryIo({
        fetch: (input, init) => fetch(input, init),
        saveData: (name, data) => this.saveData(name, data),
        pluginName: this.name,
        onWriteFailure: (name, reason) => console.warn("[typst] 公式历史写入失败:", name, reason),
      }),
      policy: retentionPolicyFromSettings(history_settings),
      pathPrefix: "",
    });
    const history_settings_store = createHistorySettingsStore(history_settings, async (patch) => {
      await write_settings_patch(patch);
      const next = (patch as { history?: typeof history_settings }).history;
      if (next !== undefined) {
        if (!next.enabled) history_capture.reset();
        sessions.configure(next);
        history_store.setPolicy(retentionPolicyFromSettings(next));
      }
    });
    let history_usage = { documents: 0, checkpoints: 0, compressedBytes: 0, lastError: null as string | null };
    let history_usage_at = 0;
    const refresh_history_usage = async (force = false): Promise<void> => {
      // 每次检查点都读索引会造成无谓 IO；UI/清空才强制刷新，其它路径 10 秒内复用缓存。
      const now = Date.now();
      if (!force && now - history_usage_at < 10_000) return;
      history_usage_at = now;
      try {
        const stats = await history_store.stats();
        if (failed(stats)) {
          history_usage = { ...history_usage, lastError: stats.reason };
        } else {
          history_usage = { documents: stats.documents, checkpoints: stats.checkpoints, compressedBytes: stats.compressedBytes, lastError: stats.lastError };
        }
      } catch (error) {
        history_usage = { ...history_usage, lastError: error instanceof Error ? error.message : String(error) };
      }
    };
    const history_capture = createHistoryCapture(
      () => ({ enabled: history_settings_store.get().enabled, intervalSec: history_settings_store.get().intervalSec }),
      {
        now: () => Date.now(),
        sink: {
          appendCheckpoint: async (checkpoint: FormulaCheckpoint, offeredAt?: number) => {
            const result = await history_store.appendCheckpoint(checkpoint, offeredAt);
            if (failed(result)) return { ok: false, reason: result.reason };
            await refresh_history_usage();
            return { ok: true, deduped: !result.appended };
          },
        },
        onError: (reason) => console.warn("[typst] 公式历史捕获失败:", reason),
      },
    );
    stop_history_capture = () => {
      sessions.clear();
      void history_capture.flush().finally(() => history_capture.dispose());
    };
    const history_markdown = {
      post: createKernelPost(fetchPost as unknown as Parameters<typeof createKernelPost>[0]),
    };
    const history_ui_port = {
      index: async () => {
        const result = await history_store.loadIndex();
        return failed(result) ? { ok: false as const, reason: result.reason } : { ok: true as const, value: result.index };
      },
      document: async (docId: string) => {
        const result = await history_store.loadDocument(docId);
        return failed(result) ? { ok: false as const, reason: result.reason } : { ok: true as const, value: result.document };
      },
      inspectInline: (checkpoint: FormulaCheckpoint) => inspectInlineRestore(checkpoint, history_markdown),
      restore: async (checkpoint: FormulaCheckpoint, expectedMarkdown?: string) => {
        const result = await restoreCheckpoint(checkpoint, history_markdown, expectedMarkdown);
        if (!failed(result)) {
          // 让宿主/观察器按新源重渲染；这里不直接改 DOM，避免与内核写入竞争。
          const root = document.querySelector<HTMLElement>(".protyle-wysiwyg");
          if (root !== null) setTimeout(() => { if (!stopped) scan_element(root); }, 250);
          return { ok: true, previousSource: result.previousSource };
        }
        return { ok: false, reason: result.reason, detail: result.detail };
      },
      clearAll: async () => {
        history_capture.reset();
        sessions.clear();
        const result = await history_store.clearAll();
        await refresh_history_usage(true);
        return failed(result) ? { ok: false, reason: result.reason } : { ok: true };
      },
      stats: async () => {
        await refresh_history_usage();
        return { ok: true as const, value: { documents: history_usage.documents, checkpoints: history_usage.checkpoints, compressedBytes: history_usage.compressedBytes } };
      },
      copy: async (text: string) => {
        try {
          if (typeof navigator.clipboard?.writeText !== "function") return false;
          await navigator.clipboard.writeText(text);
          return true;
        } catch {
          return false;
        }
      },
    };
    const open_history_browser = (): void => {
      if (stopped || close_history_browser !== null) return;
      try {
        const overlay = document.createElement("div");
        overlay.setAttribute("data-history-browser-overlay", "1");
        overlay.setAttribute("style", "position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);");
        const panel = createHistoryBrowser(document as unknown as Parameters<typeof createHistoryBrowser>[0], {
          port: history_ui_port,
          onClose: () => close_history_browser?.(),
        });
        overlay.append(panel.element as unknown as Node);
        document.body.append(overlay);
        close_history_browser = () => {
          panel.dispose();
          overlay.remove();
          close_history_browser = null;
        };
        void panel.refresh();
      } catch (error) {
        console.warn("[typst] 无法打开公式历史浏览器:", error);
      }
    };

    // E3-01 预设状态：preamble 全文 + 宏名与宏值（渲染键按"被引用的宏"取值）。
    let preset_preamble = "";
    let preset_fingerprint = "none";
    let preset_macro_names: readonly string[] = [];
    let preset_macro_values: Readonly<Record<string, string>> = {};
    /** 最近一次解析出的预设结果（用于把编译错误映射回"哪一层第几行"）。 */
    let preset_resolved_state: ResolvedPreset | null = null;
    /** 全部预设层（含 v3 的文档/公式作用域层）；渲染时按元素上下文筛选。 */
    let preset_all_layers: readonly (PresetLayer & { target?: { kind: "notebook" | "document" | "formula"; id: string } })[] = [];
    /** 设置面板回填用：global 层的原始 preamble 与宏（不经过合并）。 */
    let preset_global_preamble = "";
    let preset_global_processor: string | null | undefined;
    let preset_global_macros: Readonly<Record<string, string>> = {};
    /** 启动时无法识别的预设数据；只在设置面板显示可迁移 banner，不再弹全局通知。 */
    let preset_load_issue: { raw: unknown; reason: string } | null = null;

    // E3-01 分层预设：读设置 → 迁移 → 合并，得到注入模板的 preamble 与指纹。
    // 载入失败一律当作"没有预设"，不阻塞渲染，也不静默清空用户数据。
    try {
      const saved_presets = await this.loadData("presets.json");
      if (!loadCurrent()) return;
      // SiYuan returns an empty string when a new workspace has no presets file.
      if (saved_presets !== null && saved_presets !== undefined && saved_presets !== "") {
        const raw_json = typeof saved_presets === "string" ? saved_presets : JSON.stringify(saved_presets);
        const layers = readPresetLayers(raw_json);
        if (layers !== null) {
          // 默认态（未指定元素上下文）只用"无作用域"的层；作用域层按元素参与（E3-01）。
          const resolved = resolvePresets(selectLayersForContext(layers, {}));
          preset_preamble = resolved.preamble;
          preset_all_layers = layers;
          preset_fingerprint = presetFingerprint(resolved);
          preset_macro_names = Object.keys(resolved.macros);
          preset_resolved_state = resolved;
          preset_macro_values = { ...resolved.macros };
          const global_layer = layers.find((layer) => layer.scope === "global");
          preset_global_preamble = global_layer?.preamble ?? "";
          preset_global_processor = global_layer?.processor;
          preset_global_macros = { ...(global_layer?.macros ?? {}) };
          if (resolved.droppedMacros.length > 0) {
            // 静默忽略会让用户以为宏生效；这里明确告知（设置 UI 尚未提供，先用消息提示）。
            const detail = resolved.droppedMacros.map((entry) => `${entry.name}（${entry.reason}）`).join("、");
            console.warn(`[typst] 预设中有 ${resolved.droppedMacros.length} 个宏被丢弃：${detail}`);
            showMessage(t("notice.badMacros", { count: resolved.droppedMacros.length, detail }), 8000);
          }
        } else {
          // 设置面板用可迁移 banner 提示；启动时不再弹全局 toast，避免每次打开都骚扰。
          const migration = migratePresetPayload(typeof saved_presets === "string" ? (() => { try { return JSON.parse(saved_presets); } catch { return null; } })() : saved_presets);
          preset_load_issue = {
            raw: saved_presets,
            reason: migration.ok === false ? migration.reason : "",
          };
          console.warn("[typst] 预设数据无法识别，已忽略（不改写原数据）:", preset_load_issue.reason);
        }
      }
    } catch (error) {
      console.warn("[typst] 读取预设失败，按无预设处理:", error);
    }

    if (!loadCurrent()) return;

    let preset_save_pending = false;
    const read_fresh_presets = async () => {
      const saved = await readPluginPrivateJson(fetch,this.name,"presets.json");
      // Absence is a valid creation baseline, but never confirms a write.
      return {...migratePresetPayload(saved.missing === true ? {version:3,layers:{}} : saved.data),missing:saved.missing};
    };
    const accept_confirmed_presets = (layers: readonly PresetLayer[]): ResolvedPreset => {
      const resolved = resolvePresets(selectLayersForContext(layers, {}));
      const global = layers.find(layer=>layer.scope === "global");
      preset_all_layers = layers;
      preset_preamble = resolved.preamble;
      preset_macro_names = Object.keys(resolved.macros);
      preset_resolved_state = resolved;
      preset_macro_values = { ...resolved.macros };
      preset_global_preamble = global?.preamble ?? "";
      preset_global_processor = global?.processor;
      preset_fingerprint = presetFingerprint(resolved);
      preset_global_macros = { ...global?.macros };
      refresh_preset_presentations();
      return resolved;
    };
    /**
     * 强制迁移：先备份原始 presets.json，再用当前 schema 的空配置替换。
     * 这是用户明确点击“强制迁移”后的破坏性恢复路径；备份失败则不改原文件。
     */
    const force_migrate_preset_load_issue = async (): Promise<{ ok: true; backup: string } | { ok: false; reason: string }> => {
      if (preset_load_issue === null) return { ok: false, reason: t("index.presetBanner.noIssue") };
      if (stopped || preset_save_pending) return { ok: false, reason: t("index.save-pending-or-plugin-stopped") };
      const stamp = new Date().toISOString().replace(/[-:.]/g, "").replace("T", "-").slice(0, 15);
      const backup = `presets.force-backup-${stamp}.json`;
      let raw: unknown = preset_load_issue.raw;
      if (typeof raw === "string") {
        try { raw = JSON.parse(raw); } catch { /* keep raw text for backup */ }
      }
      preset_save_pending = true;
      try {
        const backupReceipt: unknown = await this.saveData(backup, raw);
        if (typeof backupReceipt !== "object" || backupReceipt === null || (backupReceipt as { code?: unknown }).code !== 0) {
          return { ok: false, reason: t("index.presetBanner.backupFailed") };
        }
        const empty = migratePresetPayload({ version: 3, layers: {} });
        if (empty.ok !== true) return { ok: false, reason: empty.reason };
        const expected = serializePresetState(empty.state);
        const receipt: unknown = await this.saveData("presets.json", expected);
        if (typeof receipt !== "object" || receipt === null || (receipt as { code?: unknown }).code !== 0) {
          return { ok: false, reason: t("index.host-did-not-acknowledge-save-reload-to-check") };
        }
        const saved = await read_fresh_presets();
        if (saved.missing || saved.ok === false || serializePresetState(saved.state) !== expected) {
          return { ok: false, reason: t("index.save-readback-differs-rendering-unchanged") };
        }
        accept_confirmed_presets([]);
        preset_load_issue = null;
        return { ok: true, backup };
      } catch {
        return { ok: false, reason: t("index.preset-save-could-not-be-confirmed") };
      } finally {
        preset_save_pending = false;
      }
    };
    const get_global_preset_base = () => ({preamble:preset_global_preamble,macros:preset_global_macros,processor:preset_global_processor});
    const save_presets = async (preamble: string, macrosText: string, base = get_global_preset_base(), processorField?: string): Promise<{ ok: boolean; dropped: readonly { name: string; reason: string }[]; reason?: string }> => {
      const fail = (reason: string) => ({ok:false,dropped:[],reason});
      if (stopped || preset_save_pending) return fail(t("index.save-pending-or-plugin-stopped"));
      const macros = parseMacroLines(macrosText);
      const name = processorField?.trim();
      if (name !== undefined && name !== "" && name !== "-" && !isFormulaProcessorName(name)) {
        return fail(t("index.enter-a-typst-function-name"));
      }
      const processor = name === undefined ? base.processor : name === "-" ? null : name || undefined;
      preset_save_pending = true;
      let confirmedLayers: readonly PresetLayer[];
      try {
        const before = await read_fresh_presets();
        if (before.ok === false) return fail(t("index.unsupported-presets-not-overwritten"));
        const ordering = (record: Readonly<Record<string,string>>) => JSON.stringify(Object.entries(record).sort(([a],[b])=>a<b?-1:a>b?1:0));
        const freshGlobal = before.state.layers.global;
        if ((freshGlobal?.preamble ?? "") !== base.preamble || ordering(freshGlobal?.macros ?? {}) !== ordering(base.macros) || freshGlobal?.processor !== base.processor) {
          return fail(t("index.global-presets-changed-reload-the-plugin"));
        }
        // Merge into the authoritative snapshot, never the startup view. This
        // preserves scoped layers edited after this editor was opened.
        const expected = serializePresetState(applyGlobalLayer(before.state,preamble,macros,{processor}));
        if (new TextEncoder().encode(expected).length > 1024 * 1024 || stopped) return fail(t("index.presets-too-large-or-plugin-stopped"));
        const receipt: unknown = await this.saveData("presets.json",expected);
        if (stopped || typeof receipt !== "object" || receipt === null || (receipt as {code?:unknown}).code !== 0) {
          return fail(t("index.host-did-not-acknowledge-save-reload-to-check"));
        }
        const saved = await read_fresh_presets();
        if (stopped || saved.missing || saved.ok === false || serializePresetState(saved.state) !== expected) {
          return fail(t("index.save-readback-differs-rendering-unchanged"));
        }
        const layers = readPresetLayers(expected);
        if (layers === null) return fail(t("index.could-not-reload-stored-presets"));
        confirmedLayers = layers;
      } catch {
        return fail(t("index.preset-save-could-not-be-confirmed"));
      } finally {
        preset_save_pending = false;
      }
      const resolved = accept_confirmed_presets(confirmedLayers);
      const dropped = resolved.droppedMacros;
      showMessage(
        dropped.length === 0
          ? t("notice.savedMacros", { count: Object.keys(resolved.macros).length })
          : t("notice.skippedMacros", { count: dropped.length, detail: dropped.map(d => `${d.name} (${d.reason})`).join(", ") }),
        8000,
      );
      return { ok: true, dropped: dropped.map((d) => ({ name: d.name, reason: d.reason })) };
    };

    /** 公式的完整注入前缀：预设 preamble 文本 + 该公式用到的宏定义。 */
    /**
     * 从元素推断预设作用域上下文：公式 id 用块自身的 `data-node-id`，
     * 文档 id 用最近的 `.protyle[data-doc-id]`（读不到就是不限定，退化为全局层）。
     */
    /** 元素所属文档 id：`data-doc-id` 优先，其次 `data-node-id`（真机实测后者才是 SiYuan 的写法）。 */
    const docIdOf = (element: Element | null): string | null => {
      const protyle = element?.closest?.(".protyle") ?? null;
      const id = protyle?.getAttribute?.("data-doc-id") ?? protyle?.getAttribute?.("data-node-id") ?? null;
      return typeof id === "string" && id.length > 0 ? id : null;
    };

    const renderDocumentId = (element: Element, context?: MathRenderContext | null): string | null => {
      const embed = queryEmbedResultOf(element);
      if (embed !== null) return queryEmbedSourceRoot(embed, context);
      const rootID = context?.rootID;
      return typeof rootID === "string" && rootID.length > 0 ? rootID : docIdOf(element);
    };

    const package_route_of=(element:Element,context?:MathRenderContext|null):PackageRoute=>{
      const source=renderDocumentId(element,context);
      if(queryEmbedResultOf(element)!==null)return routeForDocument(source);
      const owner=element.closest?.(".protyle");
      const live=docIdOf(element);
      // An old host callback's rootID is not proof that an editor still owns a node.
      if(owner!==null&&owner!==undefined){
        if(!owner.isConnected||live===null||source!==live||!/^[0-9]{14}-[a-z0-9]{7}$/.test(live))return null;
      }else if(context?.surface!=="export-bake"||source===null||!/^[0-9]{14}-[a-z0-9]{7}$/.test(source))return null;
      return routeForDocument(source);
    };
    const mountedPackageRoutes=new WeakMap<Element,{key:string|null;docId:string|null;current:()=>boolean}>();
    const mounted_package_scope_current=(element:Element):boolean=>
      mountedPackageRoutes.get(element)?.current()??package_route_of(element)===null;

    const presetContextOf = (
      element: Element | null,
      documentId = docIdOf(element),
      location?: DocLocation,
    ): { documentId?: string; formulaId?: string; notebookId?: string } => {
      const formulaId = element?.getAttribute?.("data-node-id");
      const notebookId = location !== undefined ? location.box : documentId === null ? undefined : doc_location_cache.get(documentId)?.box;
      return {
        ...(typeof documentId === "string" && documentId.length > 0 ? { documentId } : {}),
        ...(typeof formulaId === "string" && formulaId.length > 0 ? { formulaId } : {}),
        ...(typeof notebookId === "string" && notebookId.length > 0 ? { notebookId } : {}),
      };
    };

    /**
     * 该元素实际生效的预设：全局层 + 命中的笔记本/文档/公式层（不匹配的层完全不参与，
     * 因此不同文档互不污染）。没有作用域层时，结果与"只用全局"逐字节一致。
     */
    const presetForElement = (
      element: Element | null,
      source: string,
      context = presetContextOf(element),
    ): { preamble: string; resolved: ResolvedPreset; macros: readonly PreparedPresetMacro[]; processor?: string } => {
      const hasScoped = preset_all_layers.some((layer) => layer.target !== undefined);
      const resolved = hasScoped ? resolvePresets(selectLayersForContext(preset_all_layers, context)) :
        preset_resolved_state ?? resolvePresets([]);
      const macros = preparePresetMacros(`${resolved.preamble}\n${source}\n${resolved.processor ?? ""}`,resolved.macros);
      return {preamble:`${formatPresetMacroDefinitions(macros)}${resolved.preamble}`,resolved,macros,processor:resolved.processor};
    };

    const symbolLibraryFor = (documentId:string|null, formula?:HTMLElement) => {
      let lease: {layers:readonly PresetLayer[]; notebookId:string|undefined; formulaId:string|undefined; library:SymbolLibrary} | null = null;
      return () => {
        if (formula && (!formula.isConnected || mode_document_id(formula)!==documentId || stopped)) return readSymbolLibrary([],{});
        const context = presetContextOf(formula??null,documentId);
        const {notebookId,formulaId}=context;
        if (lease && lease.layers===preset_all_layers && lease.notebookId===notebookId && lease.formulaId===formulaId) return lease.library;
        const library=readSymbolLibrary(preset_all_layers,context);
        lease={layers:preset_all_layers,notebookId,formulaId,library};
        return library;
      };
    };

    /** 呈现前的诊断加工：剔除内部路径并标识预设层或宏。 */
    const annotate_preset_diagnostics = (
      outcome: CompileOutcome,
      mapping: PresetLineMapping | null,
      blocked: readonly string[] = [],
      missing: readonly string[] = [],
    ): CompileOutcome => {
      if (outcome.diagnostics.length === 0) return outcome;
      const missingHint = missing.length === 0 ? "" :
        `（找不到公式资源：${missing.slice(0, 3).map(path => path.slice(0, 160)).join("、")}${missing.length > 3 ? " 等" : ""}；检查文件是否移动，再重试。）`;
      const annotated = outcome.diagnostics.map((diagnostic) => {
        const cleaned = sanitizeDiagnosticMessage(diagnostic.message);
        const where = describePresetLocation(mapping, diagnostic.range);
        // 资源被访问边界拒绝时，Typst 只会报 "failed to load file"；这里补一句可执行的原因。
        const blockedHint = blocked.length > 0 && diagnostic.severity === "error"
          ? `（已拒绝读入内核内部目录：${blocked.slice(0, 3).join("、")}${blocked.length > 3 ? " 等" : ""}）`
          : "";
        return {
          ...diagnostic,
          message: `${cleaned}${where ?? ""}${blockedHint}${diagnostic.severity === "error" ? missingHint : ""}`,
          // 内部 job 路径不能给用户看：呈现层会把 path 拼在消息前面。
          path: isInternalJobPath(diagnostic.path) ? null : diagnostic.path,
        };
      });
      return { ...outcome, diagnostics: annotated };
    };

    const typst_doc_cache = new WeakMap<HTMLElement, boolean>();
    type DocumentEngineDecision =
      | { readonly engine: "katex" }
      | {
        readonly engine: "typst";
        readonly decision: "doc-attribute" | "doc-marker" | "global-default";
      };
    // 文档级判定：属性（katex 优先）> 头部标记 > 全局档位。
    const document_engine_decision = (wysiwyg: HTMLElement): DocumentEngineDecision => {
      // 与 features/document-mode 共用同一判定，避免"菜单看到的"和"渲染用的"口径不同。
      const attr_on = (name: string) => isAttributeEnabled(wysiwyg.getAttribute(name));
      // 文档级反向覆盖优先
      if (attr_on("custom-katexmath")) {
        return { engine: "katex" };
      }
      if (attr_on("custom-typstmath")) {
        return { engine: "typst", decision: "doc-attribute" };
      }
      const cached = typst_doc_cache.get(wysiwyg);
      const marker = cached !== undefined ? cached : find_marker_block(wysiwyg) !== null;
      if (cached === undefined) {
        typst_doc_cache.set(wysiwyg, marker);
      }
      if (marker) {
        return { engine: "typst", decision: "doc-marker" };
      }
      return render_mode === "typst-first"
        ? { engine: "typst", decision: "global-default" }
        : { engine: "katex" };
    };
    const is_typst_doc_root = (wysiwyg: HTMLElement | null): boolean =>
      wysiwyg !== null && document_engine_decision(wysiwyg).engine === "typst";

    const sync_typst_math_flag = (wysiwyg: HTMLElement | null | undefined) => {
      if (!wysiwyg) {
        return;
      }
      const marker_el = find_marker_block(wysiwyg);
      // 是否走 Typst 由档位 + 文档属性共同决定（见 is_typst_doc_root）
      const enabled = is_typst_doc_root(wysiwyg);
      // 标记块打属性，供 CSS 隐藏（内容仍保留，仅视觉隐藏）
      wysiwyg
        .querySelectorAll(`[${MARKER_ATTR}]`)
        .forEach((el) => el.removeAttribute(MARKER_ATTR));
      if (marker_el) {
        marker_el.setAttribute(MARKER_ATTR, "1");
      }
      const current = wysiwyg.getAttribute("data-typst-math");
      if (enabled) {
        if (current !== "1") {
          wysiwyg.setAttribute("data-typst-math", "1");
          console.log(
            `[typst] 本文档启用 Typst 渲染（${
              marker_el ? "<!-- typst-math -->" : render_mode
            }）`,
          );
        }
      } else if (current !== null) {
        wysiwyg.removeAttribute("data-typst-math");
      }
    };

    // 切换档位：保存 + 重扫所有已打开文档
    const apply_render_mode = (mode: RenderMode) => {
      render_mode = mode;
      copilotChat?.setTypst(mode === "typst-first");
      tags?.reformat();
      for (const section of document.querySelectorAll("[data-tag-template]")) {
        section.dispatchEvent(new Event("typst-tag-engine-change"));
      }
      // 先释放已认领节点（清插件标记 + data-render，并触发宿主重渲染），
      // 再按新档位重扫；否则从 typst-first 切回 katex-first 会留下空白节点（G4）。
      release_claims({ removeHostClaim: true, rerender: true, clearFallbackExemption: true });
      document.querySelectorAll<HTMLElement>(".protyle-wysiwyg").forEach((w) => {
        sync_typst_math_flag(w);
        scan_element(w);
      });
      document
        .querySelectorAll<HTMLSelectElement>("#typst-mode-select")
        .forEach((el) => (el.value = mode));
      showMessage(t("index.renderModeNotice", { mode: mode === "typst-first" ? "Typst" : "KaTeX" }));
    };
    const set_render_mode = async (mode: RenderMode) => {
      if (stopped) {
        return;
      }
      if (mode !== "katex-first" && mode !== "typst-first") {
        return;
      }
      try {
        // 必须**合并写**：settings.json 里还有字体栈等其它字段，整文件覆盖会把它们静默删掉
        // （独立复核实测：改一次渲染档位，下次启动字体栈就回默认值）。
        // 写不确认就保持原档位，避免界面与下次启动不一致。
        await write_settings_patch({ mode });
      } catch (e) {
        console.warn("[typst] 保存渲染档位失败，档位未切换", e);
        showMessage(t("notice.modeFailed", { detail: e instanceof Error ? e.message : String(e) }), 7000);
        return;
      }
      if (stopped) {
        return;
      }
      apply_render_mode(mode);
    };
    const set_light_math = async (mode: LightMathMode) => {
      if (stopped || (mode !== "off" && mode !== "on")) {
        return;
      }
      try {
        await write_settings_patch({ lightMath: mode });
      } catch (e) {
        console.warn("[typst] 保存轻量数学路径失败，档位未切换", e);
        showMessage(t("notice.lightFailed", { detail: e instanceof Error ? e.message : String(e) }), 7000);
        return;
      }
      if (stopped) {
        return;
      }
      light_math_mode = mode;
      light_math_cache.clear();
      // 切档后旧输出必须作废：SVG 与 MathML 不能同时留在同一节点上。
      release_claims({ removeHostClaim: true, rerender: true, clearFallbackExemption: true });
      document.querySelectorAll<HTMLElement>(".protyle-wysiwyg").forEach((w) => {
        sync_typst_math_flag(w);
        scan_element(w);
      });
      document
        .querySelectorAll<HTMLSelectElement>("#typst-light-math-select")
        .forEach((el) => (el.value = mode));
      showMessage(
        mode === "on"
          ? t("index.lightMathOn")
          : t("index.lightMathOff"),
      );
    };

    // 供控制台/自动化切换与查询
    render_mode_api = {
      get: () => render_mode,
      set: (mode: RenderMode) => set_render_mode(mode),
    };
    (window as any).__typstNextRenderMode = render_mode_api;
    // 顶栏按钮：点击切换档位（API 不存在时静默跳过）
    try {
      const add_top_bar = (this as any).addTopBar;
      if (typeof add_top_bar === "function") {
        const bar = add_top_bar.call(this, {
          icon: "iconMath",
          title: t("index.renderModeTopBar"),
          callback: () => {
            void set_render_mode(render_mode === "katex-first" ? "typst-first" : "katex-first");
          },
        });
        if (bar && typeof bar.setAttribute === "function") {
          bar.setAttribute("data-typst-mode", render_mode);
        }
      }
    } catch (e) {
      console.warn("[typst] 顶栏按钮不可用", e);
    }

    // Read-only, explicit one-formula selection. Never scan other tabs or
    // approximate the active document from a global list of visible views.
    try {
      this.addTopBar?.({
        icon:"iconRefresh",
        title:t("index.conversion-preview"),
        callback:()=>{
          if (stopped) return;
          const selection = window.getSelection?.();
          const selected = (node: Node | null | undefined) =>
            (node?.nodeType === 1 ? node as Element : node?.parentElement)?.closest<HTMLElement>('[data-type="NodeMathBlock"], span[data-type~="inline-math"]');
          const anchor=selected(selection?.anchorNode), focus=selected(selection?.focusNode);
          if (anchor && anchor===focus && editable_mode_node(anchor)) {
            open_conversion_preview(anchor,"latex-to-typst");
          } else showMessage(t("index.place-the-cursor-inside-one-editable-formula-or"),7000);
        },
      });
    } catch (error) { console.warn("[typst] 转换预览按钮不可用", error); }

    try {
      this.addTopBar?.({icon:'iconFile',title:t("index.typstDocumentWorkingCopy"),callback:()=>{
        if(stopped||close_typst_document!==null)return;
        try { close_typst_document=showTypstDocumentDialog(document,()=>{close_typst_document=null;},()=>createTypstDocumentCompileService({
          pluginName:compile_options.pluginName,assetBaseUrl:compile_options.assetBaseUrl,trustedOrigin:compile_options.trustedOrigin,workerUrl:compile_options.workerUrl,
        })); }
        catch { showMessage(t("index.cannotOpenWorkingCopy"),6000); }
      }});
    } catch (error) { console.warn('[typst] 文档工作副本按钮不可用',error); }

    // ── 插件设置面板（设置 → 插件 → 本插件 → 设置）────────────────────────────
    try {
      const mode_select = document.createElement("select");
      mode_select.id = "typst-mode-select";
      mode_select.className = "b3-select fn__flex-1";
      mode_select.innerHTML = [
        '<option value="katex-first">' + t("index.setting.renderMode.katex") + "</option>",
        '<option value="typst-first">' + t("index.setting.renderMode.typst") + "</option>",
      ].join("");
      mode_select.value = render_mode;
      // 模式选择只改控件；由宿主“保存”按钮统一提交，避免取消后仍生效。
      type DraftSettingsStore<T extends object> = Readonly<{
        get(): T;
        update(patch: Partial<T>): Promise<{ ok: true; value: T; draft: true }>;
        flush(): Promise<{ ok: true } | { ok: false; reason: string }>;
        reset(): void;
      }>;
      const createDraftSettingsStore = <T extends object>(base: { get(): T; update(patch: Partial<T>): Promise<unknown> }): DraftSettingsStore<T> => {
        let draft = base.get();
        let dirty = false;
        return {
          get: () => draft,
          update: async (patch) => {
            draft = { ...draft, ...patch } as T;
            dirty = true;
            return { ok: true as const, value: draft, draft: true };
          },
          flush: async () => {
            if (!dirty) return { ok: true as const };
            try {
              const result = await base.update(draft);
              if (typeof result === "object" && result !== null && (result as { ok?: unknown }).ok === false) {
                return { ok: false as const, reason: String((result as { reason?: unknown }).reason ?? "write-failed") };
              }
              draft = base.get();
              dirty = false;
              return { ok: true as const };
            } catch (error) {
              return { ok: false as const, reason: error instanceof Error ? error.message : String(error) };
            }
          },
          reset: () => { draft = base.get(); dirty = false; },
        };
      };
      const editorSettingsDraft = createDraftSettingsStore(editor_settings_store);
      const exportSettingsDraft = createDraftSettingsStore(export_settings_store);
      const assetSettingsDraft = createDraftSettingsStore(asset_settings_store);
      const colorSchemeDraft = createDraftSettingsStore(color_scheme_store);
      const historySettingsDraft = createDraftSettingsStore(history_settings_store);
      const referenceDraft = createDraftSettingsStore({
        get: () => ({...templates, equationInsetEm}),
        async update(values) {
          const next = {...templates};
          const patch:Record<string,unknown> = {};
          for (const key of Object.keys(next) as (keyof typeof next)[]) {
            const value = values[key];
            if (value === undefined || value === next[key]) continue;
            if (!isReferenceTemplate(value)) throw Error(t("refTemplate.invalid"));
            patch[key] = next[key] = value;
          }
          const inset = normalizeEquationInset(values.equationInsetEm ?? equationInsetEm);
          if (inset !== equationInsetEm) patch.equationInsetEm = inset;
          if (!Object.keys(patch).length) return;
          await write_settings_patch(patch);
          if (stopped) return;
          templates = next;
          equationSession?.setTemplates(next);
          equationInsetEm = inset;
          applyEquationInset();
        },
      });
      const referenceEditor = createReferenceSettings(document, {
        value: templates, reset: templateDefaults,
        onChange: patch => { void referenceDraft.update(patch); },
      });
      const insetInput = document.createElement("input");
      insetInput.type = "number";
      insetInput.min = "0";
      insetInput.max = "8";
      insetInput.step = "0.1";
      insetInput.value = String(equationInsetEm);
      insetInput.onchange = () => {
        const raw = insetInput.value.trim();
        const value = raw === "" ? equationInsetEm : normalizeEquationInset(Number(raw));
        insetInput.value = String(value);
        void referenceDraft.update({ equationInsetEm: value });
      };
      const draftStores = [referenceDraft, editorSettingsDraft, exportSettingsDraft, assetSettingsDraft, colorSchemeDraft, historySettingsDraft];
      const navigation = createSettingsNavigation(document);
      disposeSettingsNavigation = navigation.dispose;
      const editorItems = buildEditorSettingsItems(document, editorSettingsDraft);
      const colorItems = buildColorSchemeItems(document, colorSchemeDraft);
      let settingsSaving = false;
      let settingsSnapshot: Array<{ element: HTMLInputElement | HTMLSelectElement; value: string; checked: boolean; disabled: boolean }> = [];
      const captureSettingsSnapshot = (): void => {
        const content = mode_select.closest?.(".b3-dialog__content");
        if (!content) return;
        const elements = Array.from(content.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
          "[data-editor-setting], [data-export-format], [data-export-copy], [data-export-native], [data-export-shortcut-mode], [data-export-preferred-format], [data-asset-setting], [data-color-scheme], [data-history-setting]",
        ));
        settingsSnapshot = elements.map((element) => ({ element, value: element.value, disabled: element.disabled, checked: element.type === "checkbox" ? element.checked : false }));
      };
      const restoreSettingsSnapshot = (): void => {
        for (const { element, value, checked, disabled } of settingsSnapshot) {
          element.disabled = disabled;
          if (element.type === "checkbox") element.checked = checked;
          else element.value = value;
        }
      };
      const resetDraftSettings = (): void => {
        for (const store of draftStores) store.reset();
        restoreSettingsSnapshot();
        referenceEditor.setValue(templates);
        insetInput.value = String(equationInsetEm);
        for (const item of colorItems) item.syncPreview();
        mode_select.value = render_mode;
        for (const item of editorItems) item.syncPreview?.();
      };
      const flushDraftSettings = async (): Promise<{ ok: boolean; reason?: string }> => {
        for (const store of draftStores) {
          const result = await store.flush();
          if (result.ok === false) return result;
        }
        captureSettingsSnapshot();
        return { ok: true };
      };
      const setting = new Setting({
        width: "min(1040px, 94vw)",
        height: "min(800px, 90vh)",
        destroyCallback: () => {
          navigation.dispose();
          if (!settingsSaving) resetDraftSettings();
        },
        confirmCallback: async () => {
          settingsSaving = true;
          try {
            const flushed = await flushDraftSettings();
            if (flushed.ok === false) {
              const reason = flushed.reason && flushed.reason !== "write-failed" ? flushed.reason : t("common.writeUnconfirmed");
              showMessage(t("index.settingsDraftSaveFailed", { reason }), 6000, "error");
              return;
            }
            if (mode_select.value !== render_mode) await set_render_mode(mode_select.value as RenderMode);
            await save_presets_from_form();
          } finally {
            settingsSaving = false;
          }
        },
      });
      if (typeof setting.open === "function") {
        const open = setting.open.bind(setting);
        setting.open = name => {
          open(name);
          captureSettingsSnapshot();
          navigation.mount();
        };
      }
      type SettingsGroup = "structure" | "references" | "rendering" | "editing" | "toolbar" | "appearance" | "assistance" | "presets" | "resources" | "export" | "history";
      const categories: Record<SettingsGroup, string> = {
        structure: "formulas", references: "formulas", rendering: "formulas", presets: "formulas", resources: "formulas",
        editing: "editor", toolbar: "editor", appearance: "editor", assistance: "editor",
        history: "data", export: "data",
      };
      const add_setting_item = (group: SettingsGroup, item: { title: string; description: string; actionElement: HTMLElement }) => {
        // SiYuan's row layout puts the action below the description, regardless of locale.
        const control = prepareSettingsActionElement(item.actionElement);
        if (control.matches?.("select, textarea, input") && !control.hasAttribute("aria-label")) {
          control.setAttribute("aria-label", item.title);
        }
        navigation.register(control, t("group." + group), item.title, item.description, t("category." + categories[group]));
        setting.addItem({ ...item, direction: "row" });
      };
      const tagPage = document.createElement("div");
      mountTagSettings(tagPage, () => tagTypes, async items => {
        const delta = catalogDelta(items);
        const text = JSON.stringify(delta);
        if (new Blob([text]).size > maxCatalogBytes) throw Error(t("index.settingsTooLarge"));
        const before = await readPluginPrivateJson(fetch,this.name,catalogFile);
        if (stopped || JSON.stringify(readCatalog(before.missing === true ? undefined : before.data)) !== JSON.stringify(tagTypes))
          throw Error(t("index.settingsUnconfirmed"));
        const receipt:unknown = await this.saveData(catalogFile,delta);
        if ((receipt as {code?:unknown} | null)?.code !== 0) throw Error(t("index.settingsWriteUnconfirmed"));
        const after = await readPluginPrivateJson(fetch,this.name,catalogFile);
        if (after.missing === true || JSON.stringify(after.data)!==text) throw Error(t("index.settingsReadback"));
        tagTypes = items;
        tags?.invalidate();
      },tagEnglish,{
        engine:tagEngine, get:()=>tagFormat, render:renderTag,
        async save(next) {
          await write_settings_patch({tagFormat:next});
          tagFormat=next;
          tags?.reformat();
        },
      });
      add_setting_item("structure",{title:t("group.structure"),description:t("structure.description"),actionElement:tagPage});
      // 预设迁移 banner：只在设置面板出现，不再用启动 toast；迁移成功即 dismiss。
      const preset_banner = document.createElement("div");
      preset_banner.setAttribute("data-typst-preset-banner", "1");
      preset_banner.setAttribute("role", "status");
      const preset_banner_style = "align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:6px 8px;border-left:3px solid var(--b3-theme-warning,#9a6700);background:color-mix(in srgb,var(--b3-theme-warning,#9a6700) 12%,transparent);border-radius:4px;color:var(--b3-theme-on-background);font-size:12px;";
      const set_preset_banner_visible = (visible: boolean): void => {
        preset_banner.setAttribute("style", `${preset_banner_style}display:${visible ? "flex" : "none"};`);
      };
      set_preset_banner_visible(false);
      const preset_banner_text = document.createElement("span");
      preset_banner_text.setAttribute("style", "flex:1;min-width:0;");
      const preset_banner_action = document.createElement("button");
      preset_banner_action.setAttribute("class", "b3-button b3-button--outline");
      preset_banner_action.setAttribute("style", "padding:1px 8px;white-space:nowrap;");
      preset_banner_action.textContent = t("index.presetBanner.forceMigrate");
      const preset_banner_warning = document.createElement("span");
      preset_banner_warning.setAttribute("style", "color:var(--b3-theme-error);white-space:nowrap;font-size:11px;");
      preset_banner_warning.textContent = t("index.presetBanner.forceWarning");
      preset_banner.append(preset_banner_text, preset_banner_warning, preset_banner_action);
      const render_preset_banner = () => {
        if (preset_load_issue === null) {
          set_preset_banner_visible(false);
          return;
        }
        set_preset_banner_visible(true);
        preset_banner_text.textContent = preset_load_issue.reason.length > 0
          ? t("index.presetBanner.invalid", { reason: preset_load_issue.reason })
          : t("index.presets-unrecognised-possibly-written-by-a-newer-version");
      };
      preset_banner_action.addEventListener("click", () => {
        void (async () => {
          preset_banner_action.disabled = true;
          const previous = preset_banner_action.textContent;
          preset_banner_action.textContent = t("index.presetBanner.migrating");
          const result = await force_migrate_preset_load_issue();
          preset_banner_action.disabled = false;
          preset_banner_action.textContent = previous;
          if (result.ok) {
            render_preset_banner();
            showMessage(t("index.presetBanner.forceMigrated", { backup: result.backup }), 9000);
          } else {
            set_preset_banner_visible(true);
            preset_banner_text.textContent = t("index.presetBanner.failed", { reason: "reason" in result ? result.reason : "unknown" });
          }
        })();
      });
      render_preset_banner();
      if (preset_load_issue !== null) {
        add_setting_item("rendering", {
          title: t("index.presetBanner.title"),
          description: "",
          actionElement: preset_banner,
        });
      }
      add_setting_item("rendering", {
        title: t("index.setting.renderMode.title"),
        description: t("index.setting.renderMode.description"),
        actionElement: mode_select,
      });
      // OPT-WIRE-01：轻量数学路径开关。默认 off，显式声明外观变化后才允许开启。
      const light_math_select = document.createElement("select");
      light_math_select.id = "typst-light-math-select";
      light_math_select.className = "b3-select fn__flex-1";
      for (const value of ["off", "on"]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = t("common." + value);
        light_math_select.append(option);
      }
      light_math_select.value = light_math_mode;
      light_math_select.addEventListener("change", () => {
        void set_light_math(light_math_select.value as LightMathMode);
      });
      add_setting_item("rendering", {
        title: t("index.setting.lightMath.title"),
        description: t("index.setting.lightMath.description"),
        actionElement: light_math_select,
      });
      for (const group of ["rendering", "editing", "toolbar", "appearance", "assistance"] as const) {
        for (const item of editorItems.filter(item => item.section === group)) {
          add_setting_item(group, { title: item.title, description: item.description, actionElement: item.element });
        }
      }
      add_setting_item("references", {
        title: t("refTemplate.settings"),
        description: t("refTemplate.description"),
        actionElement: referenceEditor.element,
      });
      add_setting_item("references", {
        title: t("equation.inset.title"),
        description: t("equation.inset.description"),
        actionElement: insetInput,
      });
      for (const item of colorItems) {
        add_setting_item("rendering", {
          title: item.title,
          description: item.description,
          actionElement: item.element,
        });
      }
      const usageBox = document.createElement("div");
      usage.mount(usageBox);
      add_setting_item("assistance", { title: t("assist.usage"), description: t("assist.usageDescription"), actionElement: usageBox });
      // 预设（E3-01）：只编辑 global 层，其它层保持不动——保存时读回原状态再替换 global。
      const preset_preamble_area = document.createElement("textarea");
      preset_preamble_area.id = "typst-preset-preamble";
      preset_preamble_area.setAttribute("rows", "5");
      preset_preamble_area.setAttribute("style", "width:100%;font-family:monospace;");
      preset_preamble_area.value = preset_global_preamble;
      const preset_macros_area = document.createElement("textarea");
      preset_macros_area.id = "typst-preset-macros";
      preset_macros_area.setAttribute("rows", "4");
      preset_macros_area.setAttribute("style", "width:100%;font-family:monospace;");
      preset_macros_area.value = Object.entries(preset_global_macros)
        .map(([name, value]) => `${name} = ${value}`)
        .join("\n");
      add_setting_item("presets", {
        title: t("index.setting.presetPreamble.title"),
        description: t("index.setting.presetPreamble.description"),
        actionElement: preset_preamble_area,
      });
      add_setting_item("presets", {
        title: t("index.setting.presetMacros.title"),
        description: t("index.setting.presetMacros.description"),
        actionElement: preset_macros_area,
      });

      const preset_processor_field = document.createElement("input");
      preset_processor_field.type = "text";
      preset_processor_field.id = "typst-preset-processor";
      preset_processor_field.maxLength = 64;
      preset_processor_field.value = preset_global_processor === null ? "-" : preset_global_processor ?? "";
      add_setting_item("presets", {
        title:t("index.formula-processor"),
        description:t("index.name-a-typst-function-defined-in-the-preamble"),
        actionElement:preset_processor_field,
      });
      let form_preset_baseline = [preset_preamble_area.value,preset_macros_area.value,preset_processor_field.value] as const;
      let form_global_base = get_global_preset_base();
      const save_presets_from_form = async (): Promise<void> => {
        const fields = [preset_preamble_area.value ?? "",preset_macros_area.value ?? "",preset_processor_field.value ?? ""] as const;
        if (fields.every((value,index)=>value===form_preset_baseline[index])) return;
        const result = await save_presets(fields[0],fields[1],form_global_base,fields[2]);
        if (result.ok) { form_preset_baseline = fields; form_global_base = get_global_preset_base(); }
        else if (!stopped) showMessage(result.reason ?? t("index.preset-save-not-confirmed"), 7000);
      };

      // E4-03：预设备份/恢复。符号库是预设层的派生视图，所以备份对象就是预设文档本身。
      // 恢复必须走与普通保存相同的验证路径（重读 → 保存 → 回读一致才算成功）。
      const preset_backup_box = document.createElement("div");
      preset_backup_box.id = "typst-preset-backup";
      const preset_backup_export = document.createElement("button");
      preset_backup_export.type = "button";
      preset_backup_export.className = "b3-button b3-button--outline";
      preset_backup_export.textContent = t("index.export-preset-backup");
      preset_backup_export.setAttribute("data-preset-backup", "export");
      const preset_backup_import = document.createElement("button");
      preset_backup_import.type = "button";
      preset_backup_import.className = "b3-button b3-button--outline";
      preset_backup_import.textContent = t("index.restore-from-backup");
      preset_backup_import.setAttribute("data-preset-backup", "import");
      const preset_backup_input = document.createElement("input");
      preset_backup_input.type = "file";
      preset_backup_input.accept = ".json,application/json";
      preset_backup_input.hidden = true;
      preset_backup_input.setAttribute("data-preset-backup-file", "1");
      const preset_backup_status = document.createElement("p");
      preset_backup_status.setAttribute("role", "status");
      preset_backup_status.setAttribute("style", "margin-top:6px;font-size:12px;");
      preset_backup_box.append(preset_backup_export, preset_backup_import, preset_backup_input, preset_backup_status);
      add_setting_item("presets", {
        title: t("index.preset-backup-and-restore"),
        description: t("index.the-backup-is-presets-json-itself-restoring-replaces"),
        actionElement: preset_backup_box,
      });
      preset_backup_export.addEventListener("click", () => {
        void (async () => {
          if (preset_save_pending) { preset_backup_status.textContent = t("index.another-save-is-pending-try-again"); return; }
          const current = await read_fresh_presets();
          if (stopped) return;
          if (current.ok === false) { preset_backup_status.textContent = t("index.unsupported-preset-data-nothing-exported"); return; }
          const text = buildPresetBackup(current.state);
          const stamp = new Date().toISOString().replace(/[:.]/g, "-");
          const outcome = triggerDownload(new Blob([text], { type: "application/json;charset=utf-8" }), `presets-backup-${stamp}.json`, {
            createObjectUrl: (blob) => URL.createObjectURL(blob),
            revokeObjectUrl: (url) => URL.revokeObjectURL(url),
            createAnchor: () => document.createElement("a"),
            appendToBody: (node) => { document.body.append(node as unknown as Node); },
          });
          const formDirty = [preset_preamble_area.value, preset_macros_area.value, preset_processor_field.value]
            .some((value, index) => value !== form_preset_baseline[index]);
          preset_backup_status.textContent = outcome.ok
            ? t("index.backupDownloadRequested", { file: outcome.fileName }) +
              (formDirty ? t("index.unsaved-form-edits-are-not-in-the-backup") : "")
            : t("index.download-unavailable-presets-unchanged");
        })();
      });
      preset_backup_import.addEventListener("click", () => {
        if (preset_save_pending) { preset_backup_status.textContent = t("index.another-save-is-pending-try-again"); return; }
        preset_backup_input.value = "";
        preset_backup_input.click();
      });
      preset_backup_input.addEventListener("change", () => {
        const file = preset_backup_input.files?.[0];
        preset_backup_input.value = "";
        if (!file) return;
        void (async () => {
          if (preset_save_pending) { preset_backup_status.textContent = t("index.another-save-is-pending-try-again"); return; }
          let bytes: Uint8Array;
          try {
            bytes = new Uint8Array(await file.arrayBuffer());
          } catch {
            preset_backup_status.textContent = t("index.could-not-read-the-backup-file");
            return;
          }
          const parsed = readPresetBackup(bytes);
          if (parsed.ok !== true) {
            const reasons: Record<string, string> = {
              empty: t("index.backup.empty"), "too-large": t("index.backup.tooLarge"), encoding: t("index.backup.encoding"),
              "invalid-json": t("index.backup.invalidJson"), unsupported: t("index.backup.unsupported"), "no-layers": t("index.backup.noLayers"),
            };
            preset_backup_status.textContent = t("index.backupNotRestored", { reason: reasons[parsed.reason] ?? parsed.reason });
            return;
          }
          const editsWerePending = [preset_preamble_area.value, preset_macros_area.value, preset_processor_field.value]
            .some((value, index) => value !== form_preset_baseline[index]);
          preset_save_pending = true;
          preset_backup_export.disabled = preset_backup_import.disabled = true;
          preset_backup_status.textContent = t("index.writing-and-checking");
          try {
            const receipt: unknown = await this.saveData("presets.json", parsed.canonical);
            if (typeof receipt !== "object" || receipt === null || (receipt as { code?: unknown }).code !== 0) {
              preset_backup_status.textContent = t("index.host-did-not-acknowledge-the-save-presets-unchanged");
              return;
            }
            const confirmed = await read_fresh_presets();
            // A restore that finishes after the plugin stopped must not touch the
            // view: the host object may already be disposed.
            if (stopped) return;
            if (confirmed.missing || confirmed.ok === false || serializePresetState(confirmed.state) !== parsed.canonical) {
              preset_backup_status.textContent = t("index.readback-differs-current-rendering-unchanged");
              return;
            }
            const layers = readPresetLayers(parsed.canonical);
            if (layers === null) { preset_backup_status.textContent = t("index.restored-presets-could-not-be-loaded"); return; }
            accept_confirmed_presets(layers);
            // Show the restored global layer in the form. Leaving the old text
            // visible would make the settings page disagree with what is actually
            // in effect, and the baseline below would then pin that stale text.
            const restoredGlobal = layers.find((layer) =>
              layer.scope === "global" && !("target" in layer));
            preset_preamble_area.value = restoredGlobal?.preamble ?? "";
            preset_macros_area.value = Object.entries(restoredGlobal?.macros ?? {})
              .map(([name, value]) => `${name} = ${value}`)
              .join("\n");
            preset_processor_field.value = restoredGlobal?.processor == null ? "" : restoredGlobal.processor;
            form_preset_baseline = [preset_preamble_area.value,preset_macros_area.value,preset_processor_field.value] as const;
            form_global_base = get_global_preset_base();
            preset_backup_status.textContent =
              t("index.backupRestored", { scopes: parsed.summary.scopes.length, targets: parsed.summary.scopedTargets, macros: parsed.summary.macroCount }) +
              (editsWerePending ? t("index.unsaved-form-edits-were-replaced") : "");
          } catch {
            preset_backup_status.textContent = t("index.restore-could-not-be-confirmed");
          } finally {
            preset_save_pending = false;
            preset_backup_export.disabled = preset_backup_import.disabled = false;
          }
        })();
      });

      // E3-05：导入字体（文件选择 + 移除）。导入后提示t("index.reloadPageToApply")——worker 字体在初始化时装载。
      const font_import_box = document.createElement("div");
      font_import_box.id = "typst-font-import";
      const font_file_input = document.createElement("input");
      font_file_input.type = "file";
      font_file_input.accept = ".ttf,.otf";
      font_file_input.multiple = true;
      const font_list = document.createElement("div");
      font_list.setAttribute("style", "margin-top:6px;font-size:12px;");
      const render_imported_list = () => {
        font_list.replaceChildren();
        if (imported_font_state.fonts.length === 0) {
          font_list.textContent = t("index.noImportedFonts");
          render_import_budget();
          return;
        }
        for (const record of imported_font_state.fonts) {
          const row = document.createElement("div");
          row.setAttribute("data-font", record.fileName);
          row.textContent = `${record.family ?? record.fileName}（${record.fileName}）`;
          const remove = document.createElement("button");
          remove.setAttribute("class", "b3-button b3-button--outline");
          remove.setAttribute("style", "margin-left:8px;padding:0 6px;font-size:12px;");
          remove.textContent = t("common.remove");
          remove.addEventListener("click", () => {
            void (async () => {
              const base = imported_font_state;
              const next = removeImportedFont(base, record.fileName);
              if (next.fonts.length === base.fonts.length) return;
              try {
                await save_imported_font_state(next, base);
                render_imported_list();
                showMessage(t("index.fontRemoved", { file: record.fileName }), 6000);
              } catch (error) {
                showMessage(t("index.fontRemoveFailed", { reason: error instanceof Error ? error.message : String(error) }), 7000);
              }
            })();
          });
          row.append(remove);
          font_list.append(row);
        }
        render_import_budget();
      };
      font_file_input.addEventListener("change", () => {
        void (async () => {
          const files = Array.from(font_file_input.files ?? []);
          if (files.length === 0 || font_file_input.disabled) return;
          font_file_input.disabled = true;
          try {
            const base = imported_font_state;
            let state = base;
            for (const file of files) {
              const issue = checkImportedFontSize(state, file.name, file.size);
              if (issue !== null) throw Error(t("index.fontImportIssue", { file: file.name, issue }));
              const bytes = new Uint8Array(await file.arrayBuffer());
              if (bytes.byteLength !== file.size) throw Error(t("index.fontSizeMismatch", { file: file.name }));
              let binary = "";
              for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
              const merged = prepare_font_record(state, file.name, btoa(binary), bytes);
              if (merged.ok === false) throw Error(t("index.fontImportIssue", { file: file.name, issue: merged.reason }));
              state = merged.state;
            }
            await save_imported_font_state(state, base);
            render_imported_list();
            showMessage(t("index.fontsImported", { count: files.length }), 8000);
          } catch (error) {
            showMessage(t("index.fontImportUnconfirmed", { reason: error instanceof Error ? error.message : String(error) }), 8000);
          } finally {
            font_file_input.disabled = false;
            font_file_input.value = "";
          }
        })();
      });
      const import_budget = document.createElement("div");
      import_budget.setAttribute("style", "margin-top:6px;font-size:12px;color:var(--b3-theme-on-surface);");
      font_import_box.append(font_file_input, font_list, import_budget);
      const render_import_budget = () => {
        const faces = imported_font_state.fonts.map((record) => ({
          family: record.family ?? record.fileName,
          digest: record.fileName,
          sizeBytes: decodeBase64Length(record.base64),
          license: undefined as string | undefined,
        }));
        if (faces.length === 0) {
          import_budget.textContent = "";
          return;
        }
        const budget = describeFontBudget(faces, 32 * 1024 * 1024);
        const mib = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MiB`;
        import_budget.textContent = t("index.fontBudget", { count: budget.count, size: mib(budget.totalBytes), exceeded: budget.exceeded ? t("index.fontBudgetExceeded") : "" })
          + (budget.missingLicense.length > 0 ? t("index.fontBudgetMissingLicense", { names: budget.missingLicense.join(", ") }) : "");
      };
      render_imported_list();
      add_setting_item("resources", {
        title: t("index.setting.fontImport.title"),
        description: t("index.setting.fontImport.description"),
        actionElement: font_import_box,
      });

      // E3-05：字体栈（settings.fonts）——此前只能手改文件，现在有输入框（逗号分隔）。
      const stack_box = document.createElement("div");
      stack_box.id = "typst-font-stack";
      const stack_input = document.createElement("input");
      stack_input.setAttribute("class", "b3-text-field fn__block");
      stack_input.setAttribute("placeholder", t("index.setting.fontStack.placeholder"));
      stack_input.value = [...font_families].join(", ");
      const stack_save = document.createElement("button");
      stack_save.setAttribute("class", "b3-button b3-button--outline");
      stack_save.textContent = t("index.saveFontStack");
      const stack_status = document.createElement("div");
      stack_status.setAttribute("style", "margin-top:6px;font-size:12px;");
      const render_stack_status = () => {
        stack_status.textContent = t("index.activeFontStack", { stack: [...font_families].join(" → ") });
      };
      stack_save.addEventListener("click", () => {
        void (async () => {
          if (stack_save.disabled) return;
          const families: string[] = [];
          for (const raw of stack_input.value.split(",")) {
            const name = raw.trim();
            if (name.length === 0 || families.includes(name)) continue;
            if (name.length > 128 || /[\u0000-\u001f\u007f]/.test(name)) {
              stack_status.textContent = t("index.fontNameInvalid");
              return;
            }
            families.push(name);
          }
          if (families.length === 0) {
            stack_status.textContent = t("index.fontStackEmpty");
            return;
          }
          if (families.length > 16) {
            stack_status.textContent = t("index.fontStackTooMany");
            return;
          }
          stack_save.disabled = true;
          try {
            await write_settings_patch({ fonts: families });
            font_families = resolve_font_stack(families);
            render_stack_status();
            // 渲染键包含字体栈，已认领的公式必须按新栈重编译，而不是留在旧字体上。
            refresh_preset_presentations();
            showMessage(t("notice.fontStack", { fonts: families.join(" → ") }), 6000);
          } catch (error) {
            stack_status.textContent = `保存字体栈失败：${error instanceof Error ? error.message : String(error)}`;
          } finally {
            stack_save.disabled = false;
          }
        })();
      });
      render_stack_status();
      stack_box.append(stack_input, stack_save, stack_status);
      add_setting_item("resources", {
        title: t("index.setting.fontStack.title"),
        description: t("index.setting.fontStack.description"),
        actionElement: stack_box,
      });

      // E3-04：安装包（URL + 摘要）——远程必须 https；同源 http 允许（宿主自身资产）。
      const pkg_box = document.createElement("div");
      pkg_box.id = "typst-package-install";
      const pkg_name = document.createElement("input");
      pkg_name.setAttribute("class", "b3-text-field fn__block");
      pkg_name.setAttribute("placeholder", t("index.packageNamePlaceholder"));
      const pkg_version = document.createElement("input");
      pkg_version.setAttribute("class", "b3-text-field fn__block");
      pkg_version.setAttribute("placeholder", t("index.packageVersionPlaceholder"));
      const pkg_url = document.createElement("input");
      pkg_url.setAttribute("class", "b3-text-field fn__block");
      pkg_url.setAttribute("placeholder", t("index.packageUrlPlaceholder"));
      const pkg_sha = document.createElement("input");
      pkg_sha.setAttribute("class", "b3-text-field fn__block");
      pkg_sha.setAttribute("placeholder", t("index.packageShaPlaceholder"));
      const pkg_button = document.createElement("button");
      pkg_button.setAttribute("class", "b3-button b3-button--outline");
      pkg_button.type="button";
      pkg_button.setAttribute("data-url-typst-install","1");
      pkg_button.textContent = t("index.review-download");
      const scopeLabel=document.createElement("label");
      scopeLabel.textContent=t("index.install-scope");
      const packageScope=document.createElement("select");
      packageScope.setAttribute("data-typst-package-scope","1");
      packageScope.className="b3-select";
      for(const [value,text] of [["global",t("index.all-documents")],["document",t("index.one-document")]]){
        const option=document.createElement("option");
        option.value=value;option.textContent=text;packageScope.append(option);
      }
      packageScope.value="global";
      scopeLabel.append(packageScope);
      const targetDoc=document.createElement("input");
      targetDoc.className="b3-text-field fn__block";
      targetDoc.setAttribute("aria-label",t("index.target-document-id"));
      targetDoc.setAttribute("placeholder",t("index.packageTargetPlaceholder"));
      targetDoc.setAttribute("data-typst-package-document","1");
      targetDoc.disabled=true;
      const verifyTarget=async (id:string):Promise<void>=>{
        const error=()=>new Error(t("index.targetDocumentUnverified", { id }));
        if(!isPackageDocumentId(id)||stopped)throw error();
        const scope=createAbortScope({ timeoutMs: 5000 });
        const { signal } = scope;
        try{
          const response=await fetch("/api/query/sql",{method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({stmt:`SELECT id, root_id, type FROM blocks WHERE id = '${id}' AND type = 'd' LIMIT 1`}),
            credentials:"same-origin",cache:"no-store",redirect:"error",signal});
          if(!response.ok||response.redirected)throw error();
          const bytes=await readBoundedExportResponse(response,16*1024,signal);
          const reply=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)) as {code?:unknown;data?:unknown};
          const row=Array.isArray(reply?.data)&&reply.data.length===1?reply.data[0]:null;
          if(reply?.code!==0||row?.id!==id||row?.root_id!==id||row?.type!=="d"||stopped)throw error();
        }catch{throw error();}finally{scope.dispose();}
      };
      const pkg_status = document.createElement("div");
      pkg_status.setAttribute("style", "margin-top:6px;font-size:12px;");
      const installed_list = document.createElement("div");
      installed_list.setAttribute("style", "margin-top:6px;font-size:12px;");
      const render_installed = () => {
        const items = installed_packages_state.packages as (PackageIdentity & {sha256?:string;digestVersion?:number;archiveSha256?:string})[];
        installed_list.replaceChildren();
        if (items.length === 0) {
          installed_list.textContent = t("index.noInstalledPackages");
          return;
        }
        for (const item of items) {
          const row = document.createElement("div");
          row.setAttribute("data-package", `${item.name ?? "?"}@${item.version ?? "?"}`);
          const label=!item.sha256 ? t("index.packageUnpinned") :
            item.digestVersion!==2&&(item.archiveSha256!==undefined||Object.prototype.hasOwnProperty.call(item,"documentId"))
              ? t("index.packageUnbound")
              : item.documentId===undefined?"":t("index.packageDocument", { id: item.documentId });
          row.textContent = `${item.namespace ?? "preview"}/${item.name}@${item.version}${label?` · ${label}`:""}`;
          const removeButton = document.createElement("button");
          removeButton.setAttribute("class", "b3-button b3-button--outline");
          removeButton.setAttribute("style", "margin-left:8px;padding:0 6px;font-size:12px;");
          removeButton.textContent = t("index.uninstall");
          removeButton.addEventListener("click", () => {
            void (async () => {
              const outcome = await uninstall_package(item.name,item.version,item.namespace,item.documentId);
              if (outcome.ok === true) {
                render_installed();
                pkg_status.textContent = t("index.uninstalledReload");
              } else {
                pkg_status.textContent = t("index.uninstallFailed", { reason: outcome.detail ?? t("index.unknownReason") });
              }
            })();
          });
          row.append(removeButton);
          installed_list.append(row);
        }
      };
      const localArchive = document.createElement("input");
      localArchive.type="file";
      localArchive.accept=".tar.gz,.tgz,application/gzip";
      localArchive.setAttribute("aria-label",t("index.select-local-typst-archive"));
      localArchive.setAttribute("data-local-typst-archive","1");
      const localInstall=document.createElement("button");
      localInstall.type="button";
      localInstall.className="b3-button b3-button--outline";
      localInstall.setAttribute("data-local-typst-install","1");
      localInstall.textContent=t("index.install-local-archive");
      let installing=false;
      const updateScope=()=>{targetDoc.disabled=installing||packageScope.value!=="document";};
      const approval=document.createElement("div");
      approval.hidden=true;
      const approvalText=document.createElement("p");
      approvalText.setAttribute("role","status");
      approvalText.setAttribute("style","white-space:pre-wrap;overflow-wrap:anywhere");
      const confirmDownload=document.createElement("button");
      confirmDownload.type="button";
      confirmDownload.className="b3-button b3-button--outline";
      confirmDownload.setAttribute("data-confirm-typst-download","1");
      confirmDownload.textContent=t("index.confirm-download-and-install");
      const cancelDownload=document.createElement("button");
      cancelDownload.type="button";
      cancelDownload.className="b3-button b3-button--outline";
      cancelDownload.setAttribute("data-cancel-typst-download","1");
      cancelDownload.textContent=t("index.cancel");
      approval.append(approvalText,confirmDownload,cancelDownload);
      const readSelection=()=>({name:(pkg_name.value??"").trim(),version:(pkg_version.value??"").trim(),sha256:(pkg_sha.value??"").trim(),
        url:(pkg_url.value??"").trim(),scope:packageScope.value,owner:packageScope.value==="document"?(targetDoc.value??"").trim():undefined});
      type Selection=ReturnType<typeof readSelection>;
      let pending:{selection:Selection;href:string}|null=null;
      const clearDownload=()=>{pending=null;approval.hidden=true;approvalText.textContent="";};
      const invalidateDownload=()=>{
        if(pending===null)return;
        clearDownload();
        pkg_status.textContent=t("index.download-details-changed-review-again");
      };
      for(const field of [pkg_name,pkg_version,pkg_url,pkg_sha,targetDoc])field.addEventListener("input",invalidateDownload);
      packageScope.addEventListener("change",()=>{updateScope();invalidateDownload();});
      const scopeError=({scope,owner}:Selection)=>scope!=="global"&&scope!=="document"
        ? t("index.select-an-installation-scope")
        : scope==="document"&&!isPackageDocumentId(owner)
          ? t("index.enter-a-valid-target-document-id") : null;
      const scopeLabelFor=(owner?:string)=>owner===undefined?t("index.scopeGlobal"):t("index.packageDocument", { id: owner });
      const startInstall=(selection:Selection,archive:{url:string}|{file:File})=>{
        if(installing||stopped)return;
        const issue=scopeError(selection);
        if(issue!==null){pkg_status.textContent=issue;return;}
        const {name,version,sha256,owner:documentId}=selection;
        const file="file" in archive?archive.file:undefined;
        const label=scopeLabelFor(documentId);
        const fields=[pkg_name,pkg_version,pkg_url,pkg_sha,packageScope,pkg_button,localArchive,localInstall];
        installing=true;
        for(const field of fields)field.disabled=true;
        updateScope();
        pkg_status.textContent=t("index.checkingInstalling", { label });
        void install_selected_package({name,version,sha256,...archive,
          ...(documentId===undefined?{}:{documentId,verifyTarget})}).then(result=>{
          if(stopped)return;
          if(result.ok){
            if(file!==undefined)localArchive.value="";
            render_installed();
            pkg_status.textContent=file!==undefined
              ? t("index.localPackageRegistered", { label })
              : t("index.installedReload", { label });
          }else pkg_status.textContent=t("index.installationFailed", { reason: result.detail ?? result.reason ?? t("common.writeUnconfirmed") });
        },()=>{if(!stopped)pkg_status.textContent=t("index.installation-not-confirmed");}).finally(()=>{
          installing=false;
          for(const field of fields)field.disabled=false;
          updateScope();
        });
      };
      pkg_button.addEventListener("click",()=>{
        if(installing||stopped)return;
        clearDownload();
        const selection=readSelection();
        const issue=scopeError(selection)??validatePackageSpec({namespace:"preview",name:selection.name,version:selection.version});
        if(issue!==null){pkg_status.textContent=issue;return;}
        if(!/^[a-f0-9]{64}$/i.test(selection.sha256)){
          pkg_status.textContent=t("index.enter-the-pinned-sha-256");return;
        }
        let url:URL;
        try{if(selection.url==="")throw Error();url=new URL(selection.url,location.href);}
        catch{pkg_status.textContent=t("index.enter-a-valid-archive-url");return;}
        if(url.username||url.password||url.hash||!(url.protocol==="https:"||(url.protocol==="http:"&&url.origin===location.origin))){
          pkg_status.textContent=t("index.use-https-without-url-credentials-or-fragments");return;
        }
        pending={selection,href:url.href};
        pkg_status.textContent=t("index.no-download-started");
        approval.hidden=false;
        approvalText.textContent=t("index.confirmDownloadPrompt", { url: url.href, spec: `@preview/${selection.name}:${selection.version}`, scope: scopeLabelFor(selection.owner), sha256: selection.sha256.toLowerCase() });
      });
      cancelDownload.addEventListener("click",()=>{
        if(pending===null)return;
        clearDownload();
        pkg_status.textContent=t("index.cancelled-no-download-started");
      });
      confirmDownload.addEventListener("click",()=>{
        const proposal=pending;
        if(proposal===null||installing||stopped)return;
        if(JSON.stringify(proposal.selection)!==JSON.stringify(readSelection())){invalidateDownload();return;}
        clearDownload();
        startInstall(proposal.selection,{url:proposal.href});
      });
      localInstall.addEventListener("click",()=>{
        if(installing||stopped)return;
        clearDownload();
        const file=localArchive.files?.[0];
        if(!file){pkg_status.textContent=t("index.select-an-archive-first");return;}
        startInstall(readSelection(),{file});
      });
      pkg_box.append(pkg_name,pkg_version,pkg_url,pkg_sha,scopeLabel,targetDoc,pkg_button,localArchive,localInstall,pkg_status,installed_list,approval);
      render_installed();
      add_setting_item("resources", {
        title: t("index.setting.packageInstall.title"),
        description: t("index.setting.packageInstall.description"),
        actionElement: pkg_box,
      });

      for (const item of buildExportSettingsItems(document, exportSettingsDraft)) {
        add_setting_item("export", { title: item.title, description: item.description, actionElement: item.element });
      }
      for (const item of buildAssetSettingsItems(document, assetSettingsDraft)) {
        add_setting_item("resources", { title: item.title, description: item.description, actionElement: item.element });
      }
      void refresh_history_usage(true);
      for (const item of buildHistorySettingsItems(document, historySettingsDraft, {
        openBrowser: open_history_browser,
        clearAll: history_ui_port.clearAll,
        stats: () => history_usage,
      })) {
        add_setting_item("history", { title: item.title, description: item.description, actionElement: item.element });
      }
      this.setting = setting;
    } catch (e) {
      console.warn("[typst] 设置面板创建失败", e);
    }
    const sync_typst_math_flag_of_protyle = (p: any) =>
      sync_typst_math_flag(p?.wysiwyg?.element);

    // 解析节点应由 Typst 渲染的内容；不适用时返回 null。
    // 优先级：\traw{} > \t{} > 文档属性 > 文档头标记 > 全局档位。
    // context 只有 element 等旧字段时退回 closest(".protyle-wysiwyg") 判定。
    const read_element_source = (
      element: HTMLElement,
      context?: MathRenderContext | null,
    ): string => {
      const attribute = element.getAttribute("data-content");
      if (attribute !== null) {
        return attribute;
      }
      if (typeof context?.source === "string") {
        return context.source;
      }
      if (typeof context?.mathContent === "string") {
        return context.mathContent;
      }
      return "";
    };

    const is_extended_context = (
      context: MathRenderContext | null | undefined,
    ): boolean =>
      context !== null &&
      context !== undefined &&
      (typeof context.docMode === "string" ||
        typeof context.surface === "string" ||
        (context.docAttributes !== null &&
          context.docAttributes !== undefined &&
          typeof context.docAttributes === "object"));

    const resolve_typst = (
      element: HTMLElement,
      context?: MathRenderContext | null,
    ): ResolvedTypstSource | null => {
      const raw_content = read_element_source(element, context);
      // 编辑中按 Shift+Enter 会把换行留在 `\t{...}` 之后；识别包装时忽略尾部空白，
      // 否则关闭编辑器后公式会突然不再被认领。
      const wrapped_content = raw_content.trimEnd();
      if (wrapped_content.startsWith("\\traw{") && wrapped_content.endsWith("}")) {
        return {
          raw: true,
          content: decode(wrapped_content.slice(6, -1)),
          decision: "raw-prefix",
          explicit: true,
        };
      }
      if (wrapped_content.startsWith("\\t{") && wrapped_content.endsWith("}")) {
        return {
          raw: false,
          content: decode(wrapped_content.slice(3, -1)),
          decision: "t-prefix",
          explicit: true,
        };
      }
      // 单公式覆盖（ADR 方案 B）优先于一切文档级判定：真机验证块属性会镜像到数学块元素上。
      const block_override = readBlockOverride({
        [documentModeAttributes.typst]: element.getAttribute(documentModeAttributes.typst),
        [documentModeAttributes.katex]: element.getAttribute(documentModeAttributes.katex),
      });
      if (block_override.override === "katex") {
        return null;
      }
      if (block_override.override === "typst") {
        return {
          raw: false,
          content: decode(raw_content),
          decision: "block-attribute",
          explicit: true,
        };
      }
      // 查询嵌入投影不能继承外层编辑器的属性、头部标记或预设。只有宿主
      // 提供匹配来源的 preview 上下文才读其 IAL，否则退到全局档位。
      const embed = queryEmbedResultOf(element);
      const use_context_attributes = embed === null || queryEmbedSourceRoot(embed, context) !== null;
      const attribute_engine = use_context_attributes ? docEngineFromAttributes(context?.docAttributes) : null;
      if (attribute_engine === "katex") {
        return null;
      }
      if (attribute_engine === "typst") {
        return {
          raw: false,
          content: decode(raw_content),
          decision: "doc-attribute",
          explicit: true,
        };
      }
      const wysiwyg = element.closest(".protyle-wysiwyg") as HTMLElement | null;
      if (embed === null && wysiwyg !== null) {
        const decision = document_engine_decision(wysiwyg);
        if (decision.engine === "katex") {
          return null;
        }
        return {
          raw: false,
          content: decode(raw_content),
          decision: decision.decision,
          explicit: explicitDecisions.has(decision.decision),
        };
      }
      if (embed !== null || is_extended_context(context)) {
        if (render_mode === "typst-first") {
          return {
            raw: false,
            content: decode(raw_content),
            decision: "global-default",
            explicit: false,
          };
        }
        return null;
      }
      return null;
    };

    const native_preview_content = (element: HTMLElement, context?: MathRenderContext | null) => {
      if (element.ownerDocument !== document) return null;
      const content = nativePreviewContentOf(element, context);
      const owner = content?.parentElement?.parentElement;
      return owner && !retired_native_preview_owners.has(owner) ? content : null;
    };

    // B9 remains fail-closed for typography except the host's live native preview.
    const is_unclaimable_surface = (
      element: HTMLElement,
      context?: MathRenderContext | null,
    ): boolean =>
      resolveRenderSurface(context ?? null, element) === "ai-message" ||
      (hasAssistantTypographyAncestor(element) && native_preview_content(element, context) === null);

    const remember_native_preview = (context: MathRenderContext, content: HTMLElement): void => {
      const element = context.element;
      const pane = content.parentElement!;
      const owner = pane.parentElement!;
      const claim: NativePreviewClaim = {
        context, owner,
        current: () => content.parentElement === pane && pane.parentElement === owner &&
          native_preview_content(element, context) === content,
      };
      native_preview_contexts.set(context, claim);
      native_preview_claims.set(element, claim);
      if (native_preview_prune_pending.has(owner)) return;
      native_preview_prune_pending.add(owner);
      void Promise.resolve().then(() => {
        native_preview_prune_pending.delete(owner);
        if (stopped) return;
        for (const [target, known] of native_preview_claims) {
          if (known.owner === owner && !known.current()) release_claim(target, { removeHostClaim: true });
        }
      });
    };

    /** 公式提交后的焦点移动（#3）：优先宿主公开 API，失败时回到当前块末尾，绝不猜 DOM。 */
    const next_block_of = (block: HTMLElement): HTMLElement | null => {
      let node: Element | null = block.nextElementSibling;
      while (node !== null) {
        if (typeof (node as HTMLElement).getAttribute === "function" &&
            typeof (node as HTMLElement).getAttribute("data-node-id") === "string") {
          return node as HTMLElement;
        }
        node = node.nextElementSibling;
      }
      return null;
    };
    /** 用宿主面板自带的“在后面插入”按钮新建空块（走宿主自己的 insertEmptyBlock）。 */
    const host_insert_line_after = (protyle: any, block: HTMLElement): boolean => {
      try {
        const panel = protyle?.toolbar?.subElement as HTMLElement | null | undefined;
        const button = panel?.querySelector?.('[data-type="after"]') as HTMLElement | null | undefined;
        if (!button || button.classList?.contains?.("fn__none")) return false;
        const before = next_block_of(block);
        button.click();
        const after = next_block_of(block);
        return after !== null && after !== before;
      } catch {
        return false;
      }
    };
    /** 面板不可用（如移动端）时退回 Protyle 公开的 insert；失败不改 DOM。 */
    const host_insert_line_via_api = (protyle: any, block: HTMLElement): boolean => {
      try {
        const instance = typeof protyle?.getInstance === "function" ? protyle.getInstance() : protyle;
        if (typeof instance?.insert !== "function") return false;
        if (typeof instance?.focusBlock === "function") instance.focusBlock(block, false);
        const before = next_block_of(block);
        instance.insert("<p></p>", true);
        const after = next_block_of(block);
        return after !== null && after !== before;
      } catch {
        return false;
      }
    };
    const move_after_formula_finish = (
      renderElement: HTMLElement,
      target: NativeMathEditorEnterTarget,
    ): boolean => {
      if (stopped) return false;
      const root = renderElement.closest(".protyle-wysiwyg") as HTMLElement | null;
      const protyle = (root === null ? null : protyle_roots.get(root)) as any;
      if (protyle === null || protyle === undefined) return false;
      const block = renderElement.closest("[data-node-id]") as HTMLElement | null;
      if (block === null) return false;
      const instance = typeof protyle.getInstance === "function" ? protyle.getInstance() : protyle;
      const focus_block = (element: HTMLElement, toStart: boolean): boolean => {
        try {
          if (typeof instance?.focusBlock !== "function") return false;
          return instance.focusBlock(element, toStart) !== false;
        } catch {
          return false;
        }
      };
      if (target !== "newLine") {
        const next = next_block_of(block);
        if (next !== null && focus_block(next, target === "nextLineStart")) return true;
      }
      if (host_insert_line_after(protyle, block)) return true;
      if (host_insert_line_via_api(protyle, block)) return true;
      // 最后兜底：把光标放回当前块末尾，至少不丢焦点，也不伪造新块。
      return focus_block(block, false);
    };

    const historyMotion = panelPopupMotion("typst-history");
    let native_history_close: ((immediate?: boolean) => void) | null = null;
    type NativeHistoryCheckpoint = Parameters<NonNullable<Parameters<typeof createFormulaHistoryPanel>[1]["onApply"]>>[0];
    // A new formula has no capture identity until SiYuan commits its first source.
    const historyKey = (element: HTMLElement) => {
      try {
        return sessionKey(readFormulaCapture(element, document, { docId: mode_document_id(element) }));
      } catch { return undefined; }
    };
    const open_native_history = (renderElement: HTMLElement, mount: Element, toggle: HTMLElement): void => {
      if (native_history_close !== null) {
        native_history_close();
        return;
      }
      const display = math_display_of(renderElement);
      const parent = renderElement.closest<HTMLElement>("[data-node-id]");
      const id = display === "inline" ? (parent?.getAttribute("data-node-id") ?? "") : (renderElement.getAttribute("data-node-id") ?? "");
      if (id.length === 0) {
        showMessage(t("index.formulaBlockMissing"), 6000);
        return;
      }
      const siblings = display === "inline"
        ? Array.from(parent?.querySelectorAll<HTMLElement>(inline_selector) ?? []).filter((node) => node.closest("[data-node-id]") === parent)
        : [];
      const slot = display === "inline" ? siblings.indexOf(renderElement) : null;
      if (display === "inline" && slot !== null && slot < 0) return;
      const docId = mode_document_id(renderElement) ?? parent?.closest<HTMLElement>(".protyle")?.getAttribute("data-doc-id") ??
        parent?.closest<HTMLElement>(".protyle")?.getAttribute("data-node-id") ?? "";
      if (docId.length === 0) {
        showMessage(t("index.historyDocumentNotReady"), 5000);
        return;
      }
      const textareaElement = mount.querySelector("textarea") as HTMLTextAreaElement | null;
      if (textareaElement === null) return;
      const textareaInput: HTMLTextAreaElement = textareaElement;

      const panel = createFormulaHistoryPanel(document as unknown as Parameters<typeof createFormulaHistoryPanel>[0], {
        port: history_ui_port,
        session: sessions.get(textareaInput),
        filter: { docId, blockId: id, display, slot } as const,
        onClose: () => placement.close(),
        onApply: (checkpoint: NativeHistoryCheckpoint) => applyNativeCheckpoint(checkpoint),
      });
      const popup = document.createElement("div");
      popup.setAttribute("data-typst-native-history-popup", "1");
      popup.setAttribute("aria-label", t("historyUi.title"));
      const content = panel.element as HTMLElement;
      content.setAttribute("role", "group");
      popup.append(content);
      const header = content.querySelector<HTMLElement>("[data-history-header]")!;
      let closed = false;
      const placement = mountToolPopup(popup, header, "history", historyMotion,
        { panel: mount, toggle, box: textareaInput }, () => {
          closed = true;
          native_history_close = null;
        }, panel.dispose);
      native_history_close = placement.close;
      popup.focus({ preventScroll: true });

      function applyNativeCheckpoint(checkpoint: NativeHistoryCheckpoint): void {
        if (closed || textareaInput.disabled || textareaInput.readOnly || !textareaInput.isConnected) return;
        if (display === "inline") {
          const target = readFormulaCapture(renderElement, document);
          if (!target || target.slot !== checkpoint.slot || target.blockId !== checkpoint.blockId ||
              target.docId !== checkpoint.docId || target.context.inlineSiblings === undefined ||
              target.context.inlineSiblings !== checkpoint.context.inlineSiblings) {
            showMessage(t("historyUi.inlineUnverified"), 5000);
            return;
          }
        }
        sessions.get(textareaInput)?.fill(checkpoint.source);
        placement.close();
      }
      void panel.refresh().finally(placement.refresh);
    };
    const formulaSave = createNativeMathSave(
      () => editor_settings_store.get().autoSaveEnabled,
      (error) => {
        console.warn("[typst] 公式保存失败", error);
        if (stopped) return;
        const reason = error instanceof Error ? error.message : "";
        const key = error instanceof DetachedFormulaError ? "index.formulaBlockReplaced"
          : reason === "Missing formula commit callback" ? "notice.saveCallback"
          : reason === "Host rejected formula save" ? "notice.saveRejected"
          : "index.formulaSaveFailed";
        showMessage(t(key), 5000, "error");
      },
    );
    const editorDialect = (renderElement: HTMLElement, source: string) => {
      if (
        source.startsWith("\\t{") ||
        source.startsWith("\\traw{")
      ) {
        return "typst";
      }
      const { override } = readBlockOverride({
        [documentModeAttributes.typst]: renderElement.getAttribute(documentModeAttributes.typst),
        [documentModeAttributes.katex]: renderElement.getAttribute(documentModeAttributes.katex),
      });
      if (override) return override;
      const root = renderElement.closest(".protyle-wysiwyg") as HTMLElement | null;
      return is_typst_doc_root(root) ? "typst" : "katex";
    };
    const native_editor = createNativeMathEditorEnhancer({
      hover: element => ({
        bindTracker: (...args) => tracker?.bind(element, ...args),
        probe: (body, raw, signal) => probe_expression(element, body, raw, signal),
        mathml: body => {
          const light = light_outputs.get(element);
          if (!light) return null;
          const output = light_math_backend.render(body, { displayMode: light.display === "block" });
          if (output.kind !== "rendered") return null;
          const mounted = mountLightMathMl(element.ownerDocument.createElement("div"), output.markup);
          return mounted.kind === "mounted" ? mounted.math : null;
        },
        get previewHost() {
          return renderPreviewRootOf(element, math_display_of(element)) ?? element;
        },
        preview: source => {
          const output = renderPreviewOutputOf(element, math_display_of(element));
          if (!output || element.hasAttribute("data-typst-ghost")) return null;
          const light = light_outputs.get(element);
          const saved = light?.math === output ? light.content :
            output === last_good_outputs.get(element) ? last_good_sources.get(element) : null;
          // Match the decoded text used by resolve_typst, including alignment
          // markers. A native textarea also normalizes CRLF to LF.
          return saved != null && decode(saved).replace(/\r\n?/g, "\n").trim() === source.trim() ? output : null;
        },
      }),
      appearance: editorAppearance,
      assistance: {
        read: () => editor_settings,
        renderExample: async (element, source, dialect, signal) => {
          if (dialect === "typst") return probe_expression(element, source, false, signal);
          const renderer = await prepareNativeKatexExport(element.ownerDocument, readExportKatexSettings(window), signal);
          if (signal.aborted) return null;
          const template = element.ownerDocument.createElement("template");
          template.innerHTML = renderer.render(source, true).mathml;
          return template.content.querySelector("math");
        },
        preferred: word => usage.preferred(word),
        validate: (element, body, signal) => validate_native_draft(element, body, signal),
      },
      resolveDialect: context => editorDialect(context.renderElement, context.source),
      onSaveShortcut: formulaSave.save,
      onEditingChange: on_formula_editing_change,
      onSourceChange: (input) => {
        const { source, composing, renderElement } = input;
        if (!renderElement.isConnected) {
          formulaSave.cancel(input.textarea);
          return;
        }
        formulaSave.schedule(input);
        if (composing || source.trim().length === 0) return;
        try {
          const base = readFormulaCapture(renderElement, document);
          if (base !== null) history_capture.offer({ ...base, source });
        } catch {
          // 历史捕获是增强路径，绝不打断公式输入。
        }
      },
      // 缩进设定运行中可改：每次按键/布局都重新读取，不缓存旧值。
      indent: {
        options: () => {
          const value = editor_settings;
          return { mode: value.indentMode, width: value.indentWidth };
        },
        guides: () => editor_settings.indentGuides,
      },
      // #3：Enter 语义完全由设置决定；swap 时 Enter 与 Shift+Enter 互换。
      enter: {
        resolve: (shiftKey: boolean) => {
          const value = editor_settings_store.get();
          const flipped = shiftKey === value.swapEnterShiftEnter;
          const action = flipped
            ? value.enterAction
            : (value.enterAction === "finish" ? "newline" : "finish");
          return { action, target: value.enterTarget };
        },
        moveAfterFinish: (target, context) =>
          move_after_formula_finish(context.renderElement, target),
      },
      // #6：宿主面板 header 的“刷新”按钮文案改为“自动刷新”，不改点击行为。
      labels: () => ({ autoRefresh: t("editor.autoRefresh") }),
      // #7：接管面板“导出”按钮；单格式直出，多格式弹菜单，WebP 不支持时禁用。
      onPanelReady: (panel, renderElement) => {
        if (stopped) return null;
        const panelOpenedAt = typeof performance === "object" && typeof performance.now === "function" ? performance.now() : Date.now();
        if (typeof panel.animate === "function") {
          try {
            for (const animation of panel.getAnimations?.() ?? []) {
              if (animation.id === "typst-panel-close") animation.cancel();
            }
          } catch { /* ignore */ }
          try {
            if (motionDuration(1, panel.ownerDocument?.defaultView)) animatePanelIn(panel, "typst-panel-open");
          } catch { /* animation is enhancement */ }
        }
        const runExport = async (format: ExportFormat) => {
          const result = format === "svg"
            ? await download_export_svg(renderElement)
            : await download_export_png(renderElement, format === "webp" ? { mime: "image/webp" } : {});
          if (!result.ok) return { ok: false as const, reason: exportFailureDetail(result.reason) };
          if (export_settings_store.get().copyToClipboard) {
            if (result.blob === undefined || !(await copy_export_product(result.blob, format))) {
              showMessage(t("index.exportCopyFailed"), 5000);
            } else {
              showMessage(t("index.exportCopied"), 3000);
            }
          }
          return { ok: true as const };
        };
        const handle = installFormulaPanelExport({
          document,
          panel,
          resolveFormats: () => export_settings_store.get().formats,
          run: runExport,
          report: (message, kind) => {
            try { showMessage(message, kind === "error" ? 6000 : 4000); } catch { /* 提示失败可忽略 */ }
          },
        });
        const refreshButton = panel.querySelector('[data-type="refresh"]');
        let autoSaveButton: HTMLElement | null = null;
        let autoSaveSpace: HTMLElement | null = null;
        if (refreshButton instanceof HTMLElement && typeof refreshButton.cloneNode === "function") {
          autoSaveButton = refreshButton.cloneNode(false) as HTMLElement;
          autoSaveButton.removeAttribute("data-type");
          autoSaveButton.removeAttribute("data-tooltip");
          autoSaveButton.setAttribute("type", "button");
          autoSaveButton.setAttribute("data-typst-native-autosave", "1");
          autoSaveButton.setAttribute("aria-label", t("editor.autoSave"));
          autoSaveButton.setAttribute("title", t("editor.autoSave"));
          autoSaveButton.classList.remove("block__icon--active");
          // 直接用思源自己的 iconSave 符号，尺寸/描边/配色由宿主工具栏 CSS 统一。
          autoSaveButton.innerHTML = '<svg aria-hidden="true"><use href="#iconSave" xlink:href="#iconSave"></use></svg>';
          const refreshToolbar = refreshButton.parentElement;
          if (refreshToolbar !== null) {
            refreshToolbar.insertBefore(autoSaveButton, refreshButton);
            autoSaveSpace = document.createElement("span");
            autoSaveSpace.setAttribute("class", "fn__space");
            refreshToolbar.insertBefore(autoSaveSpace, refreshButton);
          }
          const paintAutoSave = (): void => {
            if (autoSaveButton === null) return;
            autoSaveButton.classList.toggle("block__icon--active", editor_settings_store.get().autoSaveEnabled);
          };
          paintAutoSave();
          autoSaveButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            const next = !editor_settings_store.get().autoSaveEnabled;
            void editor_settings_store.update({ autoSaveEnabled: next }).then((result) => {
              if (result.ok) paintAutoSave();
            });
          });
        }
        const exportButton = panel.querySelector('[data-type="export"]');
        const toolbar = exportButton?.parentElement ?? null;
        // 克隆宿主工具栏按钮的尺寸/样式，但去掉 --show、b3-tooltips 等会改变宽度
        // 或让 tooltip 常驻的状态类；只保留 block__icon 这类基础图标类。
        const historyButton = exportButton instanceof HTMLElement && typeof exportButton.cloneNode === "function"
          ? exportButton.cloneNode(false) as HTMLElement
          : document.createElement("button");
        historyButton.removeAttribute("data-type");
        historyButton.removeAttribute("data-tooltip");
        historyButton.setAttribute("type", "button");
        const baseClasses = (exportButton?.getAttribute("class") ?? "")
          .split(/\s+/)
          .filter((token) => token.length > 0 && !token.startsWith("--") && !token.startsWith("b3-tooltips"));
        const hostClasses = baseClasses.length > 0 ? baseClasses.join(" ") : "block__icon block__icon--show";
        historyButton.setAttribute("class", `${hostClasses} b3-tooltips b3-tooltips__n`);
        historyButton.setAttribute("data-typst-native-history-toggle", "1");
        historyButton.setAttribute("title", t("historyUi.panelTitle"));
        historyButton.setAttribute("aria-label", t("historyUi.panelTitle"));
        historyButton.setAttribute("aria-haspopup", "dialog");
        historyButton.setAttribute("aria-pressed", "false");
        historyButton.setAttribute("aria-expanded", "false");
        historyButton.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block;margin:0;padding:0;fill:none!important;stroke:currentColor!important;"><path d="M3 12a9 9 0 1 0 3-6.7" style="fill:none!important;stroke:currentColor!important;"/><path d="M3 4v5h5" style="fill:none!important;stroke:currentColor!important;"/><path d="M12 7v5l3 2" style="fill:none!important;stroke:currentColor!important;"/></svg>';
        historyButton.addEventListener("click", () => open_native_history(renderElement, panel, historyButton));
        let historySpace: HTMLElement | null = null;
        if (toolbar !== null) {
          toolbar.insertBefore(historyButton, exportButton);
          // 宿主每个图标后都有一个 fn__space；历史按钮也必须有一个，才能保持等距。
          historySpace = document.createElement("span");
          historySpace.setAttribute("class", "fn__space");
          toolbar.insertBefore(historySpace, exportButton);
        } else panel.append(historyButton);

        const findControl = (selector: string, textPattern: RegExp): HTMLElement | null => {
          const direct = panel.querySelector(selector);
          if (direct instanceof HTMLElement) return direct;
          for (const button of Array.from(panel.querySelectorAll("button"))) {
            const label = `${button.getAttribute("title") ?? ""} ${button.getAttribute("aria-label") ?? ""} ${button.textContent ?? ""}`;
            if (textPattern.test(label)) return button;
          }
          return null;
        };
        const pinButton = findControl('[data-type="pin"]', /钉住|固定|pin/i);
        const closeButton = findControl('[data-type="close"]', /关闭|close/i);
        const exportControl = exportButton instanceof HTMLElement ? exportButton : findControl('[data-type="export"]', /导出|export/i);
        const labelRestores: Array<() => void> = [];
        const applyHoverHint = (button: HTMLElement | null, label: string, shortcut: string): void => {
          if (button === null) return;
          const title = button.getAttribute("title");
          const aria = button.getAttribute("aria-label");
          // SiYuan compares the pin's localized aria-label verbatim when
          // closing after insertion. Only own the title, never the pin state.
          button.setAttribute("title", shortcutHint(title ?? aria ?? label, shortcut));
          labelRestores.push(() => {
            if (title === null) button.removeAttribute("title"); else button.setAttribute("title", title);
          });
        };
        const settingsNow = () => editor_settings_store.get();
        const applyShortcutHints = (): void => {
          const current = settingsNow();
          applyHoverHint(exportControl, t("settings.editor.shortcut.exportImage"), current.shortcutExportImage);
          applyHoverHint(pinButton, t("settings.editor.shortcut.pin"), current.shortcutPin);
          applyHoverHint(closeButton, "关闭", current.shortcutClose);
        };
        applyShortcutHints();
        const panelTextarea = panel.querySelector("textarea");
        const initialKey = panelTextarea ? historyKey(renderElement) : undefined;
        const session = panelTextarea && sessions.mount(panelTextarea, initialKey);
        const panelTools = installFormulaPanelTools(panel, panelTextarea, historyButton, editorAppearance,
          equation_numbering_action(renderElement));

        const closeNativePanel = (): void => {
          if (closeButton !== null) {
            closeButton.click();
            return;
          }
          const textarea = panel.querySelector("textarea");
          if (textarea !== null) {
            try {
              textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
            } catch { /* host may reject synthetic events */ }
          }
        };
        const disposeCloseAnimation = closeButton && typeof panel.animate === "function"
          ? installPanelCloseAnimation(panel, closeButton) : null;
        const disposeType = panelTextarea && closeButton && installFormulaTypeSelect(
          panel, panelTextarea, math_display_of(renderElement), () => {
            const source = panelTextarea.value;
            const root = renderElement.closest(".protyle-wysiwyg");
            const protyle = root && protyle_roots.get(root);
            const failed = () => showMessage(t("editor.mathType.failed"), 5000, "error");
            if (!protyle || !renderElement.isConnected || !panel.contains(closeButton)) return failed();
            if (!source.trim()) return showMessage(t("editor.mathType.empty"), 3500);
            if (math_display_of(renderElement) === "block" && hasLineComment(source, editorDialect(renderElement, source)))
              return showMessage(t("editor.mathType.comments"), 5000);
            // The host commits the textarea on close. A delayed close after
            // replacing the block would write the draft to a detached node.
            disposeCloseAnimation?.();
            closeButton.click();
            if (!panel.classList.contains("fn__none") && panel.isConnected) return failed();
            void convertMathType(renderElement, source, settingsNow().joinParagraphsOnInline, protyle, host_math_render)
              .then(ok => { if (!ok) failed(); }, failed);
          });

        const onShortcutKeyDown = (event: KeyboardEvent): void => {
          if ((event.target as Element | null)?.matches?.("[data-typst-math-type]")) return;
          // A configured panel shortcut must never preempt the textarea's save handler.
          if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === "s" || event.key === "S")) return;
          if (panelTools.handleKeyDown(event)) return;
          const current = settingsNow();
          const action = matchesShortcut(event, current.shortcutExportImage) ? "export"
            : matchesShortcut(event, current.shortcutPin) ? "pin"
            : matchesShortcut(event, current.shortcutClose) ? "close" : null;
          if (action === null) return;
          event.preventDefault();
          event.stopPropagation();
          if (action === "export") {
            const exportSettings = export_settings_store.get();
            const preferred = exportSettings.formats.includes(exportSettings.preferredFormat)
              ? exportSettings.preferredFormat : exportSettings.formats[0];
            if (exportSettings.shortcutMode === "preferred" && preferred !== undefined) {
              void runExport(preferred).then((result) => {
                if (!result.ok) showMessage(t("index.exportFailed", { reason: result.reason }), 5000);
              }).catch(error => {
                if (!stopped) showMessage(t("index.exportFailed", { reason: exportFailureDetail(error) }), 5000, "error");
              });
            } else {
              exportControl?.click();
            }
          } else if (action === "pin") pinButton?.click();
          else closeNativePanel();
        };
        panel.addEventListener("keydown", onShortcutKeyDown as EventListener, true);
        const onOutsidePointer = (event: Event): void => {
          if (!settingsNow().blurCloseEnabled) return;
          // 首次打开时宿主仍在重排面板；同一拍里的 outside pointer 不能立刻关掉它。
          const now = typeof performance === "object" && typeof performance.now === "function" ? performance.now() : Date.now();
          if (now - panelOpenedAt < 250) return;
          const target = event.target;
          if (target instanceof Node) {
            if (panel.contains(target) || renderElement.contains(target)) return;
            // Tool popups are mounted under body, outside the editor.
            if (target instanceof Element && target.closest("[data-typst-tool-popup]") !== null) return;
          }
          closeNativePanel();
        };
        document.addEventListener("pointerdown", onOutsidePointer, true);
        return () => {
          disposeType?.();
          session?.dispose(initialKey ?? (renderElement.isConnected ? historyKey(renderElement) : undefined));
          panelTools.dispose();
          for (const restore of labelRestores) restore();
          handle.dispose();
          historyButton.classList.remove("block__icon--active");
          historyButton.remove();
          historySpace?.remove();
          autoSaveButton?.remove();
          autoSaveSpace?.remove();
          if (panelTextarea) formulaSave.cancel(panelTextarea);
          panel.removeEventListener("keydown", onShortcutKeyDown as EventListener, true);
          try { disposeCloseAnimation?.(); } catch { /* 宿主可能已销毁动画 */ }
          document.removeEventListener("pointerdown", onOutsidePointer, true);
          native_history_close?.(true);
          historyMotion.reset();
          numberingMotion.reset();
        };
      },
      onNotice: (reason) => {
        if (stopped) {
          return;
        }
        if (reason === "block-replaced") {
          showMessage(t("index.formulaBlockReplaced"), 9000, "error");
        } else if (reason === "highlight-plain") {
          showMessage(t("index.longFormulaPlain"), 4000);
        } else if (reason === "dialect-fallback") {
          showMessage(t("index.dialectFallback"), 5000, "error");
        } else {
          showMessage(editorActionNotice(reason), 5000, "error");
        }
      },
    });
    const editor_warnings = (element: HTMLElement, body: string, warnings: readonly CompileDiagnostic[], context: UserSourceContext) => {
      const located = warnings.map(item => locateCompileDiagnostic(item, context));
      native_editor.diagnostics?.(element, body, located);
      return located;
    };
    const on_native_editor_open = (event: CustomEvent) => {
      if (!stopped) {
        // 恢复的页签可能早于插件加载，未收到 loaded-protyle-static。
        attach_observer(event.detail?.protyle);
        native_editor.enhance(event.detail);
      }
    };
    // 移动端编辑面板由思源定位、聚焦、提交与复原光标；插件不改写宿主 textarea。
    if (!mobile_frontend) this.eventBus.on("open-noneditableblock", on_native_editor_open);
    stop_native_editor = () => {
      try {
        if (!mobile_frontend) this.eventBus.off("open-noneditableblock", on_native_editor_open);
      } finally {
        native_editor.dispose();
      }
    };
    // 桌面快捷建式与符号回退绑定桌面浮窗；移动端留给原生工具栏和输入法。
    if (!mobile_frontend) try {
      const editor_input = installEditorInput(document, {
        settings: () => {
          const value = editor_settings_store.get();
          return { autoInlineMath: value.autoInlineMath, restoreSymbols: value.restoreSymbols };
        },
        protyleOf: (root: Element) => protyle_roots.get(root) ?? null,
        hostEvents: {
          onEditorOpen: (listener: (detail: unknown) => void) => {
            const handler = (event: any) => listener(event?.detail);
            this.eventBus.on("open-noneditableblock", handler);
            return () => this.eventBus.off("open-noneditableblock", handler);
          },
        },
      });
      stop_editor_input = () => editor_input.dispose();
    } catch (error) {
      console.warn("[typst] 公式输入快捷建式初始化失败:", error);
    }

    const finalizeBlockPresentation = (
      element: HTMLElement,
      shadowRoot: ShadowRoot,
      raw: boolean,
    ) =>
      presentBlockMath(element, shadowRoot, {
        raw,
        onWarning: (warning) => {
          console.warn(
            "[typst] 块公式视口测量未完成，保留原始尺寸:",
            warning.state,
            warning.reason,
          );
        },
      });

    const render_gate = new RenderRequestGate<RenderAttempt>((target) => {
      const element = target as HTMLElement;
      if (stopped) {
        return null;
      }
      const active = active_render_keys.get(element);
      if (active?.isProjectionCurrent !== undefined) {
        if (!active.isProjectionCurrent()) return null;
      } else if (!element.isConnected) {
        if (active === undefined || !active.allowDetached) {
          return null;
        }
      } else if (active === undefined || !active.allowDetached) {
        const root = element.closest(".protyle-wysiwyg");
        if (root === null || !root.isConnected) {
          return null;
        }
      }
      if (active !== undefined) {
        return active.isScanCurrent?.() === false ? null : active.key;
      }
      const resolved = resolve_typst(element);
      if (!resolved) {
        return null;
      }
      const display = math_display_of(element);
      return scopedRenderKey(createRenderKey(
        display,
        resolved.raw,
        resolved.content,
        resolved.decision,
        render_key_presentation(element),
      ),package_route_of(element));
    });

    const block_shadow_root_of = (element: HTMLElement): ShadowRoot | null =>
      renderPreviewRootOf(element, "block");

    const inline_shadow_root_of = (element: HTMLElement): ShadowRoot | null =>
      renderPreviewRootOf(element, "inline");

    /**
     * 编辑中宿主把公式重绘成 KaTeX 时，只临时把上次成功的 SVG 挂回，避免一帧空白；
     * 真正的新编译由后续 scan 继续执行，成功立即覆盖、失败交给 ghost/诊断。
     */
    /**
     * 编辑中/宿主重绘后从 LRU 挂回 SVG 时，缓存里可能还是只给 outline_glyph
     * 上色的旧样式（--glyph_fill 未映射）；这里和正常呈现路径一样先做主题映射，
     * 否则宿主没有 --glyph_fill 时整条公式会透明消失。
     */
    const mount_cached_svg_with_theme = (shadow: ShadowRoot, cached: string): SVGSVGElement => {
      const svg = mountSanitizedSvg(shadow, cached);
      try {
        applyBlockPresentationTheme(svg as unknown as Parameters<typeof applyBlockPresentationTheme>[0]);
      } catch {
        // 主题映射失败时保留缓存内容，不能因增强路径吞掉公式。
      }
      return svg;
    };
    const restore_editing_preview = (element: HTMLElement, display: "block" | "inline"): void => {
      if (!mounted_package_scope_current(element) || !claimed_elements.has(element) || !is_formula_editing(element)) return;
      if (renderPreviewOutputOf(element, display) !== null) return;
      const key = last_good_keys.get(element) ?? previous_render_keys.get(element) ??
        element.getAttribute("data-render-typst");
      const cached = key === null ? undefined : lru_cache.get(key);
      const shadow = ensureEditingPreview(element, display);
      if (shadow === null) return;
      if (cached !== undefined) {
        try {
          last_good_outputs.set(element, mount_cached_svg_with_theme(shadow, cached));
          return;
        } catch {
          // 缓存损坏时交给宿主内容，下一次关闭编辑器再完整重渲。
        }
      }
      const content = element.getAttribute("data-content") ?? "";
      const inner = content.trim().replace(/^\\t(raw)?\{/, "").replace(/\}$/, "").trim();
      if (inner.length === 0) {
        presentEmptyFormula(shadow, display, { hint: empty_formula_hint() });
      }
    };

    /** 「余辉」只在确有上一次成功 SVG 时成立；占位/诊断面板不算 last-good。 */
    const has_last_good_svg = (element: HTMLElement, display: "block" | "inline"): boolean => {
      const shadow = display === "block" ? block_shadow_root_of(element) : inline_shadow_root_of(element);
      const first = shadow?.firstElementChild;
      return first !== null && first !== undefined && first.tagName.toLowerCase() === "svg";
    };

    const has_cached_last_good = (element: HTMLElement): boolean => {
      const key = last_good_keys.get(element);
      return key !== undefined && lru_cache.get(key) !== undefined;
    };
    type PreserveEmptyResult = "ghost" | "placeholder" | "unavailable";
    /**
     * 空输出时优先保留**可见的** last-good；宿主重绘已把它移除时，从缓存用
     * last_good/previous key 重新挂回。缓存也没有时显示空占位，绝不留下空 shadow。
     */
    const preserve_last_good_or_empty = (
      element: HTMLElement,
      display: "block" | "inline",
    ): PreserveEmptyResult => {
      if (!mounted_package_scope_current(element)) return "unavailable";
      const shadow = ensureEditingPreview(element, display);
      if (shadow === null) return "unavailable";
      if (has_last_good_svg(element, display)) {
        markGhost(element);
        return "ghost";
      }
      const key = last_good_keys.get(element) ?? previous_render_keys.get(element);
      const cached = key === undefined ? undefined : lru_cache.get(key);
      if (cached !== undefined) {
        try {
          mount_cached_svg_with_theme(shadow, cached);
          markGhost(element);
          return "ghost";
        } catch {
          // 缓存损坏：退化为占位，而不是空白。
        }
      }
      element.removeAttribute("data-typst-ghost");
      presentEmptyFormula(shadow, display, { hint: empty_formula_hint() });
      return "placeholder";
    };

    const observed_formula_errors = new WeakMap<HTMLElement,{panel:Element;source:string;documentId:string;diagnostic:ObservedFormulaDiagnostic}>();
    const remember_formula_error = (element:HTMLElement,shadow:ShadowRoot,source:string|null,documentId:string|null,outcome:CompileOutcome) => {
      const panel=Array.from(shadow.querySelectorAll('[data-typst-diagnostic]')).pop() ?? null;
      const diagnostic=summarizeFormulaCompileError(outcome);
      const panelValue=panel?.getAttribute('data-typst-diagnostic');
      // 行内公式的失败只在 shadow 里留行内标记（inline-error），不能要求块级
      // compile-error 面板，否则公式索引/草稿入口会漏掉行内错误。
      if ((panelValue==='compile-error'||panelValue==='inline-error') && panel!==null && source!==null &&
          element.getAttribute('data-content')===source && documentId!==null && diagnostic) {
        observed_formula_errors.set(element,{panel,source,documentId,diagnostic});
      } else observed_formula_errors.delete(element);
    };

    const prepareExistingPreview = (shadowRoot: ShadowRoot): void => {
      secureExistingSvg(shadowRoot);
      const existing = shadowRoot.firstElementChild;
      if (existing !== null && existing.tagName.toLowerCase() === "svg") {
        applyBlockPresentationTheme(existing as unknown as SVGSVGElement);
      }
    };

    const infrastructureOutcome = (error: unknown): CompileOutcome => ({
      status: "infrastructure-error",
      result: null,
      diagnostics: [],
      diagnosticCount: 0,
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      reason: null,
      message:
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : "unknown rendering infrastructure error",
    });

    /** 空公式占位提示：语言随宿主，由 i18n 字典统一。 */
    const empty_formula_hint = (): string => t("emptyFormula.hint");
    const empty_output_warned = new WeakMap<HTMLElement, string>();
    const presentInfrastructureFailure = (
      element: HTMLElement,
      shadowRoot: ShadowRoot | null,
      error: unknown,
      display: "block" | "inline" = "block",
    ) => {
      if (shadowRoot !== null) {
        presentCompileDiagnostic(shadowRoot, infrastructureOutcome(error), { display });
      }
      element.removeAttribute("data-render-typst");
      element.removeAttribute(blockPresentationStateAttribute);
    };

    const inline_svg_root_of = (shadowRoot: ShadowRoot): SVGSVGElement => {
      const svgElem = shadowRoot.firstElementChild;
      if (svgElem === null || svgElem.tagName.toLowerCase() !== "svg") {
        throw new SvgPresentationError("invalid-root", "inline presentation requires an svg root");
      }
      return svgElem as unknown as SVGSVGElement;
    };

    const present_inline_svg_theme = (shadowRoot: ShadowRoot): SVGSVGElement => {
      const svgElem = inline_svg_root_of(shadowRoot);
      applyBlockPresentationTheme(svgElem);
      return svgElem;
    };

    const apply_inline_svg_size = (
      svgElem: SVGSVGElement,
      raw: boolean,
      baselinePosition: number | null,
    ): void => {
      const width = Number.parseFloat(svgElem.getAttribute("data-width") ?? "");
      const height = Number.parseFloat(svgElem.getAttribute("data-height") ?? "");
      if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
        throw new SvgPresentationError(
          "invalid-geometry",
          "inline svg data-width/data-height must be finite positive numbers",
        );
      }
      if (raw) {
        svgElem.setAttribute("width", `${width / blockPresentationUnitsPerEm}em`);
        svgElem.setAttribute("height", `${height / blockPresentationUnitsPerEm}em`);
        return;
      }
      if (baselinePosition === null || !Number.isFinite(baselinePosition)) {
        throw new SvgPresentationError(
          "invalid-geometry",
          "inline baseline query must produce a finite number",
        );
      }
      const shiftEm = (height - baselinePosition) / blockPresentationUnitsPerEm;
      svgElem.setAttribute("style", `vertical-align: -${shiftEm}em;`);
      svgElem.setAttribute("width", `${width / blockPresentationUnitsPerEm}em`);
      svgElem.setAttribute("height", `${height / blockPresentationUnitsPerEm}em`);
    };

    // 主题替换（applyBlockPresentationTheme）已在序列化前完成：缓存保存的是仍引用
    // 宿主主题 CSS 变量的已呈现 SVG。命中时再次 apply 是幂等的，浅色/深色切换不需要
    // 逐条失效；只有映射策略（RENDER_THEME）变化才会换键，避免缓存前后语义分叉。
    const cache_presented_svg = (render_key: string, svgElem: SVGSVGElement, warnings: readonly CompileDiagnostic[] = []): void => {
      try {
        lru_cache.set(render_key, serializePresentedSvg(svgElem));
        cache_warnings(render_key, warnings);
      } catch (error) {
        console.warn("[typst] SVG 缓存序列化失败，跳过缓存:", error);
      }
    };

    const forget_active_render_key = (
      element: HTMLElement,
      render_key: string | null = null,
    ): void => {
      const active = active_render_keys.get(element);
      if (active === undefined) {
        return;
      }
      if (render_key === null || active.key === render_key) {
        active_render_keys.delete(element);
      }
    };

    /**
     * 清理一次未提交成功的认领。render_key 非空时只清自己那一代：
     * 同元素被新的 render 请求取代后，旧请求不能把新请求的输出一起抹掉。
     */
    const cleanup_claim_output = (
      element: HTMLElement,
      display: "block" | "inline",
      render_key: string | null,
      request?: RenderRequest,
    ): void => {
      if (request !== undefined && active_render_requests.get(element) !== request) {
        // 更新的 run 已经接管；旧 run 只退出，不回滚新输出。
        return;
      }
      if (request !== undefined && active_render_keys.get(element)?.isScanCurrent?.() === false &&
          element.isConnected && !is_retired_scan_root(scan_root_of(element)) && !stopped) {
        // A queued successor owns recovery. Keep any last-good output until it gets a slot.
        return;
      }
      const marker = element.getAttribute("data-render-typst");
      if (render_key !== null && marker !== null && marker !== render_key) {
        claimed_elements.delete(element);
        registry_claims.delete(element);
        return;
      }
      forget_light_output(element);
      clearRenderPreview(element, display);
      if (display === "block") {
        clearBlockPresentation(element);
      }
      clearGhost(element);
      element.removeAttribute("data-render-typst");
      element.removeAttribute(blockPresentationStateAttribute);
      element.removeAttribute(KATEX_FALLBACK_ATTR);
      claimed_elements.delete(element);
      registry_claims.delete(element);
      // Resource snapshots refine the presentation key, not the gate's active key.
      forget_active_render_key(element, request?.key ?? render_key);
      if (request !== undefined && active_render_requests.get(element) === request) {
        active_render_requests.delete(element);
      }
    };

    // maxWidth 是宿主提示，不是 KaTeX fitMathWidth 的等价物：块级导出让 SVG 自行限宽。
    const apply_export_width_hint = (svgElem: SVGSVGElement): void => {
      const style = svgElem.getAttribute("style") ?? "";
      if (/(^|;)\s*max-width\s*:/.test(style)) {
        return;
      }
      const separator = style === "" || style.endsWith(";") ? "" : ";";
      svgElem.setAttribute("style", `${style}${separator}max-width:100%;height:auto;`);
    };

    const notify_global_fallback_once = (element: HTMLElement): void => {
      // 新建公式第一下输入/空源会先被判定为 KaTeX；这不是用户要的“文档回退”，
      // 在编辑器内或空源时不弹全局提示，避免刚打一个字就出现“按 KaTeX 渲染”。
      if (is_formula_editing(element) || (element.getAttribute("data-content") ?? "").trim().length === 0) {
        return;
      }
      const document_root =
        (element.closest(".protyle-wysiwyg") as HTMLElement | null) ?? element;
      if (fallback_notice_roots.has(document_root)) {
        return;
      }
      fallback_notice_roots.add(document_root);
      try {
        showMessage(t("index.renderedByKatex"), 3000);
      } catch (error) {
        console.warn("[typst] 回退提示发送失败:", error);
      }
    };

    const mark_katex_fallback = (element: HTMLElement): void => {
      if (stopped) {
        return;
      }
      element.setAttribute(KATEX_FALLBACK_ATTR, "1");
      // 豁免节点也要进入释放流程：卸载/档位切换时清掉属性，避免残留。
      claimed_elements.add(element);
      remember_claim_scope(element);
    };

    const expose_block_katex_override = (element: HTMLElement): void => {
      if (is_block_math_element(element) && isAttributeEnabled(element.getAttribute(documentModeAttributes.katex)) &&
          is_typst_doc_root(element.closest<HTMLElement>(".protyle-wysiwyg"))) mark_katex_fallback(element);
    };

    const request_katex_fallback = (
      element: HTMLElement,
      render_key: string,
    ): void => {
      if (stopped) {
        // 卸载后在途编译的收尾不再打标、排队或触发宿主恢复；卸载自身的
        // KaTeX 恢复由 release_claim 的 rerender 分支负责。
        return;
      }
      katex_fallback_keys.set(element, render_key);
      // 抵消 data-typst-math 的隐藏规则；宿主随后写进来的 KaTeX 子树才能显示。
      mark_katex_fallback(element);
      notify_global_fallback_once(element);
      if (!active_registry_renders.has(element)) {
        host_math_render(element);
      }
    };

    const schedule_registry_retry = (element: HTMLElement): void => {
      try {
        const wysiwyg = element.closest(".protyle-wysiwyg") as HTMLElement | null;
        if (
          stopped ||
          wysiwyg === null ||
          is_retired_scan_root(wysiwyg) ||
          wysiwyg.getAttribute("data-typst-retry") === "1"
        ) {
          return;
        }
        wysiwyg.setAttribute("data-typst-retry", "1");
        const retry_timer = setTimeout(() => {
          pending_timers.delete(retry_timer);
          if (retry_marked_roots.get(wysiwyg) !== retry_timer) return;
          retry_marked_roots.delete(wysiwyg);
          wysiwyg.removeAttribute("data-typst-retry");
          if (!stopped && wysiwyg.isConnected && !is_retired_scan_root(wysiwyg)) scan_element(wysiwyg);
        }, 3000);
        retry_marked_roots.set(wysiwyg, retry_timer);
        pending_timers.add(retry_timer);
      } catch {
        // 忽略
      }
    };

    // A surface request is not necessarily an active edit. Only the formula
    // editor's owned draft below submits at edit priority; passive editor scans
    // and previews remain visible. All explicit host export surfaces share aging.
    const render_priority_of = (surface: string): JobPriority =>
      surface === "export-bake" || surface === "export-image" || surface === "export-window" ? "export" : "visible";

    /**
     * 真实生产编译入口：把一处 compileSvg 调用接到调度器。
     * - element → consumerId，gate revision → 调度 revision（同一元素单调递增）；
     * - render_key/source 原样进入调度器：跨节点同 key/source 只执行一次；
     * - 调用方 signal 只取消自己的订阅，不伤害同 key 的其他订阅者；
     * - 调度取消/换代映射回 {kind:"cancelled"}，与旧 compileSvg 契约一致，
     *   下游 stopped/isCurrent/诊断分支保持原样。
     */
    /**
     * E3-03 宿主侧资源加载：把公式里引用的资源读成字节并算摘要，随编译请求带进 worker 的 VFS。
     * - 只接受通过 `resolveResourcePath` 的工作区相对路径（远程/穿越/绝对路径一律不加载）；
     * - 读不到就**跳过**并把缺失列表返回给调用方（由调用方决定是否提示），不阻断编译。
     */
    /** 最近一次编译发现的缺失资源（调试入口 __typstNextResources 会读它）。 */
    let last_missing_resources: readonly string[] = [];
    /** 最近一次解析的目录，仅用于调试；绝不能用它解析另一个请求。 */
    let last_resource_doc_dir: string | null = null;

    /**
     * 预热：异步解析文档位置（目录 + 笔记本 id），成功后重扫该容器，
     * 让文档层/笔记本层预设与文档相对资源解析真正生效。
     */
    const warm_document_location = (root: Element | null): void => {
      if (root === null || is_retired_scan_root(root)) return;
      const protyle = (root as Element & { closest?: (selector: string) => Element | null }).closest?.(".protyle")
        ?? (root as Element & { querySelector?: (selector: string) => Element | null }).querySelector?.(".protyle")
        ?? null;
      const docId = protyle?.getAttribute?.("data-doc-id") ?? protyle?.getAttribute?.("data-node-id") ?? null;
      if (typeof docId !== "string" || docId.length === 0) return;
      if (doc_location_cache.has(docId)) return;
      void (async () => {
        const location = await resolve_doc_location(docId);
        if (stopped || !root.isConnected || is_retired_scan_root(root)) return;
        // 预热完成 → 重扫该容器（作用域层与相对资源候选这才可用）。
        try {
          if (typeof (root as Element & { querySelectorAll?: unknown }).querySelectorAll === "function") {
            scan_element(root as Element);
          }
        } catch (error) {
          console.warn("[typst] 预热后重扫失败:", error);
        }
        void location;
      })();
    };
    /** 已提示过的缺失资源签名：同一批缺失只提示一次，避免每次重渲染都弹。 */
    const reported_missing_resources = new Set<string>();
    const notify_missing_resources = (missing: readonly string[]): void => {
      last_missing_resources = [...missing];
      if (missing.length === 0) return;
      const signature = [...missing].sort().join("|");
      if (reported_missing_resources.has(signature)) return;
      reported_missing_resources.add(signature);
      showMessage(
        t("notice.missing", { paths: missing.join(", ") }),
        8000,
      );
    };

    /**
     * 导入一个字体（UI 与调试入口共用）：**在这里解析覆盖区间**，
     * 否则"导入字体覆盖的字"仍会被缺字检查误报（复核中危），且两条入口行为会不一致。
     */
    const prepare_font_record = (state: ImportedFontState, fileName: string, base64: string, bytes: Uint8Array) => {
      try {
        const coverage = readFontCoverage(bytes);
        if (coverage === null) return { ok: false as const, reason: t("index.fontCmapUnsupported") };
        return addImportedFont(state, { fileName, base64, family: readFontFamilyName(bytes), ranges: compressRanges(coverage.codepoints) });
      } catch {
        return { ok: false as const, reason: t("index.fontTableInvalid") };
      }
    };
    const import_font_record = async (fileName: string, base64: string): Promise<{ ok: boolean; reason?: string; count?: number; note?: string }> => {
      const base = imported_font_state;
      const issue = checkImportedFontSize(base, fileName, decodeBase64Length(base64));
      if (issue !== null) return { ok: false, reason: issue };
      try {
        const binary = atob(base64);
        const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
        const merged = prepare_font_record(base, fileName, base64, bytes);
        if (merged.ok === false) return { ok: false, reason: merged.reason };
        await save_imported_font_state(merged.state, base);
        return { ok: true, count: merged.state.fonts.length, note: t("index.reloadPageToApply") };
      } catch (error) {
        return { ok: false, reason: t("index.fontImportUnconfirmed", { reason: error instanceof Error ? error.message : String(error) }) };
      }
    };

    /** 把码点集合压成区间（与 font-coverage.json 同一形态），避免存上万个数字。 */
    const compressRanges = (codepoints: ReadonlySet<number>): [number, number][] => {
      const sorted = [...codepoints].sort((a, b) => a - b);
      const ranges: [number, number][] = [];
      for (const code of sorted) {
        const last = ranges[ranges.length - 1];
        if (last !== undefined && code === last[1] + 1) last[1] = code;
        else ranges.push([code, code]);
      }
      return ranges;
    };

    /** 文档 id → { 工作区相对目录, 笔记本 id }；两者都可能为 null（未知时不猜）。 */
    type DocLocation = { readonly dir: string | null; readonly box: string | null };
    const doc_location_cache = new Map<string, DocLocation>();
    const doc_location_pending = new Map<string, Promise<DocLocation>>();
    const doc_location_latest = new Map<string, object>();
    const fetch_doc_location = async (docId: string, signal?: AbortSignal, exportBounded = false): Promise<DocLocation> => {
      let location: DocLocation = { dir: null, box: null };
      try {
        const response = await fetch(exportBounded ? new URL("/api/query/sql",window.location.origin) : "/api/query/sql", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stmt: `SELECT path, box FROM blocks WHERE id = '${docId.replace(/'/g, "''")}' LIMIT 1` }),
          ...(signal === undefined ? {} : { signal }),
          ...(exportBounded ? {redirect:"error",credentials:"same-origin",cache:"no-store"}:{}),
        });
        if (response.ok && ! (exportBounded && response.redirected)) {
          const value = exportBounded && signal ? JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(
            await readBoundedExportResponse(response,64*1024,signal))) as unknown : await response.json() as unknown;
          const payload = value as { data?: { path?: unknown; box?: unknown }[] };
          const row = Array.isArray(payload?.data) ? payload.data[0] : undefined;
          const box = typeof row?.box === "string" && row.box.length > 0 ? row.box : null;
          location = {
            dir: storageDirOf(typeof row?.path === "string" ? row.path : null, box),
            // 笔记本 id 就是 SQL 的 `box`：用它让**笔记本层**预设可达（此前全仓没有 notebookId 来源）。
            box,
          };
        }
      } catch {
        location = { dir: null, box: null };
      }
      return location;
    };
    const resolve_doc_location = async (docId: string | null | undefined, fresh = false, privateSignal?: AbortSignal): Promise<DocLocation> => {
      if (typeof docId !== "string" || docId.length === 0) return { dir: null, box: null };
      if (!fresh) {
        const pending = doc_location_pending.get(docId);
        if (pending !== undefined) return pending;
        const cached = doc_location_cache.get(docId);
        if (cached !== undefined) return cached;
      }
      // A superseding render may have followed a move while an older SQL response
      // was already in flight. Only the most recent query may publish the location.
      const token = {};
      doc_location_latest.set(docId, token);
      const operation = fetch_doc_location(docId, privateSignal).then((location) => {
        if (doc_location_pending.get(docId) === operation) doc_location_pending.delete(docId);
        if (doc_location_latest.get(docId) === token) {
          doc_location_latest.delete(docId);
          if (!stopped && !privateSignal?.aborted && (location.box !== null || location.dir !== null)) {
            doc_location_cache.set(docId, location);
          }
        }
        return location;
      });
      // A cancellable attempt must not poison another view's shared warm lookup.
      if (privateSignal === undefined) doc_location_pending.set(docId, operation);
      return operation;
    };
    const resolve_doc_dir = async (docId: string | null | undefined): Promise<string | null> =>
      (await resolve_doc_location(docId)).dir;

    const load_formula_resources = async (
      refs: readonly (string | ResourceLiteral)[],
      baseDir: string | null,
      signal?: AbortSignal,
      bounded?: Readonly<{ reserve: (cap?:number) => number; read: (response: Response, ceiling: number) => Promise<Uint8Array>;
        cache?: Map<string,Uint8Array> }>,
    ): Promise<{ resources: FormulaResources; missing: string[]; rejected: string[]; blocked: string[];
      budgetExceeded: boolean; origins: readonly (readonly [string,string])[] }> => {
      const resources: { path: string; bytes: Uint8Array; sha256: string }[] = [];
      const missing: string[] = [];
      /** 被安全策略拒绝（远程/穿越/绝对路径）：与"缺失"分开报告，否则用户只看到误导性的编译错误。 */
      const rejected: string[] = [];
      /** 命中访问边界（内核内部目录）的引用：单独报告，便于用户知道"不是文件不存在"。 */
      const blocked: string[] = [];
      const normalizedRefs = new Set<string>();
      const mounted = new Map<string,{effectivePath:string;bytes:Uint8Array}>();
      const moduleExpanded = new Set<string>();
      const conflicts = new Set<string>();
      const parentOf = (path:string) => path.slice(0,Math.max(0,path.lastIndexOf("/")));
      const queue: {reference:string;module:boolean;depth:number;virtualDir:string;ownerDir:string|null}[] = refs.filter(ref=>
        typeof ref==="string" || !(ref.module && ref.path.startsWith("@"))).map(ref=>({
        reference:typeof ref==="string" ? ref : ref.path,module:typeof ref!=="string" && ref.module,depth:0,virtualDir:"",ownerDir:baseDir,
      }));
      let graphLimit = false;
      let graphBytes = 0;
      const hasModules = queue.some(item=>item.module);
      const expand = (path:string,resource:{effectivePath:string;bytes:Uint8Array},depth:number) => {
        if (!/\.typ$/i.test(path) || moduleExpanded.has(path)) return;
        moduleExpanded.add(path);
        if(depth>=6 || resource.bytes.byteLength>256*1024){ graphLimit=true; return; }
        try {
          const source=new TextDecoder("utf-8",{fatal:true}).decode(resource.bytes);
          for(const token of collectResourceLiterals(source)){
            if(token.module&&token.path.startsWith("@"))continue;
            if(queue.length>=128){graphLimit=true;break;}
            queue.push({reference:token.path,module:token.module,depth:depth+1,virtualDir:parentOf(path),ownerDir:parentOf(resource.effectivePath)});
          }
        } catch { missing.push(path); }
      };
      for (let cursor=0;cursor<queue.length;cursor++) {
        const {reference,module,depth,virtualDir,ownerDir}=queue[cursor];
        throwIfAborted(signal);
        const resolved = resolveResourcePath("", reference);
        if (resolved.ok !== true) {
          rejected.push(reference);
          continue;
        }
        // The same relative reference has two different namespaces: virtual
        // compiler path and the actual workspace directory of this importer.
        const virtual = virtualDir ? `${virtualDir}/${resolved.path}` : resolved.path;
        if (virtual === workerMainSourceFilename) continue;
        const candidates = depth === 0 ? resourceCandidates(resolved.path, ownerDir) :
          [ownerDir ? `${ownerDir}/${resolved.path}` : resolved.path];
        const previous = mounted.get(virtual);
        if (previous !== undefined) {
          if (depth > 0 && toWorkspacePath(candidates[0]) !== `data/${previous.effectivePath}`) {
            conflicts.add(virtual);
            blocked.push(t("index.modulePathConflict", { path: virtual }));
          } else if (module) expand(virtual,previous,depth);
          continue;
        }
        const fetchKey=JSON.stringify([virtual,candidates]);
        if (normalizedRefs.has(fetchKey)) continue;
        normalizedRefs.add(fetchKey);
        if (candidates.length === 0) {
          rejected.push(resolved.path);
          continue;
        }
        let resolvedBytes: Uint8Array | null = null;
        let effectivePath: string | null = null;
        let blockedReason: string | null = null;
        for (const candidate of candidates) {
          throwIfAborted(signal);
          const candidatePath = toWorkspacePath(candidate);
          if (candidatePath === null) continue;
          const access = decideResourceAccess(candidatePath);
          if (access.ok !== true) {
            blockedReason = `${candidate}（${access.reason}）`;
            continue; // 该候选被策略拒绝：换下一个候选（可能是合法的工作区根路径）
          }
          const cached = bounded?.cache?.get(candidatePath);
          if (cached !== undefined) {
            resolvedBytes = cached;
            effectivePath = candidatePath.replace(/^data\//, "");
            break;
          }
          const ceiling = bounded?.reserve(module && /\.typ$/i.test(virtual) ? 256*1024 : undefined);
          try {
            const attempt = await fetch(bounded ? new URL("/api/file/getFile",window.location.origin) : "/api/file/getFile", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ path: candidatePath }),
              ...(signal === undefined ? {} : { signal }),
              ...(bounded === undefined && !hasModules ? {} : {redirect: "error", credentials: "same-origin", cache: "no-store"}),
            });
            if (!attempt.ok || ((bounded || hasModules) && attempt.redirected)) {
              if (bounded) void attempt.body?.cancel().catch(()=>{});
              continue;
            }
            // 关键：内核在"文件不存在"时也返回 200（body 是 JSON 错误），所以必须按**内容**判定
            // 是否命中；只看 HTTP 状态会在第一个候选上"假命中"，导致根路径回退失效（真机回归）。
            const graphCeiling = Math.min(module && /\.typ$/i.test(virtual) ? 256*1024 : 64*1024*1024,128*1024*1024-graphBytes);
            if (hasModules && graphCeiling<=0) {void attempt.body?.cancel().catch(()=>{});graphLimit=true;break;}
            const rawBytes = bounded && ceiling !== undefined ? await bounded.read(attempt,ceiling) :
              hasModules && signal && attempt.body ? await readBoundedExportResponse(attempt,graphCeiling,signal) :
                new Uint8Array(await attempt.arrayBuffer());
            if (hasModules) {
              graphBytes += rawBytes.byteLength;
              if (rawBytes.byteLength>graphCeiling) {graphLimit=true;break;}
            }
            const verdict = classifyKernelFile(rawBytes);
            if (verdict.ok === true) {
              bounded?.cache?.set(candidatePath,verdict.bytes);
              resolvedBytes = verdict.bytes;
              effectivePath = candidatePath.replace(/^data\//, "");
              break;
            }
          } catch (error) {
            if (hasModules && error instanceof FormulaExportFailure && error.code === "budget") {graphLimit=true;break;}
            // 网络/异常：继续尝试下一个候选
          }
        }
        throwIfAborted(signal);
        if (resolvedBytes === null || effectivePath === null) {
          if (blockedReason !== null && candidates.length === 1) blocked.push(blockedReason);
          else missing.push(virtual);
          continue;
        }
        try {
          const bytes = resolvedBytes;
          const digestBytes = new Uint8Array(bytes.byteLength);
          digestBytes.set(bytes);
          const digest = await crypto.subtle.digest("SHA-256", digestBytes.buffer);
          throwIfAborted(signal);
          const sha256 = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
          // VFS 路径必须是**公式里写的引用**：Typst 相对主文件目录（/project/.jobs）解析引用，
          // 用解析后的工作区路径去挂载，Typst 根本找不到（真机踩到：failed to load file）。
          // Keep the resolved workspace origin separate from the VFS mount path.
          resources.push({ path: virtual, bytes, sha256 });
          const resource={effectivePath,bytes};
          mounted.set(virtual,resource);
          if(module) expand(virtual,resource,depth);
        } catch {
          missing.push(resolved.path);
        }
      }
      if (graphLimit) rejected.push(t("index.module-dependency-budget-exceeded"));
      return { resources:resources.filter(entry=>!conflicts.has(entry.path)), missing, rejected, blocked,
        budgetExceeded:graphLimit, origins: [...mounted].filter(([path])=>!conflicts.has(path)).map(([path,file])=>[path,file.effectivePath] as const) };
    };
    const notify_rejected_resources = ({ rejected, blocked }: { rejected: readonly string[]; blocked: readonly string[] }): void => {
      if (rejected.length > 0) {
        const signature = JSON.stringify([...rejected].sort());
        if (!reported_missing_resources.has(`rejected:${signature}`)) {
          reported_missing_resources.add(`rejected:${signature}`);
          showMessage(t("notice.rejected", { paths: rejected.join(", ") }), 9000);
        }
      }
      if (blocked.length > 0) {
        const signature = JSON.stringify([...blocked].sort());
        if (!reported_missing_resources.has(`blocked:${signature}`)) {
          reported_missing_resources.add(`blocked:${signature}`);
          showMessage(t("notice.blocked", { paths: blocked.join(", ") }), 9000);
        }
      }
    };

    /**
     * **唯一**的编译出口：调度器里的每一次执行最终都走这里。
     * 这样"编译路径只有一条漏斗"是可以用源码计数守住的不变量（见 compiler-integration 的钉死断言）。
     */
    /** 唯一的编译调度出口：所有请求最终都从这里进 compileSvg。 */
    const dispatch_compile = (
      request: TypstCompileRequest,
      signal: AbortSignal,
      route:PackageRoute=null,
    ): Promise<TypstCompileResult> => route===null ? compile_service.compileSvg(request, signal) :
      "failure" in route ? Promise.reject(new Error(route.failure)) : scoped_worker_pool.compileSvg(route,request,signal);

    const run_compile = (
      source: string,
      display: "inline" | "block",
      baseline: boolean,
      sourceKind: "math" | "raw",
      signal: AbortSignal,
      resources?: FormulaResources,
      route:PackageRoute=null,
    ): Promise<TypstCompileResult> => dispatch_compile({ source, display, baseline, sourceKind, ...(resources === undefined ? {} : { resources }) }, signal,route);

    // Read once from this request's document. Share the owned bytes with the Worker and use
    // their digest before either presented-cache lookup or scheduler deduplication.
    const read_render_resources = async (refs: readonly ResourceLiteral[], docId: string | null, location?: DocLocation, signal?: AbortSignal, privateLookup = false) => {
      // Resources follow the live path of an already-open note after a move.
      const dir = (location ?? await resolve_doc_location(docId, true, privateLookup ? signal : undefined)).dir;
      throwIfAborted(signal);
      return { ...await load_formula_resources(refs, dir, signal), dir };
    };
    const note_render_resources = (snapshot: Awaited<ReturnType<typeof read_render_resources>>): void => {
      last_resource_doc_dir = snapshot.dir;
      notify_missing_resources(snapshot.missing);
      notify_rejected_resources(snapshot);
    };

    const needs_notebook_lookup = (docId: string | null): docId is string =>
      docId !== null && preset_all_layers.some((layer) => layer.target?.kind === "notebook");
    const prepare_render_plan = (
      element: HTMLElement, display: "inline" | "block", resolved: ResolvedTypstSource, options: RenderOnceOptions,
      presentation = render_key_presentation(element, options.context),
      privateSignal?: AbortSignal,
    ) => {
      const docId = renderDocumentId(element, options.context);
      const packageRoute=package_route_of(element,options.context);
      const liveDocId = docIdOf(element);
      const packageScopeCurrent = () => docIdOf(element) === liveDocId &&
        renderDocumentId(element, options.context) === docId &&
        package_route_of(element,options.context)?.key === packageRoute?.key;
      const build = (location?: DocLocation) => {
        throwIfAborted(privateSignal);
        const preset = presetForElement(element, resolved.content, presetContextOf(element, docId, location));
        const prepared = prepareMathSource({ content: resolved.content, raw: resolved.raw, display, preamble: preset.preamble, fonts: font_families, processor: preset.processor });
        const key = scopedRenderKey(createRenderKey(display, resolved.raw, resolved.content, resolved.decision, presentation, preset),packageRoute);
        return { preset, prepared, key, packageRoute, packageScopeCurrent, refs: collectResourceLiterals(prepared.source).filter(ref=>!(ref.module&&ref.path.startsWith("@"))), docId, location };
      };
      // Detached host contexts have no protyle ancestry. Resolve their notebook from rootID,
      // before composing the scoped preamble and looking for dependency references.
      return needs_notebook_lookup(docId)
        ? resolve_doc_location(docId, true, privateSignal).then(build)
        : build();
    };
    type MathRenderPlan = Awaited<ReturnType<typeof prepare_render_plan>>;
    const compile_editor_source = (
      target: object, revision: number, key: string, source: string, display: "inline" | "block",
      raw: boolean, snapshot: { resources: FormulaResources } | undefined, packageRoute: PackageRoute,
    ) => compile_scheduler.compile({
      target, revision, source, priority: "edit",
      key: snapshot === undefined ? key : resource_render_key(key, snapshot.resources),
      execute: signal => run_compile(source, display, false, raw ? "raw" : "math", signal, snapshot?.resources,packageRoute),
    });

    // Check the uncommitted native textarea even when SiYuan auto-refresh is off.
    // Use the same document scope, resources and scheduler as the preview dialog.
    const compile_editor_draft = async (element: HTMLElement, body: string, raw: boolean, signal: AbortSignal, checking = false) => {
      const display = math_display_of(element);
      const current = () => !stopped && !signal.aborted && element.isConnected && (!checking || editor_settings_store.get().checkSyntax);
      if (!current()) return null;
      const plan = await prepare_render_plan(element, display, {
        content: body, raw, decision: raw ? "raw-prefix" : "t-prefix", explicit: true,
      }, {}, { surface: "editor-preview", maxWidth: false }, signal);
      if (!current() || !plan.packageScopeCurrent()) return null;
      const snapshot = plan.refs.length
        ? await read_render_resources(plan.refs, plan.docId, plan.location, signal, true)
        : undefined;
      if (!current() || !plan.packageScopeCurrent()) return null;
      const target = {};
      const release = () => compile_scheduler.releaseConsumer(target);
      signal.addEventListener("abort", release, { once: true });
      try {
        const outcome = await compile_editor_source(target, 1, plan.key, plan.prepared.source, display, raw, snapshot, plan.packageRoute);
        if (!current() || !plan.packageScopeCurrent() || outcome.status !== "success") return null;
        const result = outcome.result;
        if (result.kind === "cancelled") return null;
        return { result, prepared: plan.prepared };
      } finally {
        signal.removeEventListener("abort", release);
        if (!signal.aborted) release();
      }
    };
    const validate_native_draft = async (element: HTMLElement, body: string, signal: AbortSignal) => {
      const compiled = await compile_editor_draft(element, body, false, signal, true);
      if (!compiled) return null;
      const { result, prepared } = compiled;
      const items = result.kind === "compile-error" ? result.outcome.diagnostics : result.diagnostics ?? [];
      const context = { composedSource: prepared.source, userOffset: prepared.userOffset, insertions: prepared.insertions, userLength: body.length };
      return items.map(item => locateCompileDiagnostic(item, context));
    };
    const probe_expression = async (element: HTMLElement, body: string, raw: boolean, signal: AbortSignal) => {
      const compiled = await compile_editor_draft(element, body, raw, signal);
      if (compiled?.result.kind !== "success" || signal.aborted) return null;
      return mountSanitizedSvg(element.ownerDocument.createElement("div"), compiled.result.svg);
    };
    let unkeyed_render_sequence = 0;
    const start_formula_render = (
      element: HTMLElement,
      display: "block" | "inline",
      resolved: ResolvedTypstSource,
      options: RenderOnceOptions,
      render: (element: HTMLElement, request: RenderRequest, plan: MathRenderPlan, resolved: ResolvedTypstSource, options: RenderOnceOptions, indexedSource:string|null) => Promise<RenderAttempt>,
    ): Promise<RenderAttempt> => {
      const indexedSource=options.allowDetached===true || options.context ? null : element.getAttribute('data-content');
      // Notebook SQL must start after the gate owns this revision, so even a
      // superseding native registry request can abort the old scan's private read.
      const plan = needs_notebook_lookup(renderDocumentId(element, options.context))
        ? null : prepare_render_plan(element, display, resolved, options);
      // A base source key isn't proof of equivalence while document scope or resource
      // bytes are unknown. Treat those invocations as independent revisions. The
      // content-keyed scheduler still joins equivalent jobs for different consumers.
      const synchronous = plan !== null && !(plan instanceof Promise) ? plan : null;
      const registryCall = latest_registry_render.get(element);
      if (registryCall !== undefined && registryCall.context === options.context) {
        // A resource-free registry call may join an already-running DOM render. The
        // gate won't run its callback, but this claim still owns the same plan key.
        if (synchronous !== null) registryCall.presentationKey = synchronous.key;
      }
      const gateKey = synchronous === null || synchronous.refs.length > 0
        ? `awaiting-dependencies:${++unkeyed_render_sequence}`
        : synchronous.key;
      const existing = active_render_keys.get(element);
      if (options.scan === undefined && existing?.key === gateKey &&
          (existing.isScopeCurrent?.() === false || existing.isScanCurrent?.() === false || existing.isProjectionCurrent?.() === false ||
            (existing.isProjectionCurrent === undefined) !== (options.isProjectionCurrent === undefined)) &&
          render_gate.pendingKey(element) === gateKey) {
        // A host claim can stay in the same presentation bucket after a move.
        // Do not join an old DOM attempt whose own live document fence now fails.
        render_gate.invalidate(element);
      }
      return render_gate.run(element, gateKey, (request) => {
        const active = { key: gateKey, allowDetached: options.allowDetached === true,
          isScopeCurrent: synchronous?.packageScopeCurrent,
          isScanCurrent: options.scan?.isCurrent, isProjectionCurrent: options.isProjectionCurrent };
        active_render_keys.set(element, active);
        active_render_requests.set(element, request);
        // Remember the owning protyle even if it is destroyed before preflight completes.
        remember_claim_scope(element);
        const abortScan = () => {
          // Only invalidate the gate record created by this scan, never a newer registry call.
          if (active_render_requests.get(element) === request) render_gate.invalidate(element);
        };
        options.scan?.signal.addEventListener("abort", abortScan, { once: true });
        if (options.scan?.signal.aborted) abortScan();
        const execute = (ready: MathRenderPlan) => {
          if (stopped || !request.isCurrent() || !ready.packageScopeCurrent()) return abandonedAttempt("cancelled");
          const priorScope = mountedPackageRoutes.get(element);
          const nextScope=ready.packageRoute?.key??null;
          if ((priorScope?.key ?? null) !== nextScope ||
              (priorScope && (priorScope.docId !== ready.docId || !priorScope.current()))) {
            forget_preview_history(element);
            // Never leave a preview from another document's package world in place.
            clearRenderPreview(element,display);
            if(display==="block")clearBlockPresentation(element);
            element.removeAttribute("data-render-typst");
          }
          // A delayed startup scan can revisit the exact MathML while an export is
          // compiling. Keep its ownership token until the source, scope or node changes.
          const light = light_outputs.get(element);
          if (!priorScope || !light || light.key !== lightMathRenderKey(ready.key) ||
              light.content !== element.getAttribute("data-content") ||
              light.math !== renderPreviewOutputOf(element, display)) {
            mountedPackageRoutes.set(element, { key: nextScope, docId: ready.docId, current: ready.packageScopeCurrent });
          }
          const registryCall = latest_registry_render.get(element);
          if (registryCall !== undefined && registryCall.context === options.context) {
            registryCall.presentationKey = ready.key;
          }
          if (ready.refs.length === 0 && katex_fallback_keys.get(element) === ready.key) {
            mark_katex_fallback(element);
            return abandonedAttempt("katex-fallback");
          }
          element.removeAttribute(KATEX_FALLBACK_ATTR);
          claimed_elements.add(element);
          return render(element, request, ready, resolved, options, indexedSource);
        };
        const ownedPlan = plan ?? (request.isCurrent() ? prepare_render_plan(
          element, display, resolved, options, undefined, options.scan === undefined ? undefined : request.signal,
        ) : null);
        const result = ownedPlan === null ? abandonedAttempt("cancelled")
          : ownedPlan instanceof Promise ? ownedPlan.then(execute) : execute(ownedPlan);
        return Promise.resolve(result).catch((error: unknown) => {
          if (options.scan !== undefined && request.signal.aborted) return abandonedAttempt("cancelled");
          throw error;
        }).finally(() => {
          options.scan?.signal.removeEventListener("abort", abortScan);
          if (active_render_keys.get(element) === active) active_render_keys.delete(element);
          if (active_render_requests.get(element) === request) active_render_requests.delete(element);
        });
      });
    };

    const compile_through_scheduler = async (
      element: HTMLElement,
      request: RenderRequest,
      render_key: string,
      source: string,
      surface: string,
      execute: (signal: AbortSignal) => Promise<TypstCompileResult>,
      signal: AbortSignal,
    ): Promise<TypstCompileResult> => {
      const priority = render_priority_of(surface);
      const start_generation = compile_scheduler.generation;
      // 生产可见路径（editor/扫描/宿主回填共用 visible）对可恢复超时最多重排一次：
      // - 只重排 compile-timeout / initialization-timeout，其余基础设施错误照旧抛出；
      // - attempt 上界 2（首次 + 一次重排），调度器已 reset 到新代际时不再重排；
      // - 旧 generation 的成功结果一律当取消，不提交到节点。
      for (let attempt = 1; ; attempt += 1) {
        try {
          const outcome = await compile_scheduler.compile(
            {
              target: element,
              revision: request.revision,
              key: render_key,
              source,
              priority,
              execute,
            },
            signal,
          );
          if (outcome.status !== "success") {
            return { kind: "cancelled" };
          }
          if (outcome.generation !== compile_scheduler.generation) {
            return { kind: "cancelled" };
          }
          return outcome.result;
        } catch (error) {
          const retryable_timeout =
            error instanceof TypstCompileServiceError &&
            (error.code === "compile-timeout" || error.code === "initialization-timeout");
          if (
            attempt >= 2 ||
            priority !== "visible" ||
            !retryable_timeout
          ) {
            throw error;
          }
          if (
            stopped ||
            signal.aborted ||
            !request.isCurrent() ||
            compile_scheduler.generation !== start_generation
          ) {
            return { kind: "cancelled" };
          }
          // 落到下一轮：同 revision/key/source 重新入队，执行器仍是同一个 worker 入口。
        }
      }
    };

    // ── OPT-WIRE-01：轻量 Typst 数学路径（默认 off）──────────────────────────────
    // 设计要点：**不改** scheduler/cache/TypstCompileResult。轻量结果不进 SVG 管道，
    // 而是用独立渲染键前缀进独立缓存，直接挂 MathML；失败一律返回 null 交回原路径。
    // 同源静态资源按需加载：不进主 bundle（默认关闭的用户不付这 240 KB），
    // 也不改 CSP（script-src 'self' 允许同源动态 import；无 eval、无 blob:）。
    const light_math_backend = createLightMathBackend({
      load: () => import(/* @vite-ignore */ `${asset_base_url}vendor/typlet-mathml.js`),
    });
    // Share a single bounded cold start. A late import can still serve later requests.
    let light_load: Promise<void> | undefined;
    const wait_for_light_math = () => light_load ??= new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        stop_light_load = undefined;
        resolve();
      };
      const timer = setTimeout(finish, 1800);
      stop_light_load = finish;
      void light_math_backend.preload().then(finish, finish);
    });
    const light_math_render = async (
      element: HTMLElement,
      display: "block" | "inline",
      resolved: ResolvedTypstSource,
      plan: MathRenderPlan,
      request: RenderRequest,
      options: RenderOnceOptions,
    ): Promise<RenderAttempt | null> => {
      if (light_math_mode !== "on" || stopped || !request.isCurrent()) {
        return null;
      }
      // Typlet 只处理数学正文，无法执行模板中的前导代码、宏和处理器。
      if (resolved.raw || resolveRenderSurface(options.context ?? null, element).startsWith("export-") ||
          plan.preset.processor || plan.preset.macros.length || plan.preset.preamble.trim()) {
        return null;
      }
      // 依赖附件/模块的公式要读资源图，轻量路径没有 VFS：直接升级。
      if (plan.refs.length > 0) {
        return null;
      }
      // 静态预筛：unsupported（循环/宏/文档级）与 uncertain（版本偏斜、含 CJK 等）都不抢答。
      if (classifyMathSource(resolved.content).kind !== "plain") {
        return null;
      }
      const content = element.getAttribute("data-content");
      if (light_math_backend.loadState !== "ready") {
        await wait_for_light_math();
        if (stopped || !request.isCurrent() || !plan.packageScopeCurrent() ||
            element.getAttribute("data-content") !== content || light_math_mode !== "on") {
          return abandonedAttempt("cancelled");
        }
      }
      const light_key = lightMathRenderKey(plan.key);
      const shadowRoot = ensureRenderPreview(element, display, request, options);
      if (shadowRoot === null) {
        return null;
      }
      const previous = light_outputs.get(element);
      if (previous && previous.math === shadowRoot.firstElementChild && previous.content === content &&
          shouldSkipLightMath(element, light_key, shadowRoot)) {
        return committedAttempt;
      }
      let markup = light_math_cache.get(light_key);
      if (markup === undefined) {
        const outcome = light_math_backend.render(resolved.content, {
          displayMode: display === "block",
          signal: request.signal,
        });
        if (outcome.kind !== "rendered") {
          // `failed` 是轻量后端自身缺陷，单独记一笔便于观察；两种非成功都交回完整路径。
          if (outcome.kind === "failed") {
            note_typst_render_error("light-path", new Error(outcome.detail));
          }
          return null;
        }
        markup = outcome.markup;
        if (light_math_cache.size >= light_math_cache_limit) {
          const oldest = light_math_cache.keys().next().value;
          if (oldest !== undefined) light_math_cache.delete(oldest);
        }
        light_math_cache.set(light_key, markup);
      }
      if (stopped || !request.isCurrent()) {
        return null;
      }
      const mounted = mountLightMathMl(shadowRoot, markup);
      if (mounted.kind !== "mounted") {
        // 净化或解析失败：DOM 未被改动，交回完整路径（fail-closed）。
        note_typst_render_error("light-path-presentation", new Error(`${mounted.reason}: ${mounted.detail}`));
        return null;
      }
      if (display === "block") {
        presentLightBlockMath(element, shadowRoot);
      }
      last_good_keys.delete(element);
      last_good_sources.delete(element);
      last_good_outputs.delete(element);
      previous_render_keys.delete(element);
      clearGhost(element);
      element.removeAttribute("data-typst-empty-output");
      light_outputs.set(element, { math: mounted.math, key: light_key, content, display,
        source: plan.prepared.source, packageRoute: plan.packageRoute });
      element.setAttribute("data-render-typst", light_key);
      element.classList.remove("ft__error");
      markLightMathEngine(element);
      claimed_elements.add(element);
      remember_claim_scope(element);
      return committedAttempt;
    };

    const render_block_request = async (
      element: HTMLElement,
      request: RenderRequest,
      plan: MathRenderPlan,
      resolved: ResolvedTypstSource,
      options: RenderOnceOptions,
      indexedSource:string|null,
    ): Promise<RenderAttempt> => {
      let render_key = plan.key;
      const previous_key = element.getAttribute("data-render-typst");
      if (previous_key !== null) previous_render_keys.set(element, previous_key);
      latest_render_keys.set(element, plan.key);
      try {
        if (stopped || !request.isCurrent()) {
          return abandonedAttempt("cancelled");
        }
        const is_raw_typst = resolved.raw;
        const typst_content = resolved.content;
        const { preset: blockPreset, prepared, refs, docId, location,packageRoute,packageScopeCurrent } = plan;
        const displayMathTemplate = prepared.source;
        // #5：空源不进入编译器（否则 renderer page info 报错）。
        if (!is_raw_typst && typst_content.trim().length === 0) {
          const shadow = ensureRenderPreview(element, "block", request, options);
          if (shadow !== null && request.isCurrent()) {
            forget_light_output(element);
            presentEmptyFormula(shadow, "block", { hint: empty_formula_hint() });
            element.setAttribute("data-render-typst", plan.key);
            element.setAttribute("data-typst-empty-output", "1");
            element.setAttribute(blockPresentationStateAttribute, "measured");
            claimed_elements.add(element);
            remember_claim_scope(element);
            return committedAttempt;
          }
        }
        // 已验证的空输出：同键不再反复编译（不当作错误，也不回退 KaTeX）。
        if (element.getAttribute("data-typst-empty-output") === "1" &&
            element.getAttribute("data-render-typst") === plan.key &&
            isEmptyFormulaView(renderPreviewOutputOf(element, "block"))) {
          return committedAttempt;
        }
        const snapshot = refs.length === 0 ? undefined : await read_render_resources(refs, docId, location, request.signal, options.scan !== undefined);
        if (snapshot !== undefined) {
          if (stopped || !request.isCurrent() || !packageScopeCurrent()) return abandonedAttempt("cancelled");
          note_render_resources(snapshot);
          render_key = apply_resource_render_key(element, render_key, snapshot.resources);
          if (katex_fallback_keys.get(element) === render_key) {
            mark_katex_fallback(element);
            return abandonedAttempt("katex-fallback");
          }
        }
        // 缺字检查不阻塞渲染：只提示，不影响编译。
        if (light_math_mode === "on") {
          const light_attempt = await light_math_render(element, "block", resolved, plan, request, options);
          if (light_attempt !== null) return light_attempt;
          if (stopped || !request.isCurrent() || !packageScopeCurrent()) return abandonedAttempt("cancelled");
        }
        forget_light_output(element);
        void check_missing_glyphs(typst_content);
        const block_shadow_root = block_shadow_root_of(element);
        if (
          shouldSkipBlockPresentation(
            {
              element, svg: block_shadow_root?.firstElementChild,
              renderedKey: element.getAttribute("data-render-typst"),
              layoutState: element.getAttribute(blockPresentationStateAttribute),
              hasShadowRoot: hasRenderPreviewOutput(block_shadow_root?.firstElementChild),
              inFlight: element.hasAttribute(blockPresentationRenderingAttribute),
            },
            render_key,
          )
        ) {
          return committedAttempt;
        }
        const shadowRoot = ensureRenderPreview(element, "block", request, options);
        if (shadowRoot === null) {
          cleanup_claim_output(element, "block", render_key, request);
          return abandonedAttempt("preview-unavailable");
        }
        beginBlockPresentation(element, render_key);
        prepareExistingPreview(shadowRoot);
        // 诊断只带 Worker 虚拟路径与模板内行列；呈现前用模板拼接位置把它映射回
        // 用户公式源码（内容长度为 0、位置落在模板里时保持原样）。
        const display_math_context: UserSourceContext = {
          composedSource: displayMathTemplate,
          userOffset: prepared.userOffset,
          insertions: prepared.insertions,
          userLength: typst_content.length,
        };

        if (lru_cache.has(render_key)) {
          if (stopped || !request.isCurrent() || !packageScopeCurrent()) {
            cleanup_claim_output(element, "block", render_key, request);
            return abandonedAttempt("cancelled");
          }
          const cached_svg = lru_cache.get(render_key);
          if (cached_svg === undefined) {
            cleanup_claim_output(element, "block", render_key, request);
            return abandonedAttempt("cache-miss");
          }
          const previousSvg = shadowRoot.firstElementChild;
          try {
            mountSanitizedSvg(shadowRoot, cached_svg);
            const cachedWarnings = warning_cache.get(render_key);
            if (cachedWarnings !== undefined) {
              presentCompileWarnings(shadowRoot, editor_warnings(element, typst_content, cachedWarnings, display_math_context));
            }
            clearGhost(element);
            const presentation = finalizeBlockPresentation(
              element,
              shadowRoot,
              is_raw_typst,
            );
            guardBlockPresentationPreview(shadowRoot, previousSvg, presentation);
            const presented_svg = shadowRoot.firstElementChild as SVGSVGElement | null;
            if (options.context?.maxWidth === true && presented_svg !== null) {
              apply_export_width_hint(presented_svg);
            }
          } catch (cache_error) {
            lru_cache.delete(render_key);
            throw cache_error;
          }
          remember_last_good(element, render_key);
          return committedAttempt;
        }

        // 源模板仍是主线程合成的完整 Typst 程序；Worker 只执行，不重套模板。
        // 真实编译入口交给调度适配层：同 key/source 在途只执行一次，request.signal
        // 只取消自己的订阅；被取代/失效的请求在下游 isCurrent 分支清理。
        const compiled_result = await compile_through_scheduler(
          element,
          request,
          render_key,
          displayMathTemplate,
          resolveRenderSurface(options.context ?? null, element),
          (signal) =>
            run_compile(displayMathTemplate, "block", false, is_raw_typst ? "raw" : "math", signal, snapshot?.resources,packageRoute),
          request.signal,
        );
        const compiled =
          compiled_result.kind === "compile-error"
            ? { ...compiled_result, outcome: locateCompileOutcome(compiled_result.outcome, display_math_context) }
            : compiled_result;
        if (compiled.kind === "cancelled" || !request.isCurrent() || !packageScopeCurrent()) {
          cleanup_claim_output(element, "block", render_key, request);
          return abandonedAttempt("cancelled");
        }
        if (compiled.kind === "compile-error") {
          native_editor.diagnostics?.(element, typst_content, compiled.outcome.diagnostics);
          // #4 失败三态：fallback 允许显式 Typst 也回退；ghost 只在编辑中且确有
          // last-good 时保留旧图；其余一律立即呈现诊断。
          const failure_decision = decideCompileFailure({
            policy: editor_settings_store.get().renderFailure,
            hasLastGood: has_last_good_svg(element, "block") || has_cached_last_good(element),
            editing: is_formula_editing(element),
          });
          // 只有全局默认档可以静默回退；显式 Typst 必须按设置决定。
          // 显式 Typst 源码回退到 KaTeX 只会得到 KaTeX 解析错误；保留 Typst 诊断，
          // 让 fallback 真正服务“非显式、可能是 LaTeX”的公式。
          // 只有用户显式选择 fallback 才允许 KaTeX 接管错误公式；
          // registry 的“全局默认档”在编辑中也不再静默吞掉 ghost/immediate 诊断。
          // 非编辑的旧节点仍允许宿主同次回退，保持既有全局档行为与回归测试。
          if (failure_decision.action === "fallback" && !resolved.explicit) {
            cleanup_claim_output(element, "block", render_key, request);
            request_katex_fallback(element, render_key);
            return abandonedAttempt("global-default-fallback");
          }
          if (failure_decision.action === "ghost") {
            // 宿主 repaint 可能先把可见 SVG 移除；先尝试从 last-good cache 挂回，
            // 挂回成功才置灰。否则继续走诊断，避免留下空白 ghost。
            const preserved = preserve_last_good_or_empty(element, "block");
            if (preserved === "ghost") {
              markGhost(element);
              claimed_elements.add(element);
              remember_claim_scope(element);
              return { status: "diagnostic", reason: "ghost-compile-error" };
            }
          }
          clearGhost(element);
          const current_shadow_root = ensureRenderPreview(element, "block", request, options);
          if (current_shadow_root === null) {
            cleanup_claim_output(element, "block", render_key, request);
            return abandonedAttempt("preview-unavailable");
          }
          presentCompileDiagnostic(
            current_shadow_root,
            annotate_preset_diagnostics(compiled.outcome, mapPreparedPreset(displayMathTemplate, blockPreset.resolved, blockPreset.macros), snapshot?.blocked, snapshot?.missing),
          );
          remember_formula_error(element,current_shadow_root,indexedSource,docId,compiled.outcome);
          element.setAttribute(blockPresentationStateAttribute, "invalid");
          return { status: "diagnostic", reason: "compile-error" };
        }
        if (stopped || !request.isCurrent() || !packageScopeCurrent()) {
          cleanup_claim_output(element, "block", render_key, request);
          return abandonedAttempt("cancelled");
        }
        const commit_shadow_root = ensureRenderPreview(element, "block", request, options);
        if (commit_shadow_root === null) {
          cleanup_claim_output(element, "block", render_key, request);
          return abandonedAttempt("preview-unavailable");
        }
        const previousSvg = commit_shadow_root.firstElementChild;
        const svgElem = mountSanitizedSvg(commit_shadow_root, compiled.svg);
        clearGhost(element);
        element.removeAttribute("data-typst-empty-output");
        const presentation = finalizeBlockPresentation(
          element,
          commit_shadow_root,
          is_raw_typst,
        );
        guardBlockPresentationPreview(commit_shadow_root, previousSvg, presentation);
        if (options.context?.maxWidth === true) {
          apply_export_width_hint(svgElem);
        }
        if (request.isCurrent()) {
          if (compiled.diagnostics?.length) {
            // This cache stores SVG only. Keep warnings in the raw artifact
            // cache and re-map them for each consumer rather than discarding them.
            presentCompileWarnings(commit_shadow_root, editor_warnings(element, typst_content, compiled.diagnostics, display_math_context));
          }
          // 警告结果同样是可见的 last-good；必须缓存，否则宿主 repaint 后无法恢复余辉。
          cache_presented_svg(render_key, svgElem, compiled.diagnostics ?? []);
          remember_last_good(element, render_key);
        }
        return committedAttempt;
      } catch (error) {
        if (stopped) {
          // 卸载后遗留的在途 promise：不呈现诊断、不重新打 fallback 标记。
          cleanup_claim_output(element, "block", render_key, request);
          return abandonedAttempt("cancelled");
        }
        if (!request.isCurrent()) {
          cleanup_claim_output(element, "block", render_key, request);
          return abandonedAttempt("cancelled");
        }
        // #5：空页面/零尺寸是可恢复的空输出；不能当基础设施错误回退 KaTeX，
        // 否则宿主写入空 katex-display 后公式块就"消失"。
        if (isEmptyRenderFailure(error)) {
          const shadow = ensureRenderPreview(element, "block", request, options);
          if (shadow !== null && request.isCurrent()) {
            const preserved = preserve_last_good_or_empty(element, "block");
            if (preserved === "ghost") {
              claimed_elements.add(element);
              remember_claim_scope(element);
              return { status: "diagnostic", reason: "ghost-empty-output" };
            }
            if (preserved === "placeholder") {
              element.setAttribute(blockPresentationStateAttribute, "measured");
              claimed_elements.add(element);
              remember_claim_scope(element);
              return committedAttempt;
            }
            element.setAttribute("data-render-typst", render_key);
            element.setAttribute("data-typst-empty-output", "1");
            element.setAttribute(blockPresentationStateAttribute, "measured");
            claimed_elements.add(element);
            remember_claim_scope(element);
            if (empty_output_warned.get(element) !== render_key) {
              empty_output_warned.set(element, render_key);
              console.warn("[typst] 公式没有可渲染的页面尺寸，已保留占位/上次结果而不是回退 KaTeX:", (error as Error)?.message ?? error);
            }
            return committedAttempt;
          }
        }
        presentInfrastructureFailure(
          element,
          ensureRenderPreview(element, "block", request, options),
          error,
        );
        // 基础设施错误也要走宿主 KaTeX 回退：保留豁免，避免回退落到隐藏规则里。
        mark_katex_fallback(element);
        throw error;
      }
    };

    const render_block_once = (
      element: HTMLElement,
      options: RenderOnceOptions = {},
    ): Promise<RenderAttempt> => {
      if (stopped) {
        return Promise.resolve(abandonedAttempt("stopped"));
      }
      const resolved = options.resolved ?? resolve_typst(element, options.context ?? null);
      if (!resolved) {
        // 编辑中的半成品（例如只输入了 `\t{` 还没闭合）不是"非 Typst"：
        // 这时擦除认领/回退会让公式块在用户眼前消失。保持现状，关闭后再按最终源判断。
        if (is_formula_editing(element)) return Promise.resolve(abandonedAttempt("editing-partial"));
        render_gate.invalidate(element);
        cleanup_claim_output(element, "block", null);
        expose_block_katex_override(element);
        return Promise.resolve(abandonedAttempt("not-typst"));
      }
      return start_formula_render(element, "block", resolved, options, render_block_request);
    };

    // The host marker is set when a request starts, so it must not be used
    // alone to identify the retained last-good SVG during an update.
    const inline_svg_keys = new WeakMap<Element, string>();
    const render_inline_request = async (
      element: HTMLElement,
      request: RenderRequest,
      plan: MathRenderPlan,
      resolved: ResolvedTypstSource,
      options: RenderOnceOptions,
      indexedSource:string|null,
    ): Promise<RenderAttempt> => {
      let render_key = plan.key;
      const previous_key = element.getAttribute("data-render-typst");
      if (previous_key !== null) previous_render_keys.set(element, previous_key);
      latest_render_keys.set(element, plan.key);
      try {
        if (stopped || !request.isCurrent()) {
          return abandonedAttempt("cancelled");
        }
        const is_raw_typst = resolved.raw;
        const typst_content = resolved.content;
        const { preset: inlinePreset, prepared, refs, docId, location,packageRoute,packageScopeCurrent } = plan;
        const template = prepared.source;
        if (!is_raw_typst && typst_content.trim().length === 0) {
          const shadow = ensureRenderPreview(element, "inline", request, options);
          if (shadow !== null && request.isCurrent()) {
            forget_light_output(element);
            presentEmptyFormula(shadow, "inline", { hint: empty_formula_hint() });
            element.setAttribute("data-render-typst", plan.key);
            element.setAttribute("data-typst-empty-output", "1");
            claimed_elements.add(element);
            remember_claim_scope(element);
            return committedAttempt;
          }
        }
        if (element.getAttribute("data-typst-empty-output") === "1" &&
            element.getAttribute("data-render-typst") === plan.key &&
            isEmptyFormulaView(renderPreviewOutputOf(element, "inline"))) {
          return committedAttempt;
        }
        const snapshot = refs.length === 0 ? undefined : await read_render_resources(refs, docId, location, request.signal, options.scan !== undefined);
        if (snapshot !== undefined) {
          if (stopped || !request.isCurrent() || !packageScopeCurrent()) return abandonedAttempt("cancelled");
          note_render_resources(snapshot);
          render_key = apply_resource_render_key(element, render_key, snapshot.resources);
          if (katex_fallback_keys.get(element) === render_key) {
            mark_katex_fallback(element);
            return abandonedAttempt("katex-fallback");
          }
        }
        if (light_math_mode === "on") {
          const light_attempt = await light_math_render(element, "inline", resolved, plan, request, options);
          if (light_attempt !== null) return light_attempt;
          if (stopped || !request.isCurrent() || !packageScopeCurrent()) return abandonedAttempt("cancelled");
        }
        forget_light_output(element);
        void check_missing_glyphs(typst_content);
        const visible_svg = inline_shadow_root_of(element)?.firstElementChild;
        if (
          visible_svg != null && inline_svg_keys.get(visible_svg) === render_key &&
          element.getAttribute("data-render-typst") === render_key
        ) {
          return committedAttempt;
        }
        const shadowRoot = ensureRenderPreview(element, "inline", request, options);
        if (shadowRoot === null) {
          cleanup_claim_output(element, "inline", render_key, request);
          return abandonedAttempt("preview-unavailable");
        }
        element.setAttribute("data-render-typst", render_key);
        element.classList.remove("ft__error");
        prepareExistingPreview(shadowRoot);
        const inline_math_context: UserSourceContext = {
          composedSource: template,
          userOffset: prepared.userOffset,
          insertions: prepared.insertions,
          userLength: typst_content.length,
        };

        if (lru_cache.has(render_key)) {
          if (stopped || !request.isCurrent() || !packageScopeCurrent()) {
            cleanup_claim_output(element, "inline", render_key, request);
            return abandonedAttempt("cancelled");
          }
          const cached_svg = lru_cache.get(render_key);
          if (cached_svg === undefined) {
            cleanup_claim_output(element, "inline", render_key, request);
            return abandonedAttempt("cache-miss");
          }
          try {
            const svg = mountSanitizedSvg(shadowRoot, cached_svg);
            const cachedWarnings = warning_cache.get(render_key);
            if (cachedWarnings !== undefined) {
              presentCompileWarnings(shadowRoot, editor_warnings(element, typst_content, cachedWarnings, inline_math_context), { display: "inline" });
            }
            clearGhost(element);
            present_inline_svg_theme(shadowRoot);
            inline_svg_keys.set(svg, render_key);
          } catch (cache_error) {
            lru_cache.delete(render_key);
            throw cache_error;
          }
          remember_last_good(element, render_key);
          return committedAttempt;
        }
        // 行内 math 需要 Worker 的 <label> 基线查询；raw 模板里没有该 label。
        // 与块渲染同一条调度路径：取消/失效后 compile_through_scheduler 返回
        // {kind:"cancelled"}，这里静默返回。
        const compiled_result = await compile_through_scheduler(
          element,
          request,
          render_key,
          template,
          resolveRenderSurface(options.context ?? null, element),
          (signal) =>
            run_compile(template, "inline", !is_raw_typst, is_raw_typst ? "raw" : "math", signal, snapshot?.resources,packageRoute),
          request.signal,
        );
        const compiled =
          compiled_result.kind === "compile-error"
            ? { ...compiled_result, outcome: locateCompileOutcome(compiled_result.outcome, inline_math_context) }
            : compiled_result;
        if (compiled.kind === "cancelled" || !request.isCurrent() || !packageScopeCurrent()) {
          cleanup_claim_output(element, "inline", render_key, request);
          return abandonedAttempt("cancelled");
        }
        if (compiled.kind === "compile-error") {
          native_editor.diagnostics?.(element, typst_content, compiled.outcome.diagnostics);
          const failure_decision = decideCompileFailure({
            policy: editor_settings_store.get().renderFailure,
            hasLastGood: has_last_good_svg(element, "inline") || has_cached_last_good(element),
            editing: is_formula_editing(element),
          });
          // 只有用户显式选择 fallback 才允许 KaTeX 接管错误公式；
          // registry 的“全局默认档”在编辑中也不再静默吞掉 ghost/immediate 诊断。
          // 非编辑的旧节点仍允许宿主同次回退，保持既有全局档行为与回归测试。
          if (failure_decision.action === "fallback" && !resolved.explicit) {
            cleanup_claim_output(element, "inline", render_key, request);
            request_katex_fallback(element, render_key);
            return abandonedAttempt("global-default-fallback");
          }
          if (failure_decision.action === "ghost") {
            const preserved = preserve_last_good_or_empty(element, "inline");
            if (preserved === "ghost") {
              markGhost(element);
              claimed_elements.add(element);
              remember_claim_scope(element);
              return { status: "diagnostic", reason: "ghost-compile-error" };
            }
          }
          clearGhost(element);
          const current_shadow_root = ensureRenderPreview(element, "inline", request, options);
          if (current_shadow_root === null) {
            cleanup_claim_output(element, "inline", render_key, request);
            return abandonedAttempt("preview-unavailable");
          }
          presentCompileDiagnostic(
            current_shadow_root,
            annotate_preset_diagnostics(compiled.outcome, mapPreparedPreset(template, inlinePreset.resolved, inlinePreset.macros), snapshot?.blocked, snapshot?.missing),
            { display: "inline" },
          );
          remember_formula_error(element,current_shadow_root,indexedSource,docId,compiled.outcome);
          return { status: "diagnostic", reason: "compile-error" };
        }
        if (stopped || !request.isCurrent() || !packageScopeCurrent()) {
          cleanup_claim_output(element, "inline", render_key, request);
          return abandonedAttempt("cancelled");
        }
        const commit_shadow_root = ensureRenderPreview(element, "inline", request, options);
        if (commit_shadow_root === null) {
          cleanup_claim_output(element, "inline", render_key, request);
          return abandonedAttempt("preview-unavailable");
        }
        const svgElem = mountSanitizedSvg(commit_shadow_root, compiled.svg);
        clearGhost(element);
        element.removeAttribute("data-typst-empty-output");
        applyBlockPresentationTheme(svgElem);
        // Worker 给的是 inlineBaselineEm = 基线 pt / 11（见 worker-runtime.ts），
        // apply_inline_svg_size 收的是 pt 绝对基线并用同一 11 单位换算，故乘回 11。
        const baseline_position_pt =
          compiled.inlineBaselineEm === null
            ? null
            : compiled.inlineBaselineEm * blockPresentationUnitsPerEm;
        apply_inline_svg_size(svgElem, is_raw_typst, baseline_position_pt);
        if (request.isCurrent()) {
          inline_svg_keys.set(svgElem, render_key);
          if (compiled.diagnostics?.length) {
            presentCompileWarnings(commit_shadow_root, editor_warnings(element, typst_content, compiled.diagnostics, inline_math_context), { display: "inline" });
          }
          cache_presented_svg(render_key, svgElem, compiled.diagnostics ?? []);
          remember_last_good(element, render_key);
        }
        return committedAttempt;
      } catch (error) {
        if (stopped) {
          // 卸载后遗留的在途 promise：不呈现诊断、不重新打 fallback 标记。
          cleanup_claim_output(element, "inline", render_key, request);
          return abandonedAttempt("cancelled");
        }
        if (!request.isCurrent()) {
          cleanup_claim_output(element, "inline", render_key, request);
          return abandonedAttempt("cancelled");
        }
        if (isEmptyRenderFailure(error)) {
          const shadow = ensureRenderPreview(element, "inline", request, options);
          if (shadow !== null && request.isCurrent()) {
            const preserved = preserve_last_good_or_empty(element, "inline");
            if (preserved === "ghost") {
              claimed_elements.add(element);
              remember_claim_scope(element);
              return { status: "diagnostic", reason: "ghost-empty-output" };
            }
            if (preserved === "placeholder") {
              // 空占位也要写负缓存标记；捷径要求输出确实是占位，不会锁住旧 SVG。
              element.setAttribute("data-render-typst", render_key);
              element.setAttribute("data-typst-empty-output", "1");
              claimed_elements.add(element);
              remember_claim_scope(element);
              return committedAttempt;
            }
            element.setAttribute("data-render-typst", render_key);
            element.setAttribute("data-typst-empty-output", "1");
            claimed_elements.add(element);
            remember_claim_scope(element);
            if (empty_output_warned.get(element) !== render_key) {
              empty_output_warned.set(element, render_key);
              console.warn("[typst] 公式没有可渲染的页面尺寸，已保留占位/上次结果而不是回退 KaTeX:", (error as Error)?.message ?? error);
            }
            return committedAttempt;
          }
        }
        presentInfrastructureFailure(
          element,
          ensureRenderPreview(element, "inline", request, options),
          error,
          "inline",
        );
        // 基础设施错误也要走宿主 KaTeX 回退：保留豁免，避免回退落到隐藏规则里。
        mark_katex_fallback(element);
        throw error;
      }
    };

    const render_inline_once = (
      element: HTMLElement,
      options: RenderOnceOptions = {},
    ): Promise<RenderAttempt> => {
      if (stopped) {
        return Promise.resolve(abandonedAttempt("stopped"));
      }
      const resolved = options.resolved ?? resolve_typst(element, options.context ?? null);
      if (!resolved) {
        if (is_formula_editing(element)) return Promise.resolve(abandonedAttempt("editing-partial"));
        render_gate.invalidate(element);
        cleanup_claim_output(element, "inline", null);
        return Promise.resolve(abandonedAttempt("not-typst"));
      }
      return start_formula_render(element, "inline", resolved, options, render_inline_request).then((attempt) => {
        apply_inline_margin(element);
        return attempt;
      });
    };

    // registry 的 isRendered：插件标记 + 预览 shadow 里仍有可视输出。
    // cloneNode 不复制 shadow root，所以克隆节点在这里一定判为未渲染。
    const is_claim_rendered = (element: HTMLElement): boolean => {
      if (stopped) {
        return false;
      }
      const key = element.getAttribute("data-render-typst");
      if (!mounted_package_scope_current(element) || native_preview_claims.get(element)?.current() === false ||
          key === null || active_render_requests.has(element) || registry_refresh_pending.has(element)) {
        return false;
      }
      const display = math_display_of(element);
      const output = renderPreviewOutputOf(element, display);
      if (output === null) {
        return false;
      }
      if (output.tagName.toLowerCase() === "math") {
        const light = light_outputs.get(element);
        return light?.math === output && light.key === key && light.display === display &&
          element.getAttribute("data-content") === light.content &&
          shouldSkipLightMath(element, key, renderPreviewRootOf(element, display));
      }
      if (output.tagName.toLowerCase() === "svg" && (display === "block" || inline_svg_keys.get(output) === key)) {
        return true;
      }
      return typeof output.getAttribute === "function" &&
        (output.getAttribute("data-typst-diagnostic") !== null || hasRenderPreviewOutput(output));
    };

    const release_claim = (
      element: HTMLElement,
      options: ClaimReleaseOptions = {},
    ): void => {
      if (
        options.deferToActiveRender === true &&
        active_render_requests.has(element)
      ) {
        // 同一节点的更新 run 已接管；旧调用返回 false 后的 release 不得取消它。
        return;
      }
      const native = native_preview_claims.get(element);
      const currentNative = native?.current() === true;
      const replayNative = options.rerender === true && currentNative;
      // A late host-side failed claim may settle just after mode release routed
      // this same live node back to KaTeX. Keep only its already verified replay scope.
      if (stopped || !currentNative || (!replayNative && options.deferToActiveRender !== true)) {
        native_preview_claims.delete(element);
      }
      const display = math_display_of(element);
      claimed_elements.delete(element);
      registry_claims.delete(element);
      registry_refresh_pending.delete(element);
      latest_registry_render.delete(element);
      forget_preview_history(element);
      mountedPackageRoutes.delete(element);
      claimed_protyle_roots.delete(element);
      forget_active_render_key(element);
      active_render_requests.delete(element);
      try {
        render_gate.invalidate(element);
      } catch (error) {
        console.warn("[typst] 取消在途公式渲染失败:", error);
      }
      // 这是真正的失效边界（宿主 release / 档位切换 / 卸载），不是 cleanup_claim_output
      // 的未提交清理：节点下次渲染会得到新的 consumerId，旧订阅只影响它自己。
      try {
        compile_scheduler.releaseConsumer(element);
      } catch (error) {
        console.warn("[typst] 释放公式调度消费者失败:", error);
      }
      clearRenderPreview(element, display);
      if (display === "block") {
        clearBlockPresentation(element);
      }
      clearGhost(element);
      element.removeAttribute("data-render-typst");
      element.removeAttribute(blockPresentationStateAttribute);
      // 宿主在 render=false 后同次调用 release：保留豁免，让随后的 KaTeX 可见；
      // 插件主动释放（档位切换/卸载）才清掉，避免属性残留。
      if (options.clearFallbackExemption === true) {
        element.removeAttribute(KATEX_FALLBACK_ATTR);
      }
      if (options.removeHostClaim === true) {
        element.removeAttribute("data-render");
      }
      if (options.rerender === true && element.isConnected) {
        if (native === undefined) host_math_render(element);
        else if (replayNative) host_math_render(element, {
          options: registry_replay_options(native.context), maxWidth: native.context.maxWidth === true,
        });
      }
    };

    release_claims = (options: ClaimReleaseOptions = {}) => {
      const elements = Array.from(new Set([...claimed_elements, ...native_preview_claims.keys()]));
      claimed_elements.clear();
      registry_claims.clear();
      // 按属性全量兜底：宿主 release 会清掉认领记录，留下仍在豁免状态的旧节点。
      if (options.clearFallbackExemption === true && typeof document.querySelectorAll === "function") {
        for (const element of Array.from(document.querySelectorAll<HTMLElement>(`[${KATEX_FALLBACK_ATTR}]`))) {
          if (!elements.includes(element)) {
            elements.push(element);
          }
        }
      }
      for (const element of elements) {
        try {
          release_claim(element, options);
        } catch (error) {
          console.warn("[typst] 释放公式认领失败:", error);
        }
      }
    };

    /**
     * destroy-protyle 的生命周期释放（E1-03.d1/d2/d3）。
     *
     * 销毁文档是真正的失效边界：对该 protyle 范围内已认领（已提交/KaTeX 豁免）
     * 或仍有在途渲染请求的节点执行 release_claim —— invalidate 会 abort 在途
     * request.signal，释放 scheduler consumer 会取消调度订阅，旧结果因
     * request.isCurrent()/cancelled 不再提交。不能像卸载那样调用全局
     * release_claims：其他页签/浮窗/导出容器的在途编译必须继续。也不走
     * cleanup_claim_output：它不是 consumer 生命周期信号（index-entry 有负向断言）。
     *
     * 归属判定（E1-03.d3）：
     * - 只认 protyle.wysiwyg.element 作为销毁范围。contentElement 是更外层的
     *   编辑器容器，拿它当 scope 会把范围放大到相邻子树；
     * - 实时最近的 .protyle-wysiwyg 根优先：节点还在某棵 wysiwyg 里时（哪怕整棵
     *   树已被宿主摘出文档、或节点刚被搬到另一个视图且尚未重新认领），只有这棵
     *   根落在本次销毁范围内才释放；属于别的视图就保持运行；
     * - 没有实时根（懒加载把节点单独摘出 DOM，只剩认领记录）时才用认领时记录的
     *   根，且只认落在销毁范围内的记录；
     * - 已断连又没有任何归属证据的节点不释放：断连加上有在途请求并不是“属于
     *   本次销毁”的证据——A/B 共享编译时摘出 B 会被误杀。缺 scope 时一律不回收；
     *   detached export-bake 没有认领记录，自然保持运行。
     */
    const release_destroyed_protyle_claims = (protyle: unknown): void => {
      const detail = protyle as { element?: Element; wysiwyg?: { element?: unknown } } | null | undefined;
      if (detail?.element) {
        retired_native_preview_owners.add(detail.element);
        for (const [element, native] of native_preview_claims) {
          if (native.owner === detail.element) release_claim(element, { removeHostClaim: true });
        }
      }
      const candidate = detail?.wysiwyg?.element;
      if (
        typeof candidate !== "object" || candidate === null ||
        typeof (candidate as Element).contains !== "function"
      ) {
        return;
      }
      const scope = candidate as Element;
      retired_scan_roots.add(scope);
      retire_code_previews(scope);
      if (typeof protyle === "object" && protyle !== null) retired_protyles.set(protyle, scope);
      const live_protyle_root = (element: HTMLElement): Element | null => {
        try {
          return element.closest?.(".protyle-wysiwyg") ?? null;
        } catch {
          return null;
        }
      };
      // 包含而非只比较相等：嵌套 wysiwyg 子树（如块引用预览）也属于被销毁的文档。
      const within_scope = (root: Element): boolean =>
        root === scope || scope.contains(root);
      scan_admission.removeWhere((element, work) => within_scope(live_protyle_root(element) ?? work.ownerRoot));
      for (const [root, timer] of retry_marked_roots) {
        if (!within_scope(root)) continue;
        clearTimeout(timer);
        pending_timers.delete(timer);
        retry_marked_roots.delete(root);
        root.removeAttribute("data-typst-retry");
      }
      const candidates = new Set<HTMLElement>();
      for (const element of claimed_elements) {
        candidates.add(element);
      }
      for (const element of registry_claims) {
        candidates.add(element);
      }
      for (const element of active_render_requests.keys()) {
        candidates.add(element);
      }
      for (const element of active_render_keys.keys()) {
        candidates.add(element);
      }
      for (const element of candidates) {
        if (stopped) {
          return;
        }
        const in_flight =
          active_render_requests.has(element) || active_render_keys.has(element);
        const claimed =
          claimed_elements.has(element) || registry_claims.has(element);
        if (!claimed && !in_flight) {
          // 只处理已认领或有在途请求的节点；其余节点没有需要释放的 consumer。
          continue;
        }
        // 实时根优先于旧认领记录：搬到别的视图、尚未重扫的节点不能被旧 A 清掉。
        // 没有实时根时才看认领记录，两条证据都没有就不释放。
        const evidence = live_protyle_root(element) ?? claimed_protyle_roots.get(element) ?? null;
        if (evidence === null || !within_scope(evidence)) {
          continue;
        }
        try {
          // 不采用“已接管则延后释放”的选项：要取消的正是该销毁范围内仍在途的
          // 那次请求；release_claim 内部会 invalidate → 释放 consumer → 清预览与标记。
          release_claim(element, { clearFallbackExemption: true });
        } catch (error) {
          console.warn("[typst] 释放销毁文档的公式认领失败:", error);
        }
      }
    };

    // registry 的 render：只有可视输出提交成功才返回 true；所有提前返回都清掉
    // 自己的标记与预览子树，让宿主在同一次 mathRender 调用里回退 KaTeX。
    /** 这些不是 worker 不可用，而是这一次呈现无法完成；必须显示原因而不是空 KaTeX。 */
    const isRecoverablePresentationFailure = (error: unknown): boolean => {
      const record = typeof error === "object" && error !== null
        ? error as { name?: unknown; code?: unknown } : null;
      const code = typeof record?.code === "string" ? record.code : "";
      return code === "unsupported-multipage" || code === "invalid-svg-metadata" ||
        code === "invalid-geometry" || record?.name === "SvgPresentationError";
    };
    const render_registry_call = async (
      context: MathRenderContext,
      call: RegistryRenderCall,
    ): Promise<boolean> => {
      const element = context?.element;
      if (stopped || !element || typeof element.tagName !== "string") {
        return false;
      }
      const native = native_preview_contexts.get(context);
      if (native !== undefined ? !native.current() : native_preview_content(element, context) !== null) return false;
      if (is_unclaimable_surface(element, context)) {
        mark_katex_fallback(element);
        return false;
      }
      const sourceAttribute = element.getAttribute("data-content");
      const embed = queryEmbedResultOf(element);
      const embedOwner = embed?.parentElement;
      const embedRoot = embed?.getAttribute?.("data-root-id");
      const isProjectionCurrent = native !== undefined ? () =>
        native.current() && element.getAttribute("data-content") === sourceAttribute : embed !== null ? () =>
        embed.isConnected === true && queryEmbedResultOf(element) === embed && embed.parentElement === embedOwner &&
        embed.getAttribute?.("data-root-id") === embedRoot && element.getAttribute("data-content") === sourceAttribute : undefined;
      const display = math_display_of(element, context);
      const explicit_surface = normalizeRenderSurface(context?.surface);
      const surface = resolveRenderSurface(context, element);
      const doc_mode: RenderDocMode = resolveRenderDocMode(context, element, surface);
      const allow_detached = explicit_surface === "export-bake";
      const external = context?.signal;
      const is_aborted = () =>
        external !== null && external !== undefined && external.aborted === true;
      if (is_aborted()) {
        // 编辑中宿主会取消上一渲染再发新请求：不要把旧请求的取消当失败回退 KaTeX，
        // 否则用户每次快速输入都可能看到“回退 KaTeX”通知并闪一下错误视图。
        if (is_formula_editing(element) && (claimed_elements.has(element) || registry_claims.has(element))) {
          return true;
        }
        cleanup_claim_output(element, display, null);
        mark_katex_fallback(element);
        return false;
      }
      const resolved = resolve_typst(element, context);
      if (resolved === null) {
        // 编辑中的半成品（例如只输入了 `\t{`）不能清空认领/回退 KaTeX；保持上次结果。
        if (is_formula_editing(element) && (claimed_elements.has(element) || registry_claims.has(element))) {
          const shadow = ensureEditingPreview(element, display);
          if (shadow !== null) {
            element.removeAttribute(KATEX_FALLBACK_ATTR);
            if (renderPreviewOutputOf(element, display) === null) {
              presentEmptyFormula(shadow, display, { hint: empty_formula_hint() });
            }
            claimed_elements.add(element);
            registry_claims.add(element);
            remember_claim_scope(element);
            return true;
          }
        }
        cleanup_claim_output(element, display, null);
        mark_katex_fallback(element);
        return false;
      }
      element.removeAttribute(KATEX_FALLBACK_ATTR);
      claimed_elements.add(element);
      registry_claims.add(element);
      remember_claim_scope(element);
      active_registry_renders.add(element);
      let aborted = false;
      const on_abort = () => {
        aborted = true;
        if (latest_registry_render.get(element) === call) render_gate.invalidate(element);
      };
      if (
        external !== null &&
        external !== undefined &&
        typeof external.addEventListener === "function"
      ) {
        external.addEventListener("abort", on_abort, { once: true });
      }
      try {
        const options = { context, resolved, allowDetached: allow_detached, isProjectionCurrent };
        const attempt = display === "block"
          ? await render_block_once(element, options)
          : await render_inline_once(element, options);
        const newer = latest_registry_render.get(element);
        // Even a plain formula can be replaced while its worker is busy. A false
        // result here makes the host release the new claim and write KaTeX.
        if (newer !== call && newer?.result) return newer.result;
        if (isProjectionCurrent?.() === false) return false;
        if (aborted || is_aborted() || attempt.status === "abandoned") {
          // 编辑中的取消通常意味着新的输入已经接管；返回 true 抑制宿主回退 KaTeX。
          // 只有退出编辑/无认领时才允许宿主走 fallback。
          if (is_formula_editing(element) && (claimed_elements.has(element) || registry_claims.has(element))) {
            return true;
          }
          mark_katex_fallback(element);
          return false;
        }
        // First-open mode can be reconciled by the host while the Worker runs.
        // Never inject cursor-only text into a pane that is now readonly.
        if (
          attempt.status === "committed" &&
          display === "inline" &&
          queryEmbedResultOf(element) === null &&
          doc_mode === "editable" &&
          isEditableRenderSurface(surface) &&
          resolveRenderDocMode(null, element, surface) === "editable"
        ) {
          try {
            context.applyInlineMathBoundaries?.();
          } catch (error) {
            console.warn("[typst] 行内公式光标边界处理失败:", error);
          }
        }
        return true;
      } catch (error) {
        const newer = latest_registry_render.get(element);
        if (newer !== call && newer?.result) return newer.result;
        // 0.1.4 真机：空页面/零尺寸/多页等呈现层失败时这里直接回退 KaTeX，宿主随后留下
        // 空 katex-display，块看起来“消失”。保留认领，优先上次结果，否则显示占位/诊断。
        const recoverable = isEmptyRenderFailure(error) || isRecoverablePresentationFailure(error);
        if (recoverable) {
          const key = last_good_keys.get(element) ?? previous_render_keys.get(element) ??
            latest_render_keys.get(element) ?? element.getAttribute("data-render-typst") ?? "typst-empty-output";
          let handled = false;
          if (isEmptyRenderFailure(error)) {
            const preserved = preserve_last_good_or_empty(element, display);
            if (preserved === "ghost") {
              element.removeAttribute("data-typst-empty-output");
              handled = true;
            } else if (preserved === "placeholder") {
              element.setAttribute("data-typst-empty-output", "1");
              handled = true;
            }
          } else {
            const recovered = ensureEditingPreview(element, display);
            if (recovered !== null) {
              element.removeAttribute("data-typst-empty-output");
              presentCompileDiagnostic(recovered, infrastructureOutcome(error), { display });
              handled = true;
            }
          }
          if (handled) {
            element.removeAttribute(KATEX_FALLBACK_ATTR);
            element.setAttribute("data-render-typst", key);
            claimed_elements.add(element);
            registry_claims.add(element);
            remember_claim_scope(element);
            if (empty_output_warned.get(element) !== key) {
              empty_output_warned.set(element, key);
              console.warn("[typst] 公式呈现失败，已保留占位/上次结果而不是回退空 KaTeX:", (error as Error)?.message ?? error);
            }
            return true;
          }
        }
        console.warn("[typst] 注册表渲染失败，回退 KaTeX:", error);
        claimed_elements.delete(element);
        registry_claims.delete(element);
        mark_katex_fallback(element);
        // 自愈：瞬时故障（如换池失败）恢复后重新接管该文档，避免整页停留在 KaTeX。
        // 同一文档 3 秒内最多重试一次，防止故障持续时形成死循环。
        schedule_registry_retry(element);
        return false;
      } finally {
        if (
          external !== null &&
          external !== undefined &&
          typeof external.removeEventListener === "function"
        ) {
          external.removeEventListener("abort", on_abort);
        }
      }
    };

    // A stale registry call returning false would ask the host to overwrite a newer SVG
    // with KaTeX. Reconcile superseded calls with the latest commit instead.
    const render_claim = (context: MathRenderContext): Promise<boolean> => {
      const element = context?.element;
      if (!element || stopped) return Promise.resolve(false);
      const call: RegistryRenderCall = { context, result: null, finished: false, presentationKey: null };
      registry_refresh_pending.delete(element);
      latest_registry_render.set(element, call);
      call.result = render_registry_call(context, call).finally(() => {
        call.finished = true;
        if (latest_registry_render.get(element) === call) active_registry_renders.delete(element);
      });
      return call.result;
    };

    // 修复链路 B1：v3.8.8 的 setHTML 先将内容写入 DOM，之后才派发 loaded-protyle-static，
    // 只靠事后 MutationObserver 永远收不到初始内容的"新增节点"记录，必须主动扫描存量节点。
    // 选择器匹配全部公式节点（不再用 \t 前缀过滤）：是否由 Typst 渲染交给 resolve_typst 判定，
    // 这样文档级 typst-math 开关才能接管不带前缀的公式；非目标节点在渲染函数首行即返回。
    const inline_selector = '[data-type~="inline-math"]';
    const block_selector = 'div.render-node[data-type="NodeMathBlock"]';

    // 已由宿主 registry 认领的节点不再走观察器扫描：两条路径的文档决策来源
    // 可能不同（context.docAttributes vs 活 DOM），重复调用会互相取消。
    const is_registry_claimed = (element: HTMLElement): boolean =>
      registry_claims.has(element);

    const registry_replay_options = (context: MathRenderContext): RegistryRenderOptions => {
      const { surface, rootID, docMode, docAttributes } = context;
      return {
        ...(surface === undefined ? {} : { surface }),
        ...(rootID === undefined ? {} : { rootID }),
        ...(docMode === undefined ? {} : { docMode }),
        ...(docAttributes === undefined ? {} : { docAttributes }),
      };
    };

    const replay_missing_registry_preview = (element: HTMLElement): void => {
      if (!registry_claims.has(element) || active_render_requests.has(element) || registry_refresh_pending.has(element) ||
          element.getAttribute("data-render") !== "true" || !element.hasAttribute("data-render-typst")) return;
      const previous = latest_registry_render.get(element);
      if (previous?.finished !== true || previous.presentationKey === null) return;
      if (renderPreviewOutputOf(element, math_display_of(element)) !== null || element.querySelector('.katex, .ft__error')) return;
      const options = registry_replay_options(previous.context);
      element.removeAttribute("data-render");
      if (!host_math_render(element, { options, maxWidth: previous.context.maxWidth === true })) {
        element.setAttribute("data-render", "true");
      }
    };

    const restore_switched_registry_claims = (root: HTMLElement): void => {
      for (const element of root.querySelectorAll<HTMLElement>('[data-render="true"][data-render-typst]')) {
        if (element.isConnected && scan_root_of(element) === root) replay_missing_registry_preview(element);
      }
    };

    const refresh_preset_presentations = (): void => {
      if (stopped) return;
      document.querySelectorAll<HTMLElement>(".protyle-wysiwyg").forEach((root) => {
        sync_typst_math_flag(root);
        scan_element(root);
      });
      const presetRevision = preset_all_layers;
      for (const element of [...registry_claims]) {
        const previous = latest_registry_render.get(element);
        if (native_preview_claims.get(element)?.current() === false ||
            !element.isConnected || element.getAttribute("data-content") === null || previous?.presentationKey == null ||
            (!previous.finished && previous.context.signal?.aborted) || registry_refresh_pending.has(element)) continue;
        const { maxWidth } = previous.context;
        const options = registry_replay_options(previous.context);
        // The original source and signal belonged to one host invocation. Read the live
        // DOM for comparison and let the host create a new context and fallback lane.
        const context = { ...options, element, maxWidth: maxWidth === true };
        const resolved = resolve_typst(element, context);
        if (resolved === null || is_unclaimable_surface(element, context)) continue;
        const display = math_display_of(element, previous.context);
        const compare = (plan: MathRenderPlan): void => {
          if (native_preview_claims.get(element)?.current() === false ||
              plan.key === previous.presentationKey || stopped || preset_all_layers !== presetRevision ||
              !element.isConnected || !registry_claims.has(element) || latest_registry_render.get(element) !== previous ||
              (!previous.finished && previous.context.signal?.aborted) || registry_refresh_pending.has(element)) return;
          // A claimed host node otherwise short-circuits on data-render. Keep its last-good
          // SVG, but report it as stale until the replacement starts/commits.
          const marker = element.getAttribute("data-render");
          registry_refresh_pending.add(element);
          element.removeAttribute("data-render");
          if (!host_math_render(element, { options, maxWidth: context.maxWidth })) {
            registry_refresh_pending.delete(element);
            if (marker !== null) element.setAttribute("data-render", marker);
          }
        };
        const plan = prepare_render_plan(element, display, resolved, { context });
        if (plan instanceof Promise) void plan.then(compare).catch((error) => console.warn("[typst] 预设刷新失败:", error));
        else compare(plan);
      }
    };

    /**
     * 重新载入预设并重扫所有视图（E3-01）。
     * 「只失效相关结果」由渲染键保证：键里只有 preamble 与该公式**引用到的宏值**，
     * 因此改一个没人用的宏，其它公式的缓存键不变、仍然命中。
     */
    const reload_presets = async (): Promise<{ fingerprint: string; macros: readonly string[] }> => {
      try {
        const saved = await this.loadData("presets.json");
        if (saved !== null && saved !== undefined) {
          const raw_json = typeof saved === "string" ? saved : JSON.stringify(saved);
          const layers = readPresetLayers(raw_json);
          if (layers !== null) {
            const resolved = resolvePresets(selectLayersForContext(layers, {}));
            preset_preamble = resolved.preamble;
            preset_all_layers = layers;
            preset_fingerprint = presetFingerprint(resolved);
            preset_macro_names = Object.keys(resolved.macros);
            preset_resolved_state = resolved;
            preset_macro_values = { ...resolved.macros };
          } else {
            console.warn("[typst] 预设数据无法识别，保持原状");
          }
        }
      } catch (error) {
        console.warn("[typst] 重新载入预设失败，保持原状:", error);
      }
      refresh_preset_presentations();
      return { fingerprint: preset_fingerprint, macros: preset_macro_names };
    };
    // 调试分发：按标签触发**真实菜单处理器**（只在 ?typst-debug=1 下）。上一次功能回退就出在处理器这层，
    // 但宿主菜单不可脚本化，所以这里复用 build_block_menu_items 构造同一批处理函数。
    if (typeof location !== "undefined" && new URLSearchParams(location.search).get("typst-debug") === "1") {
      publish_window_api("__typstNextPackages", {
        installed: () => (installed_packages_state.packages as (PackageIdentity & {sha256?:string})[]).map((item) => `${item.name ?? "?"}@${item.version ?? "?"}`),
        /** 某文档实际可见的包（文档级覆盖全局；冲突会明确报告）。 */
        visibleFor: (documentId: string | null) => {
          const records = (installed_packages_state.packages as { name?: string; version?: string; documentId?: string }[]).map((item) => ({
            name: item.name ?? "",
            version: item.version ?? "",
            ...(typeof item.documentId === "string" ? { documentId: item.documentId } : {}),
          }));
          const selection = selectPackagesForDocument(records, documentId);
          return { selection, text: describeVisiblePackages(selection, documentId) };
        },
        uninstall: (name:string,version:string,namespace?:string,documentId?:string) => uninstall_package(name,version,namespace,documentId),
        /** 安装：与设置面板同一路径（下载→解包→entrypoint→落盘）。 */
        install: (input: { namespace?: string; name: string; version: string; url: string; sha256: string; maxBytes?: number; documentId?:string }) =>
          install_selected_package(input),
      });
      publish_window_api("__typstNextFonts", {
        families: () => [...font_families],
        imported: () => imported_font_state.fonts.map((font) => font.family ?? font.fileName),
        /** 导入：base64 + 文件名（与设置面板同一套校验）；返回结果，不静默。 */
        importFont: (fileName: string, base64: string) => import_font_record(fileName, base64),
        /** 调试：直接跑一次覆盖解析，返回规模（用于排查"导入没带上覆盖"）。 */
        coverageOf: (base64: string) => {
          try {
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
            const coverage = readFontCoverage(bytes);
            return coverage === null
              ? { ok: false as const, bytes: bytes.byteLength }
              : { ok: true as const, bytes: bytes.byteLength, codepoints: coverage.codepoints.size, format: coverage.cmapFormat, ranges: compressRanges(coverage.codepoints).length };
          } catch (error) {
            return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
          }
        },
        /** 移除：幂等；返回移除后的数量。 */
        removeFont: async (fileName: string) => {
          const base = imported_font_state;
          const next = removeImportedFont(base, fileName);
          if (next.fonts.length === base.fonts.length) {
            return { ok: false as const, reason: t("index.fontNotFound") };
          }
          try {
            await save_imported_font_state(next, base);
          } catch (error) {
            return { ok: false as const, reason: `保存失败：${error instanceof Error ? error.message : String(error)}` };
          }
          return { ok: true as const, count: next.fonts.length, note: t("index.reloadPageToApply") };
        },
        lastWarning: () => last_glyph_warning,
        /** 与设置面板同一路径生成"字体现状"摘要（调试参数下可用）。 */
        summary: async (limitBytes = 40 * 1048576) => {
          try {
            const response = await fetch(versioned_asset_url("font-manifest.json"), { cache: "force-cache", redirect: "error" });
            if (!response.ok) return { ok: false as const, reason: `http-${response.status}` };
            const manifest = parseFontManifest(await response.text());
            if (manifest === null) return { ok: false as const, reason: "manifest-invalid" };
            const summary = formatFontBudgetSummary(manifest, limitBytes);
            return { ok: true as const, ...summary, totalBytes: manifest.totalBytes, count: manifest.count };
          } catch (error) {
            return { ok: false as const, reason: error instanceof Error ? error.message : String(error) };
          }
        },
        /** 用与渲染路径相同的索引判断缺字（调试参数下可用）。 */
        check: async (text: string) => {
          await ensure_font_coverage();
          if (font_coverage_index === null) return { ok: false as const, reason: "index-unavailable" };
          return {
            ok: true as const,
            missing: missingGlyphsWithImported(text, font_families, font_coverage_index, imported_fonts.active).map((m) => m.char),
          };
        },
      });
      publish_window_api("__typstErrors", typst_render_errors);
      publish_window_api("__typstNextTypstBlock", {
        lastStage: () => last_typst_block_stage,
        stats: () => ({ ...typst_block_refresh_stats }),
        exportSvg: (block: HTMLElement) => export_typst_block(block, "svg"),
        exportPng: (block: HTMLElement) => download_export_png(block, {
          containerSelector: "[data-typst-block-preview]",
          fileName: typstBlockExportFileName(block.getAttribute("data-node-id") ?? "", "png"),
        }),
        previewIds: () => [...preview_typst_block_ids],
        render: (block: Element) => render_typst_block_preview(block,true),
      });
      publish_window_api("__typstNextResources", {
        lastMissing: () => last_missing_resources,
        /** 调试：最近一次解析出的文档目录与当前候选（验证文档相对解析）。 */
        lastDocDir: () => last_resource_doc_dir,
        docDirOf: (docId: string) => resolve_doc_dir(docId),
        lastCheck: () => last_resource_check,
      });
      publish_window_api("__typstNextSettings", {
        /** 用与设置面板完全相同的保存路径写入 presets.json（调试参数下可用）。 */
        savePresets: (preamble: string, macros: string) => save_presets(preamble, macros),
        state: () => ({ preamble: preset_global_preamble, macros: preset_global_macros }),
      });
      publish_window_api("__typstNextMenu", {
        labels: () => {
          const captured: { label: string; click: () => void }[] = [];
          return { captured };
        },
        run: (element: HTMLElement, label: string) => {
          const items: { label: string; click: () => void }[] = [];
          build_block_menu_items({ addItem: (item) => items.push(item) }, element);
          const target = items.find((item) => item.label === label);
          if (target === undefined) {
            return { ok: false, reason: "no-such-item", available: items.map((item) => item.label) };
          }
          try {
            target.click();
            return { ok: true };
          } catch (error) {
            return { ok: false, reason: error instanceof Error ? error.message : String(error) };
          }
        },
        list: (element: HTMLElement) => {
          const items: { label: string; click: () => void }[] = [];
          build_block_menu_items({ addItem: (item) => items.push(item) }, element);
          return items.map((item) => item.label);
        },
      });
    }

    publish_window_api("__typstNextPresets", {
      reload: () => reload_presets(),
      state: () => ({ fingerprint: preset_fingerprint, macros: preset_macro_names, preamble: preset_preamble }),
      /** 调试：立即预热某元素的文档位置（与事件处理器同一条路径），返回解析结果。 */
      warm: async (element: Element | null) => {
        const docId = element === null ? null : docIdOf(element);
        if (docId === null) return { ok: false as const, reason: "no-doc-id" };
        const location = await resolve_doc_location(docId);
        return { ok: true as const, ...location };
      },
      /** 调试：某元素的作用域上下文与实际参与的层（验证文档/公式隔离用）。 */
      contextOf: (element: Element | null) => {
        const context = presetContextOf(element);
        const selected = selectLayersForContext(preset_all_layers, context);
        return {
          context,
          allLayers: preset_all_layers.map((layer) => ({ scope: layer.scope, target: layer.target ?? null })),
          selected: selected.map((layer) => ({ scope: layer.scope, target: layer.target ?? null })),
        };
      },
    });

    /** 只导出当前预览持有的公式。MathML 用已提交的同一份源代码编译图片。 */
    let capture_code_preview: (element:Element)=> Readonly<{host:HTMLElement;current:()=>boolean}>|null = ()=>null;
    const codePreviewSelector = "[data-typst-block-preview]";
    const current_math_output = (element: HTMLElement): Element | null => {
      if (!element.isConnected || !is_claim_rendered(element) || element.hasAttribute("data-typst-ghost") ||
          element.hasAttribute("data-typst-empty-output")) return null;
      const output = renderPreviewOutputOf(element, math_display_of(element));
      if (output === light_outputs.get(element)?.math) return output;
      return output === last_good_outputs.get(element) &&
        last_good_keys.get(element) === element.getAttribute("data-render-typst") &&
        last_good_sources.get(element) === (element.getAttribute("data-content") ?? "").trim() ? output : null;
    };
    const read_export_svg = (element: HTMLElement, containerSelector = "[data-typst-preview]") => {
      const svg = containerSelector === codePreviewSelector
        ? capture_code_preview(element)?.host.shadowRoot?.querySelector("svg")
        : current_math_output(element);
      return svg?.tagName.toLowerCase() === "svg" ? serialize_export_svg(element, svg) : null;
    };
    const serialize_export_svg = (element: HTMLElement, svg: Element) => {
      const serialized = new XMLSerializer().serializeToString(svg);
      const viewBox = svg.getAttribute("viewBox") ?? "";
      const parts = viewBox.trim().split(/[\s,]+/).map(Number);
      const width = parts.length === 4 && Number.isFinite(parts[2]) ? parts[2] : 0;
      const height = parts.length === 4 && Number.isFinite(parts[3]) ? parts[3] : 0;
      // 主题变量：先取元素自身，取不到再回落到 documentElement。
      // 代码块预览容器是运行时新建的节点，元素级计算样式可能拿不到 `--glyph_fill` 这类变量，
      // 否则 buildExportSvg 会抛 `unresolved-variable`（真机踩到）。
      const rootStyle = typeof document !== "undefined" && document.documentElement !== null
        ? getComputedStyle(document.documentElement)
        : null;
      const themeColors = readThemeColors((name) => {
        const own = getComputedStyle(element).getPropertyValue(name);
        if (typeof own === "string" && own.trim().length > 0) return own;
        return rootStyle === null ? "" : rootStyle.getPropertyValue(name);
      });
      return { svg: buildExportSvg(serialized, { colorMap: themeColors }), width, height };
    };
    // MathML has no SVG subtree. Compile its committed source in an isolated export
    // consumer, then sanitize off-screen so the visible preview never changes.
    const compile_light_export = async (element: HTMLElement) => {
      const light = light_outputs.get(element);
      const owner = mountedPackageRoutes.get(element);
      if (!light || !owner || current_math_output(element) !== light.math) return null;
      const { source, display, packageRoute } = light;
      const target = {};
      try {
        const outcome = await compile_scheduler.compile({
          target, revision: 1, priority: "export", key: "export-svg:" + light.key, source,
          execute: signal => run_compile(source, display, display === "inline", "math", signal, undefined, packageRoute),
        });
        if (outcome.status !== "success" || outcome.generation !== compile_scheduler.generation ||
            outcome.result.kind !== "success" || owner !== mountedPackageRoutes.get(element) ||
            current_math_output(element) !== light.math) return null;
        const root = document.createElement("div").attachShadow({ mode: "open" });
        const svg = mount_cached_svg_with_theme(root, outcome.result.svg);
        return serialize_export_svg(element, svg);
      } finally {
        compile_scheduler.releaseConsumer(target);
      }
    };
    const prepare_export_svg = (element: HTMLElement) =>
      light_outputs.has(element) ? compile_light_export(element) : read_export_svg(element);
    /** 生成 PNG（3x、透明）。失败返回 null，调用方据此降级到 SVG。 */
    const render_export_png = async (
      element: HTMLElement,
      options: {
        readonly scale?: number; readonly background?: string | null; readonly containerSelector?: string;
        /** Opt-in equation number baked into the exported copy only (E2-06/E4-02). */
        readonly equationNumber?: Readonly<{ number: string }> | null;
        /** #7：PNG 或 WebP；不支持时 rasterizePng 返回 null，由调用方明确提示。 */
        readonly mime?: "image/png" | "image/webp";
      } = {},
    ): Promise<{ png: Blob; svg: string; width: number; height: number; originalWidth: number } | null> => {
      const usesMathPreview=options.containerSelector===undefined||options.containerSelector==="[data-typst-preview]";
      const provenance=mountedPackageRoutes.get(element);
      const codeCurrent=options.containerSelector===codePreviewSelector?capture_code_preview(element):undefined;
      if(codeCurrent===null)return null;
      const output = usesMathPreview ? current_math_output(element) : null;
      const exported = usesMathPreview && light_outputs.has(element)
        ? await compile_light_export(element) : read_export_svg(element, options.containerSelector);
      if (exported === null || exported.width <= 0 || exported.height <= 0) return null;
      // The number is added to this copy only: the cached SVG and the on-screen
      // preview keep their original geometry.
      let svg = exported.svg, width = exported.width, height = exported.height;
      if (options.equationNumber) {
        const numbered = withEquationNumber(exported.svg, options.equationNumber.number);
        if (numbered.ok === false) return null;
        svg = numbered.svg; width = numbered.viewBox.width; height = numbered.viewBox.height;
      }
      const scale = options.scale ?? 3;
      const background = options.background ?? null;
      const themeColors = readThemeColors((name) => getComputedStyle(element).getPropertyValue(name));
      const svgWithSize = buildExportSvg(svg, { scale, colorMap: themeColors });
      const png = await rasterizePng(
        svgWithSize,
        { width: width * scale, height: height * scale, background, mime: options.mime ?? "image/png" },
        {
          createImage: () => new Image() as unknown as ReturnType<NonNullable<Parameters<typeof rasterizePng>[2]>["createImage"]>,
          createCanvas: () => document.createElement("canvas") as unknown as ReturnType<NonNullable<Parameters<typeof rasterizePng>[2]>["createCanvas"]>,
          createBlobUrl: (blob) => URL.createObjectURL(blob),
          revokeBlobUrl: (url) => URL.revokeObjectURL(url),
        },
      );
      if (codeCurrent?.current()===false ||
        (usesMathPreview && (provenance !== mountedPackageRoutes.get(element) || current_math_output(element) !== output)))return null;
      return png === null ? null : { png, svg, width, height, originalWidth: exported.width };
    };

    /** 生成并下载 PNG（3x，可选背景）。菜单与调试入口共用，**不依赖调试开关**。 */
    const download_export_png = async (
      element: HTMLElement,
      options: {
        readonly scale?: number; readonly background?: string | null;
        readonly containerSelector?: string;
        /** Opt-in equation number, forwarded to render_export_png unchanged. */
        readonly equationNumber?: { readonly number: string } | null;
        /** 覆盖默认文件名（代码块用 `typst-<blockId>.png`，而不是数学的 `typst-formula-*`）。 */
        readonly fileName?: string;
        /** #7：导出格式；WebP 不支持时返回 `webp-unavailable`，绝不把 PNG 当 WebP。 */
        readonly mime?: "image/png" | "image/webp";
      } = {},
    ): Promise<{ ok: boolean; fileName?: string; reason?: string; blob?: Blob }> => {
      const rendered = await render_export_png(element, options);
      const extension = options.mime === "image/webp" ? "webp" : "png";
      if (rendered === null) {
        return { ok: false, reason: options.mime === "image/webp" ? "webp-unavailable" : "png-unavailable" };
      }
      return { ...triggerDownload(rendered.png, options.fileName ?? exportFileName(rendered.svg, extension), {
        createObjectUrl: (blob) => URL.createObjectURL(blob),
        revokeObjectUrl: (url) => URL.revokeObjectURL(url),
        createAnchor: () => document.createElement("a"),
        appendToBody: (node) => { document.body.append(node as unknown as Node); },
      }), blob: rendered.png };
    };

    /** #7：面板“导出”菜单的 SVG 分支；与块菜单共用同一条序列化路径。 */
    const download_export_svg = async (element: HTMLElement): Promise<{ ok: boolean; fileName?: string; reason?: string; blob?: Blob }> => {
      const exported = light_outputs.has(element) ? await compile_light_export(element) : read_export_svg(element);
      if (exported === null) return { ok: false, reason: "no-render" };
      const blob = new Blob([exported.svg], { type: "image/svg+xml;charset=utf-8" });
      return { ...triggerDownload(blob, exportFileName(exported.svg, "svg"), {
        createObjectUrl: (value) => URL.createObjectURL(value),
        revokeObjectUrl: (url) => URL.revokeObjectURL(url),
        createAnchor: () => document.createElement("a"),
        appendToBody: (node) => { document.body.append(node as unknown as Node); },
      }), blob };
    };

    /** 导出完成后复制产物；SVG 作为文本，PNG/WebP 作为图像写入系统剪贴板。 */
    const copy_export_product = async (blob: Blob, format: ExportFormat): Promise<boolean> => {
      try {
        const clipboard = navigator.clipboard;
        if (clipboard === undefined || clipboard === null) return false;
        if (format === "svg") {
          if (typeof clipboard.writeText !== "function") return false;
          await clipboard.writeText(await blob.text());
          return true;
        }
        if (typeof clipboard.write !== "function" || typeof ClipboardItem !== "function") return false;
        await clipboard.write([new ClipboardItem({ [blob.type || "image/png"]: blob })]);
        return true;
      } catch {
        return false;
      }
    };
    const png_insert_owner_unavailable = t("index.cannot-verify-formula-and-document-ownership-reopen-export");

    /** 上传 PNG 到思源资源库，并把图片插入到该公式块之后。 */
    const save_png_to_assets = async (
      element: HTMLElement,
      options: {scale?:number;background?:string|null;equationNumber?:{number:string}|null} = {},
      opening_owner_current?: () => boolean,
    ): Promise<void> => {
      // Closing PNG options restores focus, which can synchronously rebind the target.
      if (opening_owner_current?.() === false) { showMessage(png_insert_owner_unavailable, 6000); return; }
      const block_id = element.getAttribute("data-node-id") ?? "";
      const parent = element.parentElement?.closest?.("[data-node-id]") ?? null;
      const parentID = parent?.getAttribute("data-node-id") ?? "";
      const source = element.getAttribute("data-content");
      const mountedScope=mountedPackageRoutes.get(element);
      const live = () => opening_owner_current?.() !== false && editable_mode_node(element) && is_block_math_element(element) &&
        mountedScope===mountedPackageRoutes.get(element) && mounted_package_scope_current(element) &&
        block_id !== "" && parentID !== "" && element.getAttribute("data-node-id") === block_id &&
        element.getAttribute("data-content") === source && element.parentElement?.closest?.("[data-node-id]") === parent &&
        parent?.getAttribute("data-node-id") === parentID;
      if (!live()) { showMessage(t("index.formula-changed-or-is-not-editable"), 6000); return; }
      const rendered = await render_export_png(element, options);
      if (rendered === null) {
        showMessage(t("index.pngRasterFailed"), 6000);
        return;
      }
      if (!live()) { showMessage(t("index.formula-changed-no-image-uploaded"), 6000); return; }
      // Measure the committed SVG or MathML itself. The block holder spans the full line.
      const rect = current_math_output(element)?.getBoundingClientRect?.();
      let display_width = rect && Number.isFinite(rect.width) && rect.width > 0 ? Math.round(rect.width) : null;
      // A numbered export is wider than the on-screen formula by the number
      // column. Keep the formula's visual scale by scaling the width with the
      // viewBox ratio instead of writing the un-numbered width, which would
      // letterbox the image.
      if (options.equationNumber) {
        display_width = numberedDisplayWidth(display_width, rendered.width, rendered.originalWidth);
      }
      const outcome = await savePngToAssets(
        { fileName: exportFileName(rendered.svg, "png"), png: rendered.png, blockId: block_id, displayWidth: display_width },
        {
          upload: (fileName, png) => withAbortScope({ timeoutMs: 15_000 }, async signal => {
            const form = new FormData();
            form.append("assetsDirPath", "/assets/");
            form.append("file[]", new File([png], fileName, { type: "image/png" }));
            const response = await fetch("/api/asset/upload", {
              method: "POST",
              headers: { Authorization: `Token ${(this as unknown as { token?: string }).token ?? ""}` },
              body: form, redirect: "error", credentials: "same-origin", signal,
            });
            if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };
            const path = uploadedFormulaPngPath(await response.json(), fileName);
            return path === null ? {ok:false,reason:"unconfirmed-upload"} : {ok:true,path};
          }),
          insertImage: async (id, assetPath, displayWidth) => {
            const post = createKernelPost(fetchPost as unknown as Parameters<typeof createKernelPost>[0]);
            // parentID 必须是**父块**（公式块是叶节点）；previousID 指定插在公式块之后。
            if (!live()) throw new Error(t("index.formula-changed-or-is-not-editable-2"));
            // 实测：SiYuan 只认 `{: style="width: …px;"}`，`{width="…px"}` 不生效。
            const suffix = displayWidth === null ? "" : `{: style="width: ${Math.round(displayWidth)}px;"}`;
            const receipt = await post("/api/block/insertBlock", {
              parentID,
              previousID: id,
              dataType: "markdown",
              data: `![](${assetPath})${suffix}`,
            });
            if (receipt.code !== 0) throw new Error(t("index.insertion-not-acknowledged"));
          },
        },
      );
      showMessage(
        outcome.status === "inserted" ? t("notice.imageInserted", { path: outcome.path })
          : outcome.status === "uploaded-not-inserted" ? t("notice.imagePending", { path: outcome.path, detail: exportFailureDetail(outcome.reason) })
          : t("notice.imageFailed", { detail: exportFailureDetail(outcome.reason) }),
        6000,
      );
    };

    // 调试入口只在显式打开调试参数时安装（生产默认不暴露写路径，复核 C8）。
    if (new URLSearchParams(location.search).get("typst-debug") === "1") {
      publish_window_api("__typstNextExport", {
        read: (element: HTMLElement) => prepare_export_svg(element),
        /** 下载路径复用同一份内容，返回值仅用于测试/诊断。 */
        downloadPng: (element: HTMLElement, options: { scale?: number; background?: string | null } = {}) => download_export_png(element, options),
        saveToAssets: (element: HTMLElement) => save_png_to_assets(element),
        /** 导出参数：供测试与菜单共用，证明"透明/背景、倍率"确实生效。 */
        downloadPngWith: (element: HTMLElement, options: { scale?: number; background?: string | null; equationNumber?: { number: string } | null }) => render_export_png(element, options).then((rendered) => {
          if (rendered === null) return { ok: false as const, reason: "png-unavailable" };
          return { ok: true as const, bytes: rendered.png.size, type: rendered.png.type, width: rendered.width, height: rendered.height };
        }),
        download: (element: HTMLElement, format: "svg" | "png") => {
          if (format === "svg" && light_outputs.has(element)) return download_export_svg(element);
          const exported = read_export_svg(element);
          if (exported === null) return { ok: false as const, reason: "no-render" };
          if (format === "svg") {
            return triggerDownload(new Blob([exported.svg], { type: "image/svg+xml;charset=utf-8" }), exportFileName(exported.svg, "svg"), {
              createObjectUrl: (blob) => URL.createObjectURL(blob),
              revokeObjectUrl: (url) => URL.revokeObjectURL(url),
              createAnchor: () => document.createElement("a"),
              appendToBody: (node) => { document.body.append(node as unknown as Node); },
            });
          }
          return { ok: false as const, reason: "png-needs-async" };
        },
      });
    }

    type MathScan = { readonly display: "inline" | "block"; ownerRoot: Element; readonly via: "scan" | "mutation" };
    const active_scan_checks = new WeakMap<HTMLElement, (display: MathScan["display"]) => boolean>();
    const scan_admission = new ScanAdmission<HTMLElement, MathScan>({
      limit: 8,
      isSuperseded: (_previous, next, element) => active_scan_checks.get(element)?.(next.display) === false,
      run: async (element, work, signal) => {
        const root = scan_root_of(element);
        if (stopped || signal.aborted || !element.isConnected || root === null || !root.isConnected ||
            is_retired_scan_root(root) || is_registry_claimed(element) || is_unclaimable_surface(element) ||
            (registry_supported && queryEmbedResultOf(element) !== null)) return;
        // While waiting in the backlog a node can move between editors. Remember
        // where this attempt started, in case its subtree later detaches by itself.
        work.ownerRoot = root;
        const resolved = resolve_typst(element);
        const presets = preset_all_layers;
        const fonts = font_families;
        const docId = renderDocumentId(element);
        const formulaId = element.getAttribute("data-node-id");
        const surface = resolveRenderSurface(null, element);
        const isCurrent = (display = work.display) => {
          const currentRoot = scan_root_of(element);
          if (signal.aborted || stopped || !element.isConnected || currentRoot === null || !currentRoot.isConnected ||
              is_retired_scan_root(currentRoot) || display !== work.display || renderDocumentId(element) !== docId ||
              element.getAttribute("data-node-id") !== formulaId || resolveRenderSurface(null, element) !== surface ||
              is_unclaimable_surface(element) || preset_all_layers !== presets || font_families !== fonts) return false;
          const now = resolve_typst(element);
          return now?.decision === resolved?.decision && now?.content === resolved?.content && now?.raw === resolved?.raw;
        };
        active_scan_checks.set(element, isCurrent);
        try {
          const render = work.display === "block" ? render_block_once : render_inline_once;
          await render(element, { resolved, scan: { signal, isCurrent } });
        } catch (error) {
          if (!signal.aborted && !stopped) {
            note_typst_render_error(work.via, error);
            console.warn(`[typst] ${work.via} render rejected:`, error);
          }
        } finally {
          if (active_scan_checks.get(element) === isCurrent) active_scan_checks.delete(element);
        }
      },
    });
    stop_scan_admission = () => scan_admission.dispose();
    const enqueue_scan = (element: HTMLElement, display: MathScan["display"], via: MathScan["via"]): void => {
      // 编辑中也必须实时渲染：每次输入都要编译，成功立即呈现，失败由余辉策略承接。
      const root = scan_root_of(element);
      // The host owns projected formulas when a registry exists; a scanner
      // has no source-attribute snapshot and must not paint over its choice.
      if (root === null || is_retired_scan_root(root) || is_registry_claimed(element) || is_unclaimable_surface(element) ||
          (registry_supported && queryEmbedResultOf(element) !== null)) return;
      scan_admission.request(element, { display, ownerRoot: root, via });
    };
    const scan_element = (root: ParentNode) => {
      if (stopped) {
        return;
      }
      if (!root || typeof (root as Element).querySelectorAll !== "function") {
        return;
      }
      const inline = Array.from(
        root.querySelectorAll<HTMLElement>(inline_selector),
      ).filter(
        (element) =>
          !is_registry_claimed(element) &&
          !is_unclaimable_surface(element),
      );
      const block = Array.from(
        root.querySelectorAll<HTMLElement>(block_selector),
      ).filter(
        (element) =>
          !is_registry_claimed(element) &&
          !is_unclaimable_surface(element),
      );
      const root_elem = root as Element;
      if (
        root_elem.matches &&
        root_elem.matches(block_selector) &&
        !is_registry_claimed(root_elem as HTMLElement) &&
        !is_unclaimable_surface(root_elem as HTMLElement)
      ) {
        block.push(root_elem as HTMLElement);
      }
      if (inline.length + block.length === 0) {
        return;
      }
      for (const element of inline) enqueue_scan(element, "inline", "scan");
      for (const element of block) enqueue_scan(element, "block", "scan");
    };

    /**
     * 公式节点被宿主重建（编辑提交、懒加载回填、克隆重置）后，插件容器可能已经不在，
     * 但 `data-render-typst`/`data-render` 标记还在：宿主会按 `data-render` 跳过它，
     * 观察器又可能因为键未变而停在"已认领但无输出"的状态，用户看到的就是公式消失/空白。
     *
     * 这里只做 fail-safe 的自愈：仍被本插件认领、仍在同一可编辑 root、没有在途渲染时，
     * 清掉宿主孤立的 `data-render` 并重新入队扫描；不写内核、不碰其它节点。
     */
    const heal_missing_claimed_preview = (element: HTMLElement): void => {
      if (stopped) return;
      if (!element.isConnected || !claimed_elements.has(element)) return;
      const display = math_display_of(element);
      if (renderPreviewOutputOf(element, display) !== null) {
        preview_heal_attempts.delete(element);
        return;
      }
      if (native_preview_claims.get(element)?.current() === true) return;
      const source = (element.getAttribute("data-content") ?? "").trim();
      // 焦点从下一个块按 ↑ 进入公式块时，宿主也会把预览换成 KaTeX 占位；
      // 此时 data-editing 可能为 null。只要当前源仍等于最后一次成功源，就安全挂回 last-good。
      if (mounted_package_scope_current(element) && last_good_sources.get(element) === source) {
        const key = last_good_keys.get(element) ?? previous_render_keys.get(element) ??
          element.getAttribute("data-render-typst");
        const cached = key === null ? undefined : lru_cache.get(key);
        if (key !== null && cached !== undefined) {
          const shadow = ensureEditingPreview(element, display);
          if (shadow !== null) {
            try {
              const svg = mount_cached_svg_with_theme(shadow, cached);
              last_good_outputs.set(element, svg);
              if (display === "inline") inline_svg_keys.set(svg, key);
              clearGhost(element);
              element.removeAttribute("data-typst-empty-output");
              element.setAttribute("data-render-typst", key);
              claimed_elements.add(element);
              remember_claim_scope(element);
              preview_heal_attempts.delete(element);
              return;
            } catch { /* fall through to re-render */ }
          }
        }
      }
      const root = scan_root_of(element);
      if (root === null || is_retired_scan_root(root) || is_unclaimable_surface(element) ||
          !mounted_package_scope_current(element)) return;
      const attempts = (preview_heal_attempts.get(element) ?? 0) + 1;
      if (attempts > 3) return;
      preview_heal_attempts.set(element, attempts);
      // 普通扫描会跳过 registry 节点，缓存未命中时沿用宿主的文档决策重渲。
      if (is_registry_claimed(element)) {
        replay_missing_registry_preview(element);
        return;
      }
      // 宿主重建后可能只留下 data-render=true；不清掉它，宿主下一次 mathRender 会继续跳过。
      // 在途渲染也要清：此时预览已经不在，宿主标记只会阻止恢复。
      if (element.getAttribute("data-render") === "true") {
        element.removeAttribute("data-render");
      }
      if (active_render_requests.has(element) || registry_refresh_pending.has(element)) return;
      enqueue_scan(element, display, "mutation");
    };

    const process_mutations = (records: MutationRecord[]) => {
      const mutations = records.filter((mutation) => !isOwnedPreviewMutation(mutation));
      // console.log("Observed mutations:", mutations.length);
      // console.log(mutations);
      const mut_elems = mutations.filter(
        (m) => m.target.nodeType === Node.ELEMENT_NODE,
      );
      // 移动块、撤销或粘贴都可能在列表等嵌套容器中克隆公式。克隆保留
      // data-render 和预览按钮，但不复制 ShadowRoot。只检查新增子树及其自身。
      const added_inline_elems: HTMLElement[] = [];
      const added_block_elems: HTMLElement[] = [];
      for (const mutation of mut_elems) {
        if (mutation.type !== "childList") continue;
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE || !node.isConnected) continue;
          const added = node as HTMLElement;
          if (added.matches(inline_selector)) added_inline_elems.push(added);
          if (added.matches(block_selector)) added_block_elems.push(added);
          if (!added.firstElementChild) continue;
          for (const formula of added.querySelectorAll<HTMLElement>(`${inline_selector}, ${block_selector}`)) {
            (is_inline_math_element(formula) ? added_inline_elems : added_block_elems).push(formula);
          }
        }
      }
      const elements = Array.from(
        new Set(
          mutations
            .filter(
              (mutation) =>
                mutation.type === "childList" &&
                mutation.target.nodeType === Node.ELEMENT_NODE,
            )
            .map((mutation) => mutation.target as HTMLElement),
        ),
      );
      const normal_inline = elements.filter(
        (elem) => is_inline_math_element(elem),
      );
      const normal_block = elements.filter(
        (element) => element.getAttribute("data-type") === "NodeMathBlock",
      );
      // 用 flatMap + 显式非空判断，避免把 parentElement 的可空性带进后续 filter。
      const normal_first_block = elements
        .flatMap((element) => (element.parentElement === null ? [] : [element.parentElement]))
        .filter(
          (element) => element.getAttribute("data-type") === "NodeMathBlock",
        );
      const normal_second_block = elements
        .flatMap((element) => {
          const parent = element.parentElement;
          return parent === null || parent.parentElement === null ? [] : [parent.parentElement];
        })
        .filter(
          (element) => element.getAttribute("data-type") === "NodeMathBlock",
        );
      const attribute_changed_elems = mutations
        .filter((m) => m.type === "attributes")
        .map((m) => m.target as HTMLElement);
      for (const element of new Set(attribute_changed_elems)) {
        if (element.classList.contains("protyle-wysiwyg")) scan_element(element);
      }
      const final_inline = new Set(
        normal_inline
          .concat(added_inline_elems)
          .concat(
            attribute_changed_elems.filter(
              (elem) => is_inline_math_element(elem),
            ),
          ),
      );
      const final_block = new Set(
        normal_block
          .concat(normal_first_block)
          .concat(normal_second_block)
          .concat(added_block_elems)
          .concat(
            attribute_changed_elems.filter(
              (elem) => elem.getAttribute("data-type") === "NodeMathBlock",
            ),
          ),
      );
      // 输入时宿主会重绘为 KaTeX；先临时挂回上次成功 SVG 避免闪错，随后立即入队重编译。
      // 成功结果马上覆盖；失败按 ghost 保留 last-good（置灰），绝不冻结实时渲染。
      for (const element of final_inline) restore_editing_preview(element, "inline");
      for (const element of final_block) restore_editing_preview(element, "block");
      for (const element of final_inline) enqueue_scan(element, "inline", "mutation");
      for (const element of final_block) enqueue_scan(element, "block", "mutation");
      // 宿主重建预览容器后，节点可能仍带旧认领标记；单独走一次自愈（有输出即 no-op）。
      for (const element of final_inline) heal_missing_claimed_preview(element);
      for (const element of final_block) heal_missing_claimed_preview(element);
      // 公式源变化（宿主编辑提交/外部写入）时捕获检查点；控制器自己按间隔去抖。
      for (const element of attribute_changed_elems) {
        if (!is_inline_math_element(element) && !is_block_math_element(element)) continue;
        try {
          const request = readFormulaCapture(element, document);
          if (request !== null) history_capture.offer(request);
        } catch (error) {
          console.warn("[typst] 公式历史捕获读取失败:", error);
        }
      }
    };

    /** E3-06：变更批次里刷新代码块预览（只处理"处于预览且源码变化"的块）。 */
    const refresh_typst_block_previews = (p: any): void => {
      typst_block_refresh_stats.calls += 1;
      const root = p?.wysiwyg?.element ?? p?.contentElement ?? null;
      if (root === null) return;
      for(const [block,record] of codePreviews){
        if(!block.isConnected || (root.contains(block)&&!record.current()))retire_code_preview(block,record);
      }
      typst_block_refresh_stats.marked += mark_typst_blocks(root);
      for (const block of Array.from((root as Element).querySelectorAll?.('div.code-block[data-typst-block="1"]') ?? [])) {
        const detectedNow = detectTypstBlock(block as unknown as Parameters<typeof detectTypstBlock>[0]);
        if (detectedNow.ok !== true) continue;
        const isPreview = preview_typst_block_ids.has(detectedNow.nodeId);
        if (isPreview&&block.getAttribute(typstBlockViewAttribute)!=="preview")block.setAttribute(typstBlockViewAttribute,"preview");
        if (isPreview&&!codePreviews.get(block)?.current()) {
          typst_block_refresh_stats.rerendered += 1;
          void render_typst_block_preview(block);
        }
      }
    };

    const admitOutlineNode = (node: HTMLElement): boolean => !is_unclaimable_surface(node) && queryEmbedResultOf(node) === null;
    const openEquationBlock = (id: string): boolean => {
      if (stopped || !/^\d{14}-[a-z0-9]{7}$/.test(id)) return false;
      try {
        const host = window as unknown as {openFileByURL?: (uri:string)=>boolean};
        if (host.openFileByURL?.(`siyuan://blocks/${id}`) === true) return true;
        if (mobile_frontend && typeof siyuanApi.openMobileFileById === "function") {
          siyuanApi.openMobileFileById(this.app, id, ["cb-get-context", "cb-get-hl"]);
          return true;
        }
        if (!mobile_frontend && typeof siyuanApi.openTab === "function") {
          void siyuanApi.openTab({app:this.app, doc:{id, action:["cb-get-context","cb-get-hl"]}})
            .catch(() => { if (!stopped) showMessage(t("dialog.formulaIndex.stale"), 4000); });
          return true;
        }
      } catch { return false; }
      return false;
    };
    const refresh_numbers = (root?: HTMLElement) => {
      if (root?.querySelectorAll && !is_retired_scan_root(root)) equationSession?.refresh(root);
    };
    const attach_observer = (p: any) => {
      if (stopped || !p?.contentElement || is_retired_scan_root(p.wysiwyg?.element ?? p.contentElement) || protyle_observer_map.has(p)) {
        return;
      }
      const observer = new MutationObserver((mutations) => {
        if (stopped || protyle_observer_map.get(p) !== observer || is_retired_scan_root(p.wysiwyg?.element ?? p.contentElement)) {
          return;
        }
        // Check the unmodified clone before numbering or preview rendering touches it.
        native_editor.reconcileReplacements(p, mutations);
        if (mutations.some(affectsEquationDisplay)) refresh_numbers(p.wysiwyg?.element);
        mutations = mutations.filter(m => m.type !== "characterData" && m.attributeName !== "data-id");
        if (!mutations.length) return;
        // 标记段落可能被编辑（增删开关），每批变更同步一次开关状态
        sync_typst_math_flag_of_protyle(p);
        // E3-06：代码块内容可能被编辑 → 标记并让"处于预览且源码变了"的块重编译。
        // 单独 try 包住：这段出错不能连带跳过下面的数学块重扫。
        try {
          refresh_typst_block_previews(p);
        } catch (block_refresh_error) {
          console.warn("[typst] 代码块预览刷新失败:", block_refresh_error);
        }
        if (privateStartupPackages.size!==0 && mutations.some(m=>m.type==="childList" ||
            m.attributeName==="data-doc-id" || m.attributeName==="data-node-id" || m.attributeName==="data-root-id")) {
          let invalidated=false;
          for (const element of claimed_elements) {
            if(mountedPackageRoutes.has(element)&&p.contentElement.contains(element)&&!mounted_package_scope_current(element)) {
              release_claim(element,{removeHostClaim:true});
              invalidated=true;
            }
          }
          if(invalidated)scan_element(p.wysiwyg?.element??p.contentElement);
        }
        const renderChanges = mutations.filter(m => m.attributeName !== equationLabelAttribute &&
          m.attributeName !== equationStyleAttribute && m.attributeName !== equationRefAttribute && m.attributeName !== referenceTemplateAttribute && m.attributeName !== "data-type" && m.attributeName !== "data-subtype");
        if (renderChanges.length) process_mutations(renderChanges);
        // 编辑器关闭时宿主移除 data-editing：清余辉并重扫一次，让最终源渲染/错误呈现。
        if (mutations.some((m) => m.type === "attributes" && m.attributeName === "data-editing")) {
          const root = p.wysiwyg?.element ?? p.contentElement;
          if (root) {
            for (const ghost of Array.from((root as HTMLElement).querySelectorAll?.(`[${ghostAttribute}]`) ?? []) as HTMLElement[]) {
              clearGhost(ghost);
              // registry 宿主不会因为这次属性变化自动重渲；直接重放一次，才能从余辉进入最终诊断/结果。
              const previous = latest_registry_render.get(ghost);
              if (registry_claims.has(ghost) && previous?.context !== undefined) {
                ghost.removeAttribute("data-render");
                const context = { ...previous.context, element: ghost, signal: new AbortController().signal };
                void render_claim(context).catch(() => undefined);
              }
            }
            // registry 节点已单独 replay；其余节点仍要扫，scan 对 registry claim 会自行跳过。
            scan_element(root);
          }
        }
      });
      observer.observe(p.contentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
        attributeFilter: ["data-id", "data-content", "data-node-id", "data-editing", documentModeAttributes.typst, documentModeAttributes.katex,
          "data-typst-block-page-height","data-doc-id","data-root-id", "data-type", "data-subtype",
          equationStyleAttribute, equationLabelAttribute, equationRefAttribute, referenceTemplateAttribute],
      });
      const outer=p.contentElement.closest?.(".protyle");
      if(outer&&outer!==p.contentElement){
        observer.observe(outer,{attributes:true,attributeFilter:["data-node-id","data-doc-id"]});
      }
      protyle_observer_map.set(p, observer);
      refresh_numbers(p.wysiwyg?.element);
    };

    // ---- 数学渲染器注册表适配（patched SiYuan，见 siyuan-patch 的 math-renderer-registry）----
    // patched 版 SiYuan 的 mathRender 会在同步过滤阶段询问 canRender：
    // 认领后置 data-render 并跳过 KaTeX——KaTeX 的 CSS/JS 完全不加载（零渲染冗余）。
    // 官方版思源无此 API，自动回退到上面的观察器 DOM 接管路径。
    const registry_api = this as any;
    const registry_supported =
      typeof registry_api.registerMathRenderer === "function" &&
      typeof registry_api.unregisterMathRenderer === "function";
    // patched 宿主存在时，全局默认档的编译失败交给宿主同次调用回退 KaTeX；
    // 官方版没有 registry，保留可见诊断，避免节点直接空白。
    fallback_global_errors = registry_supported;
    if (registry_supported) {
      registry_api.registerMathRenderer("siyuan-typst-math", {
        canRender: (context: MathRenderContext) => {
          if (stopped || !context?.element) {
            return false;
          }
          if (is_unclaimable_surface(context.element, context)) {
            return false;
          }
          const resolved = resolve_typst(context.element, context);
          if (resolved === null) {
            if (is_formula_editing(context.element) &&
                (claimed_elements.has(context.element) || registry_claims.has(context.element))) {
              return true;
            }
            expose_block_katex_override(context.element);
            return false;
          }
          const display = math_display_of(context.element, context);
          const docId = renderDocumentId(context.element, context);
          const preset = presetForElement(context.element, resolved.content, presetContextOf(context.element, docId));
          const render_key = scopedRenderKey(createRenderKey(
            display,
            resolved.raw,
            resolved.content,
            resolved.decision,
            render_key_presentation(context.element, context),
            preset,
          ),package_route_of(context.element,context));
          if (!preset_all_layers.some((layer) => layer.target?.kind === "notebook") &&
              katex_fallback_keys.get(context.element) === render_key) {
            // 同一渲染键已交给 KaTeX：保持豁免，避免档位往返时旧 KaTeX 输出被隐藏。
            mark_katex_fallback(context.element);
            return false;
          }
          const nativeContent = native_preview_content(context.element, context);
          if (nativeContent !== null) remember_native_preview(context, nativeContent);
          else native_preview_claims.delete(context.element);
          context.element.removeAttribute(KATEX_FALLBACK_ATTR);
          claimed_elements.add(context.element);
          registry_claims.add(context.element);
          remember_claim_scope(context.element);
          return true;
        },
        render: (context: MathRenderContext) => render_claim(context),
        isRendered: (element: HTMLElement) => is_claim_rendered(element),
        release: (element: HTMLElement) =>
          release_claim(element, { deferToActiveRender: true }),
      });
      console.log("[typst] 已注册数学渲染器（KaTeX 零开销模式）");
    }

    /**
     * E3-06：标记页面上的 typst 代码块（`data-typst-block="1"`），让用户与后续渲染一眼可辨。
     * 只做标记与识别，**不改动代码块本身的编辑体验**（不迁移、不取代）。
     */
    const mark_typst_blocks = (root: Element | null): number => {
      if (root === null || typeof (root as Element).querySelectorAll !== "function") return 0;
      let marked = 0;
      for (const node of Array.from((root as Element).querySelectorAll('div.code-block[data-type="NodeCodeBlock"]'))) {
        const detected = detectTypstBlock(node as unknown as Parameters<typeof detectTypstBlock>[0]);
        if (detected.ok === true) {
          node.setAttribute("data-typst-block", "1");
          marked += 1;
        } else if (node.hasAttribute("data-typst-block")) {
          node.removeAttribute("data-typst-block");
        }
      }
      return marked;
    };

    /**
     * E3-06：为 typst 代码块渲染预览（源/预览切换）。
     * 走**独立的渲染键**（`typst-block-render/v1`）与独立的文档源码，不复用数学模板。
     */
    /**
     * 处于"预览"状态的代码块 nodeId。
     * 必要性（真机踩到）：SiYuan 在块内容更新后会**重建 DOM**，元素上的 view 属性随之丢失；
     * 只把状态放在属性上会导致"一编辑就退回源码"。这里按 nodeId 记住，重建后自动恢复。
     */
    const preview_typst_block_ids = new Set<string>();
    type CodePreview = {
      host:HTMLElement; root:Element|null; key:string; current:()=>boolean;
      cancel:AbortController; phase:"pending"|"rendered"|"failed";
    };
    const codePreviews=new Map<Element,CodePreview>();
    const retire_code_preview=(block:Element,record:CodePreview)=>{
      if(codePreviews.get(block)!==record)return;
      codePreviews.delete(block);
      record.cancel.abort();
      record.host.remove();
    };
    retire_code_previews=(scope?:Element)=>{
      for(const [block,record] of codePreviews){
        const owner=scan_root_of(block)??record.root;
        if(scope===undefined||(owner!==null&&(owner===scope||scope.contains(owner))))retire_code_preview(block,record);
      }
      if(scope===undefined)preview_typst_block_ids.clear();
    };
    capture_code_preview=(block:Element)=>{
      const record=codePreviews.get(block);
      if(record?.phase!=="rendered"||!record.current())return null;
      return {host:record.host,current:()=>codePreviews.get(block)===record&&record.phase==="rendered"&&record.current()};
    };
    /** 最近一次代码块预览渲染的阶段记录（调试入口读它定位t("index.previewEmpty")）。 */
    let last_typst_block_stage: { nodeId: string; stage: string; detail?: string } = { nodeId: "", stage: "idle" };
    const typst_block_refresh_stats = { calls: 0, marked: 0, rerendered: 0, lastError: "" };
    const note_typst_block_stage = (nodeId: string, stage: string, detail?: string): void => {
      last_typst_block_stage = { nodeId, stage, ...(detail === undefined ? {} : { detail }) };
    };
    const detect_code_preview=(block:Element)=>detectTypstBlock(block as unknown as Parameters<typeof detectTypstBlock>[0]);
    const render_typst_block_preview = async (block: Element,force=false): Promise<void> => {
      if(stopped)return;
      const previous=codePreviews.get(block);
      const detected=detect_code_preview(block);
      if(detected.ok!==true){
        if(previous)retire_code_preview(block,previous);
        note_typst_block_stage("","detect-failed",detected.reason);
        return;
      }
      const nodeId=detected.nodeId;
      if(preview_typst_block_ids.has(nodeId)&&block.getAttribute(typstBlockViewAttribute)!=="preview"){
        block.setAttribute(typstBlockViewAttribute,"preview");
      }
      const root=scan_root_of(block);
      if(!block.isConnected||is_retired_scan_root(root)||normalizeTypstBlockView(block.getAttribute(typstBlockViewAttribute))!=="preview"){
        if(previous)retire_code_preview(block,previous);
        return;
      }
      const rawHeight=block.getAttribute("data-typst-block-page-height");
      const pageHeightPt=rawHeight===null?NaN:Number.parseFloat(rawHeight);
      const resolveRoute=()=>scan_root_of(block)===null?null:package_route_of(block);
      const route=resolveRoute();
      const owner=docIdOf(block);
      const request=buildTypstBlockPreviewRequest({source:detected.source,pageWidthPt:720,
        pageHeightPt:Number.isFinite(pageHeightPt)&&pageHeightPt>0?pageHeightPt:null,
        themeVersion:RENDER_THEME_VERSION,fontStack:[...font_families]});
      if(!isTypstBlockRenderKey(request.renderKey))return;
      const key=scopedRenderKey(request.renderKey,route);
      if(!force&&previous?.key===key&&previous.current())return;
      if(previous)retire_code_preview(block,previous);
      const stray=Array.from(block.children).find(child=>child.getAttribute("data-typst-block-preview")==="1");
      stray?.remove();
      const host=document.createElement("div");
      host.setAttribute("data-typst-block-preview","1");
      host.setAttribute("style","margin:4px 0;overflow:auto;");
      host.setAttribute("data-typst-block-key",request.renderKey.slice(0,32));
      block.append(host);
      const shadow=host.attachShadow({mode:"open"});
      const cancel=new AbortController();
      const target={};
      const record:CodePreview={host,root,key,cancel,phase:"pending",current:()=>{
        if(stopped||cancel.signal.aborted||codePreviews.get(block)!==record||!block.isConnected||
          !block.contains(host)||scan_root_of(block)!==root||is_retired_scan_root(root)||docIdOf(block)!==owner||
          resolveRoute()?.key!==route?.key||block.getAttribute(typstBlockViewAttribute)!=="preview"||
          block.getAttribute("data-typst-block-page-height")!==rawHeight)return false;
        const now=detect_code_preview(block);
        return now.ok===true&&now.nodeId===nodeId&&now.source===detected.source;
      }};
      codePreviews.set(block,record);
      note_typst_block_stage(nodeId,"compiling");
      try {
        const scheduled=await compile_scheduler.compile({target,revision:1,key,source:request.documentSource,priority:"visible",
          execute:signal=>dispatch_compile({source:request.documentSource,display:"block",baseline:false,sourceKind:"document"},signal,route)},cancel.signal);
        if(!record.current())return;
        if(scheduled.status!=="success"||scheduled.result.kind==="cancelled"){
          // Do not turn scheduler backpressure into an observer-driven retry loop.
          record.phase="failed";
          note_typst_block_stage(nodeId,"cancelled");
          return;
        }
        const outcome=scheduled.result;
        if(outcome.kind==="compile-error"){
          shadow.replaceChildren();
          presentCompileDiagnostic(shadow as unknown as ShadowRoot,outcome.outcome);
          record.phase="failed";
          note_typst_block_stage(nodeId,"compile-error");
          return;
        }
        const mountedSvg=mountSanitizedSvg(shadow as unknown as HTMLElement,outcome.svg);
        try {applyBlockPresentationTheme(mountedSvg as unknown as Parameters<typeof applyBlockPresentationTheme>[0]);}
        catch(themeError){console.warn("[typst] 代码块预览主题映射失败:",themeError);}
        record.phase="rendered";
        note_typst_block_stage(nodeId,"rendered");
      }catch(error){
        if(!record.current())return;
        // A failed request must be visible without leaving a downloadable old SVG.
        shadow.replaceChildren();
        presentCompileDiagnostic(shadow, infrastructureOutcome(error));
        record.phase="failed";
        note_typst_block_stage(nodeId,"threw",error instanceof Error?error.message:String(error));
        console.warn("[typst] 代码块预览渲染失败:",error);
      }finally{
        compile_scheduler.releaseConsumer(target);
        if(codePreviews.get(block)===record&&!record.current())retire_code_preview(block,record);
      }
    };

    /** 点击语言标签切换源/预览（代码块内容编辑不受影响）。 */
    const on_typst_block_language_click = (event: Event): void => {
      if (stopped) return;
      const target = event.target as Element | null;
      const label = target?.closest?.(".protyle-action__language") ?? null;
      if (label === null) return;
      const block = label.closest?.('div.code-block[data-type="NodeCodeBlock"]') ?? null;
      if (block === null) return;
      if (detectTypstBlock(block as unknown as Parameters<typeof detectTypstBlock>[0]).ok !== true) return;
      const next = toggleTypstBlockView(normalizeTypstBlockView(block.getAttribute(typstBlockViewAttribute)));
      const nodeId = block.getAttribute("data-node-id") ?? "";
      if (next === "preview") preview_typst_block_ids.add(nodeId);
      else preview_typst_block_ids.delete(nodeId);
      block.setAttribute(typstBlockViewAttribute, next);
      void render_typst_block_preview(block);
      showMessage(next === "preview" ? t("index.switchedToPreview") : t("index.switchedToSource"), 2500);
    };

    const on_loaded_protyle_static = (event: any) => {
      if (stopped) {
        return;
      }
      const p = event.detail?.protyle;
      if (!p) return;
      const freshRoot = p.wysiwyg?.element as Element | undefined;
      if (freshRoot !== undefined) {
        if (retired_protyles.get(p) === freshRoot) return;
        retired_scan_roots.delete(freshRoot);
      }
      remember_protyle_root(p);
      remember_doc_root(p);
      sync_typst_math_flag_of_protyle(p);
      attach_observer(p);
      // 存量扫描：事件派发时内容已在 DOM 中
      scan_element(p.wysiwyg?.element ?? p.contentElement);
      const root = p.wysiwyg?.element ?? p.contentElement ?? null;
      mark_typst_blocks(root);
      for (const block of Array.from((root as Element | null)?.querySelectorAll?.('div.code-block[data-typst-block="1"]') ?? [])) {
        const detected = detectTypstBlock(block as unknown as Parameters<typeof detectTypstBlock>[0]);
        if (detected.ok === true && preview_typst_block_ids.has(detected.nodeId)) {
          (block as Element).setAttribute(typstBlockViewAttribute, "preview");
        }
        void render_typst_block_preview(block as Element);
      }
      // 预热文档位置（目录 + 笔记本 id）：文档层/笔记本层预设与文档相对资源解析都依赖它。
      // 预热完成后会重扫一次，让作用域真正生效（渲染路径本身保持同步）。
      warm_document_location(p.wysiwyg?.element ?? p.contentElement ?? null);
    };
    this.eventBus.on("loaded-protyle-static", on_loaded_protyle_static);
    // 事件委托：点击语言标签切换源/预览（只对 typst 代码块生效）。
    stop_event_subscriptions.add(installFormulaCopy(document));
    stop_event_subscriptions.add(installFormulaSelectionKeys(document, root => protyle_roots.get(root)));
    document.addEventListener("click", on_typst_block_language_click, true);
    typst_block_click_handler = on_typst_block_language_click;
    track_event_unsubscribe("loaded-protyle-static", on_loaded_protyle_static);

    // 滚动懒加载（CB_GET_APPEND / CB_GET_BEFORE）走该事件，动态内容同样需要扫描
    const on_loaded_protyle_dynamic = (event: any) => {
      if (stopped) {
        return;
      }
      const p = event.detail?.protyle;
      if (p?.wysiwyg?.element && !is_retired_scan_root(p.wysiwyg.element)) {
        remember_protyle_root(p);
        remember_doc_root(p);
        sync_typst_math_flag_of_protyle(p);
        attach_observer(p);
        scan_element(p.wysiwyg.element);
      }
    };
    this.eventBus.on("loaded-protyle-dynamic", on_loaded_protyle_dynamic);
    track_event_unsubscribe("loaded-protyle-dynamic", on_loaded_protyle_dynamic);

    // 兜底：启动时恢复的页签，其 loaded-protyle-static 在插件就绪前已派发（链路 B2），
    // 用户切入页签时补挂观察器并扫描
    const on_switch_protyle = (event: any) => {
      if (stopped) {
        return;
      }
      const p = event.detail?.protyle;
      if (!p || is_retired_scan_root(p.wysiwyg?.element ?? p.contentElement ?? null)) {
        return;
      }
      remember_protyle_root(p);
      remember_doc_root(p);
      sync_typst_math_flag_of_protyle(p);
      attach_observer(p);
      refresh_numbers(p.wysiwyg?.element);
      if (p.wysiwyg?.element instanceof HTMLElement) restore_switched_registry_claims(p.wysiwyg.element);
      scan_element(p.wysiwyg?.element ?? p.contentElement);
    };
    this.eventBus.on("switch-protyle", on_switch_protyle);
    track_event_unsubscribe("switch-protyle", on_switch_protyle);

    const forget_doc_root = (root: HTMLElement): void => {
      const id = root_doc_ids.get(root);
      if (id === undefined) return;
      const views = doc_root_map.get(id);
      views?.delete(root);
      if (views?.size === 0) doc_root_map.delete(id);
      root_doc_ids.delete(root);
    };
    const remember_doc_root = (p: any) => {
      const rootId = p?.block?.rootID;
      const element = p?.wysiwyg?.element;
      if (typeof rootId !== "string" || !rootId || !(element instanceof HTMLElement) || root_doc_ids.get(element) === rootId) return;
      forget_doc_root(element);
      if (!doc_root_map.has(rootId)) doc_root_map.set(rootId,new Set());
      doc_root_map.get(rootId)?.add(element);
      root_doc_ids.set(element,rootId);
      tags?.rescan();
    };
    const document_mode_roots = (id: string): HTMLElement[] => {
      const roots = new Set<HTMLElement>();
      for (const root of doc_root_map.get(id) ?? []) {
        const actual = docIdOf(root);
        if (!root.isConnected || is_retired_scan_root(root) || (actual !== null && actual !== id)) forget_doc_root(root);
        else roots.add(root);
      }
      // Pages restored before the plugin registered may not have emitted an event.
      for (const root of document.querySelectorAll<HTMLElement>(".protyle-wysiwyg")) {
        if (root.isConnected && docIdOf(root) === id && !is_retired_scan_root(root)) roots.add(root);
      }
      return [...roots];
    };
    const mode_document_id = (element: HTMLElement): string | null => {
      const root = element.closest<HTMLElement>(".protyle-wysiwyg");
      return docIdOf(element) ?? (root === null ? null : root_doc_ids.get(root) ?? null);
    };

    async function renderDetached(content:string,display:"block"|"inline",signal:AbortSignal) {
      // Standalone content has no notebook scope. Never resolve note assets or packages for it.
      const {source} = prepareMathSource({content, display, raw:false, fonts:font_families});
      const target = {};
      try {
        const scheduled = await compile_scheduler.compile({
          target, revision:1, priority:"visible", source, key:JSON.stringify(["standalone", display, source]),
          execute: owned => run_compile(source, display, display === "inline", "math", owned),
        }, signal);
        if (stopped || signal.aborted || scheduled.status !== "success" ||
            scheduled.generation !== compile_scheduler.generation || scheduled.result.kind !== "success") return null;
        const result = scheduled.result;
        const svg = mountSanitizedSvg(document.createElement("div"), result.svg);
        applyBlockPresentationTheme(svg);
        apply_inline_svg_size(svg, display === "block",
          result.inlineBaselineEm === null ? null : result.inlineBaselineEm * blockPresentationUnitsPerEm);
        if (display === "block") svg.style.cssText = "display:block;margin:0 auto";
        return svg;
      } finally {
        compile_scheduler.releaseConsumer(target);
      }
    }
    async function renderTag(source:string,signal:AbortSignal) {
      if (tagEngine()==="typst") return renderDetached(source,"inline",signal);
      const renderer=await prepareNativeKatexExport(document,readExportKatexSettings(window),signal);
      const fragment=document.createElement("template");
      fragment.innerHTML=renderer.render(source,false).mathml;
      for (const bold of fragment.content.querySelectorAll<MathMLElement>('[mathvariant="bold"]')) bold.style.fontWeight="700";
      return fragment.content.firstElementChild;
    }
    const structure = createTagSession({
      format:()=>tagFormat, engine:tagEngine, render:renderTag,
      doc:document, catalog:()=>tagTypes, english:tagEnglish, docId:mode_document_id,
      jump:openEquationBlock, error:text=>showMessage(text,5000,"error"),
    });
    tags = structure;
    stop_event_subscriptions.add(()=>structure.dispose());
    const referencePost = createKernelPost(fetchPost as unknown as Parameters<typeof createKernelPost>[0]);
    const equations = createEquationSession({document, post:referencePost, templates, referenceTemplate:templates.referenceTemplate, admit:admitOutlineNode, documentId:mode_document_id, openBlock:openEquationBlock});
    equationSession = equations;
    if (document.defaultView?.addEventListener) {
      tracker = installKeywordTracker(document, {
        documentId: mode_document_id, defaultTypst: is_typst_doc_root, decode,
        admit: admitOutlineNode, openBlock: openEquationBlock, probe: probe_expression,
        preview(element) {
          if (element.hasAttribute("data-typst-ghost") || active_render_requests.has(element)) return null;
          const output = renderPreviewOutputOf(element, math_display_of(element));
          const resolved = resolve_typst(element);
          if (!output || !resolved || resolved.raw) return null;
          const light = light_outputs.get(element);
          const saved = light?.math === output ? light.content :
            last_good_outputs.get(element) === output ? last_good_sources.get(element) : undefined;
          if (saved == null || saved.trim() !== element.getAttribute("data-content")?.trim()) return null;
          return { output, source: resolved.content };
        },
      });
    }
    const onEquationTransaction = (event: CustomEvent) => {
      if (event.detail?.cmd === "transactions") { tracker?.invalidate(); structure.transaction(event.detail); }
      equations.transaction(event.detail);
    };
    this.eventBus.on("ws-main", onEquationTransaction);
    track_event_unsubscribe("ws-main", onEquationTransaction);
    const syncIndexes = () => { tracker?.invalidate(); structure.invalidate(); equations.sync(); };
    this.eventBus.on("sync-end", syncIndexes);
    track_event_unsubscribe("sync-end", syncIndexes);

    const editable_mode_node = (element: HTMLElement): boolean => {
      const surface = resolveRenderSurface(null,element);
      return !stopped && element.isConnected && !is_retired_scan_root(scan_root_of(element)) &&
        !is_unclaimable_surface(element) && !native_preview_claims.has(element) && queryEmbedResultOf(element) === null &&
        resolveRenderDocMode(null,element,surface) === "editable";
    };
    const mirror_mode_attributes = (element: HTMLElement, state: DocumentModeState): void => {
      for (const mode of ["typst","katex"] as const) {
        const name = documentModeAttributes[mode];
        if (state.conflict || state.mode === mode) element.setAttribute(name,"1");
        else element.removeAttribute(name);
      }
    };
    const refresh_mode_math = (element: HTMLElement, before: ResolvedTypstSource | null,
      context: MathRenderContext | undefined, state?: DocumentModeState): void => {
      if (!editable_mode_node(element)) return;
      const options = context ? registry_replay_options(context) : {};
      if (state !== undefined) {
        const attrs = {...options.docAttributes};
        for (const mode of ["typst","katex"] as const) {
          const name = documentModeAttributes[mode];
          if (state.conflict || state.mode === mode) attrs[name] = "1";
          else delete attrs[name];
        }
        options.docAttributes = attrs;
      }
      const after = resolve_typst(element,{...options,element});
      if (before?.decision === after?.decision && before?.raw === after?.raw && before?.content === after?.content) {
        if (after === null) expose_block_katex_override(element);
        return;
      }
      release_claim(element,{removeHostClaim:true,clearFallbackExemption:true});
      if (after === null) mark_katex_fallback(element);
      if (registry_supported || after === null) {
        host_math_render(element,{options,maxWidth:context?.maxWidth === true});
      }
    };
    const apply_confirmed_document_mode = (root: HTMLElement,state: DocumentModeState): void => {
      if (!editable_mode_node(root)) return;
      const formulas=Array.from(root.querySelectorAll<HTMLElement>(`${block_selector}, ${inline_selector}`))
        .filter(element=>scan_root_of(element)===root && editable_mode_node(element))
        .map(element=>{
          const context=latest_registry_render.get(element)?.context;
          return {element,context,before:resolve_typst(element,context)};
        });
      mirror_mode_attributes(root,state);
      sync_typst_math_flag(root);
      for (const {element,context,before} of formulas) refresh_mode_math(element,before,context,state);
      scan_element(root);
    };
    const apply_confirmed_block_mode = (element: HTMLElement,state: DocumentModeState): void => {
      if (!editable_mode_node(element)) return;
      const context=latest_registry_render.get(element)?.context;
      const before=resolve_typst(element,context);
      mirror_mode_attributes(element,state);
      refresh_mode_math(element,before,context);
      scan_element(element);
    };
    const mode_block_targets = (docId: string,blockId: string): HTMLElement[] => document_mode_roots(docId).flatMap(root=>
      [...root.querySelectorAll<HTMLElement>(block_selector)].filter(element=>scan_root_of(element)===root &&
        element.getAttribute("data-node-id")===blockId && editable_mode_node(element)));
    const mode_sync_key = (docId: string,blockId?: string): string => `${docId}/${blockId ?? ""}`;
    const signal_mode = (docId: string, mode: DocumentMode, blockId?: string): void => {
      publishDocumentModeSignal((() => { try { return window.localStorage; } catch { return null; } })(),
        {docId,mode,at:Date.now(), ...(blockId === undefined ? {} : {blockId})});
    };
    const reconcile_mode_signal = (docId: string, blockId?: string): void => {
      if (stopped) return;
      const key = mode_sync_key(docId, blockId);
      // Keep the invalidation even if the last pane just closed: another
      // instance may mount before the outstanding confirmation arrives.
      if (pending_mode_writes.has(key)) {
        dirty_mode_reads.add(key);
        return;
      }
      const targets = blockId === undefined ? document_mode_roots(docId) : mode_block_targets(docId,blockId);
      if (targets.length === 0) return;
      const revision = {};
      pending_mode_reads.set(key,revision);
      const mode_host = createDocumentModeHost(createKernelPost(fetchPost as unknown as Parameters<typeof createKernelPost>[0]));
      void mode_host.readMode(blockId ?? docId)
        .then(state => {
          if (stopped || pending_mode_reads.get(key) !== revision) return;
          if (blockId === undefined) {
            for (const root of document_mode_roots(docId)) apply_confirmed_document_mode(root,state);
          } else {
            for (const block of mode_block_targets(docId,blockId)) apply_confirmed_block_mode(block,state);
          }
        })
        .catch(() => { /* Keep the last confirmed state on failed readback. */ })
        .finally(() => { if (pending_mode_reads.get(key) === revision) pending_mode_reads.delete(key); });
    };
    const finish_mode_write = (docId: string,blockId?: string): void => {
      const key = mode_sync_key(docId,blockId);
      pending_mode_writes.delete(key);
      if (dirty_mode_reads.delete(key)) reconcile_mode_signal(docId,blockId);
    };

    // 文档菜单三态（E2-01）：跟随全局 / 本文件强制 Typst / 本文件强制 KaTeX。
    // 只写文档属性（互斥由 features/document-mode 保证），随后重扫该 protyle。
    type EnginePlan = Awaited<ReturnType<ExportPipelineOptions["createPlan"]>>;
    type PreparedFormula = ExportPlan & {debug(signal:AbortSignal):Promise<DebugResult>};
    const createExportPlan = async (docId: string, attrs: Parameters<ExportPipelineOptions["createPlan"]>[1],
      typstMarker: boolean, unavailable: Set<string>, signal: AbortSignal, savedSource = false
    ): Promise<Omit<EnginePlan, "prepare"> & {
      prepare(formula:ExportFormula, signal:AbortSignal):Promise<PreparedFormula>;
    }> => {
      const packageRoute=routeForDocument(docId);
      const mode = render_mode;
      const layers = preset_all_layers;
      const fonts = [...font_families];
      const fontState = font_families;
      const katexSettings = readExportKatexSettings(window);
      const hashKey = async (value:string) => {
        const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
        return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
      };
      const katexSettingsKey=await hashKey(katexSettings);
      throwIfAborted(signal);
      let location: DocLocation | null = null;
      let locationRead: Promise<{dir:string;box:string}> | null = null;
      const neededLocation = (check:AbortSignal) => locationRead ??= withAbortScope({ parents: [check], timeoutMs: 12_000 }, async boundedSignal => {
        const picked=await fetch_doc_location(docId,boundedSignal,true);
        throwIfAborted(check);
        if (!picked.dir || !picked.box) throw new FormulaExportFailure("context");
        location=picked;
        return {dir:picked.dir,box:picked.box};
      });
      let katex: Promise<Awaited<ReturnType<typeof prepareNativeKatexExport>>> | null = null;
      let katexReady: Awaited<ReturnType<typeof prepareNativeKatexExport>> | null = null;
      const fallbackGlobal = fallback_global_errors;
      let workerGeneration: number | null = null;
      const capturedResourceBytes = new Map<string,Uint8Array>();
      type ResourceGraph = Awaited<ReturnType<typeof load_formula_resources>>;
      type CapturedGraph = Pick<ResourceGraph,"resources"|"origins"> & {refs:readonly ResourceLiteral[];identity:string};
      const capturedGraphs = new Map<string,CapturedGraph>();
      const graphByFormula = new Map<string,CapturedGraph>();
      const missingGraphs = new Set<string>();
      const graphIdentity = (graph:ResourceGraph) => JSON.stringify([
        [...graph.origins].sort(([a],[b])=>a<b?-1:a>b?1:0),
        graph.resources.map(({path,sha256})=>[path,sha256]).sort(([a],[b])=>a<b?-1:a>b?1:0),
      ]);
      const graphFailed = (graph:ResourceGraph) => Boolean(graph.missing.length || graph.rejected.length || graph.blocked.length);
      const maxDependencyBytes = 16 * 1024 * 1024;
      let bytesRead = 0, readAttempts = 0;
      const configCurrent = () => {
        if (stopped || render_mode !== mode || preset_all_layers !== layers || font_families !== fontState ||
            fallback_global_errors !== fallbackGlobal || (workerGeneration!==null && compile_scheduler.generation!==workerGeneration) ||
            readExportKatexSettings(window) !== katexSettings) throw new FormulaExportFailure("stale");
        katexReady?.assertCurrent();
      };
      const resourceBudget = (check:AbortSignal,cache:Map<string,Uint8Array>) => ({
        cache,
        reserve(cap = 4 * 1024 * 1024) {
          const available = Math.min(cap,maxDependencyBytes-bytesRead);
          if (readAttempts>=128 || available<=0) throw new FormulaExportFailure("budget");
          ++readAttempts;
          bytesRead += available;
          return available;
        },
        async read(response:Response,ceiling:number) {
          const data = await readBoundedExportResponse(response,ceiling,check);
          bytesRead -= ceiling-data.byteLength;
          return data;
        },
      });
      const exportKatexFor = (check:AbortSignal) => katex ??= prepareNativeKatexExport(document,katexSettings,check)
        .then(renderer=>{katexReady=renderer;return renderer;});
      const resolveEngine = (source:string, block:Readonly<{typstOverride?:string;katexOverride?:string}>) => {
        const wrapped=source.trimEnd();
        if (wrapped.startsWith("\\traw{") && wrapped.endsWith("}")) return {content:wrapped.slice(6,-1),raw:true,decision:"raw-prefix"} as const;
        if (wrapped.startsWith("\\t{") && wrapped.endsWith("}")) return {content:wrapped.slice(3,-1),raw:false,decision:"t-prefix"} as const;
        const state = readBlockOverride({"custom-katexmath":block.katexOverride,"custom-typstmath":block.typstOverride});
        if (state.override==='katex') return null;
        if (state.override==='typst') return {content:source,raw:false,decision:"block-attribute"} as const;
        if (isAttributeEnabled(attrs.katexOverride)) return null;
        const decision = isAttributeEnabled(attrs.typstOverride) ? "doc-attribute" : typstMarker ? "doc-marker" :
          mode === "typst-first" ? "global-default" : null;
        return decision === null ? null : {content:source,raw:false,decision} as const;
      };
      return {
        async prepare(formula, check) {
          configCurrent();
          throwIfAborted(check);
          if (unavailable.has(formula.id)) throw new FormulaExportFailure("context");
          const display=formula.display;
          const hostLute = (window as unknown as { Lute?: {UnEscapeHTMLStr?: (s:string)=>string} }).Lute;
          const source = savedSource ? formula.source : typeof hostLute?.UnEscapeHTMLStr === 'function' ? hostLute.UnEscapeHTMLStr(formula.source) : decode(formula.source);
          const resolved = resolveEngine(formula.source,formula);
          if (resolved === null) {
            const renderer = await exportKatexFor(check);
            return {key:await hashKey(createCompileContextKey({source,display,mode:"math",engine:"katex",engineVersion:renderer.version,
              output:"mathml-core-v1", surface:"document-export",engineEpoch:renderer.epoch,macros:katexSettingsKey})),
              async debug(){return katexDebug(()=>renderer.check(source,display==='block'));},
              async render(){return renderer.render(source,display==='block');}};
          }
          const content = savedSource ? resolved.content : decode(resolved.content);
          let fallbackRenderer: Awaited<ReturnType<typeof prepareNativeKatexExport>> | null = null;
          if (fallbackGlobal && resolved.decision==='global-default') {
            try {fallbackRenderer=await exportKatexFor(check);} catch {throwIfAborted(check);}
          }
          const notebook = layers.some(layer=>layer.target?.kind==='notebook') ? (await neededLocation(check)).box : undefined;
          const preset = presetForElement(null,content,{documentId:docId,notebookId:notebook,
            ...(display==='block' && formula.blockId ? {formulaId:formula.blockId} : {})});
          const prepared=prepareMathSource({content,raw:resolved.raw,display,preamble:preset.preamble,fonts,processor:preset.processor});
          const refs=collectResourceLiterals(prepared.source).filter(ref=>ref.path!==workerMainSourceFilename&&!(ref.module&&ref.path.startsWith("@")));
          if (refs.length>128) throw new FormulaExportFailure("budget");
          let resources: FormulaResources = [];
          if (refs.length!==0) {
            const graphKey=JSON.stringify(refs.map(({path,module})=>[path,module]));
            if (missingGraphs.has(graphKey)) throw new FormulaExportFailure("resource");
            let graph=capturedGraphs.get(graphKey);
            if (!graph) {
              throwIfAborted(check);
              const read=await load_formula_resources(refs,(await neededLocation(check)).dir,check,resourceBudget(check,capturedResourceBytes));
              if (read.budgetExceeded) throw new FormulaExportFailure("budget");
              if (graphFailed(read)) {missingGraphs.add(graphKey);throw new FormulaExportFailure("resource");}
              graph={refs,identity:graphIdentity(read),resources:read.resources,origins:read.origins};
              capturedGraphs.set(graphKey,graph);
            }
            graphByFormula.set(formula.id,graph);
            resources=graph.resources;
          }
          configCurrent();
          const baseKey=scopedRenderKey(createRenderKey(display,resolved.raw,resolved.content,resolved.decision,{surface:"document-export",maxWidth:false},preset),packageRoute);
          const key=await hashKey(createCompileContextKey({source:prepared.source,display,mode:resolved.raw?"raw":"math",surface:"document-export",
            engine:"typst",output:"static-svg-v1",baseKey:resource_render_key(baseKey,resources),
            ...(fallbackRenderer?{fallbackEngine:fallbackRenderer.version,fallbackEpoch:fallbackRenderer.epoch,katexSettingsKey}:{})}));
          const compile = async (taskSignal:AbortSignal) => {
            configCurrent();
            const target = {};
            let result;
            try {
              const scheduled = await compile_scheduler.compile({target,revision:1,key,source:prepared.source,priority:"export",
                execute:ownedSignal=>run_compile(prepared.source,display,display==='inline'&&!resolved.raw,resolved.raw?'raw':'math',ownedSignal,resources,packageRoute)},taskSignal);
              throwIfAborted(taskSignal);
              configCurrent();
              if (scheduled.status!=="success" || scheduled.generation!==compile_scheduler.generation || scheduled.result.kind==='cancelled') {
                note_typst_render_error("document-export-scheduler",new Error(scheduled.status));
                throw new FormulaExportFailure("compile");
              }
              workerGeneration=scheduled.generation;
              result=scheduled.result;
            } finally { compile_scheduler.releaseConsumer(target); }
            return result;
          };
          return {key,async debug(taskSignal) {
            const result = await compile(taskSignal);
            if (result.kind==="compile-error" && result.outcome.status!=="compile-error") {
              return {status:"unavailable",reason:"compiler-unavailable"};
            }
            const items = result.kind==="compile-error" ? result.outcome.diagnostics : result.diagnostics ?? [];
            const context = {composedSource:prepared.source,userOffset:prepared.userOffset,insertions:prepared.insertions,userLength:content.length};
            return typstDebug(result.kind==="compile-error", items.map(item=>locateCompileDiagnostic(item,context)));
          },async render(taskSignal) {
            const result = await compile(taskSignal);
            if (result.kind==='compile-error') {
              if (fallbackRenderer) return fallbackRenderer.render(source,display==='block');
              throw new FormulaExportFailure("compile");
            }
            const sanitized=sanitizeSvg(result.svg,{themeStyle:"none"});
            if (sanitized.ok !== true) {
              note_typst_render_error("document-export-svg",new Error(sanitized.reason));
              throw new FormulaExportFailure("presentation");
            }
            if (!sanitized.element) throw new FormulaExportFailure("presentation");
            // Use the same filtered tree as the visible native presenter. No
            // removed nodes are reattached; the packager checks it a second time.
            const svg = document.importNode(sanitized.element,true);
            if (display==='block' && !resolved.raw) {
              const host = document.createElement("div");
              host.style.cssText="position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none";
              const root=host.attachShadow({mode:"closed"});
              root.append(svg);
              document.body.append(host);
              try {
                const layout=layoutBlockMathSvg(svg,{unitsPerEm:blockPresentationUnitsPerEm});
                if (layout.status==='invalid' || layout.status==='unmeasured') throw new FormulaExportFailure("presentation");
              } finally {host.remove();}
            }
            const box=svg.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
            if (!box || box.length!==4 || !box.every(Number.isFinite) || box[2]<=0 || box[3]<=0) throw new FormulaExportFailure("presentation");
            // Typst output is in its intrinsic color space, independent of a live theme.
            const svgText = new XMLSerializer().serializeToString(svg);
            return {svg:svgText,width:box[2],height:box[3],...(display==='inline' && result.inlineBaselineEm!==null && Number.isFinite(result.inlineBaselineEm)?{baselineEm:result.inlineBaselineEm}:{})};
          }};
        },
        async assertCurrent(check) {
          configCurrent();
          if (location) {
            const current=await withAbortScope({ parents: [check], timeoutMs: 12_000 }, bounded => fetch_doc_location(docId,bounded,true));
            throwIfAborted(check);
            if (current.dir!==location.dir || current.box!==location.box) throw new FormulaExportFailure("stale");
            bytesRead=0;
            readAttempts=0;
            // Fresh kernel reads for the whole captured graph, not just each
            // formula's direct imports. The cache shares this recheck's bytes
            // across graphs; it never reuses bytes from the first pass.
            const recheckedBytes=new Map<string,Uint8Array>();
            for (const saved of capturedGraphs.values()) {
              const latest=await load_formula_resources(saved.refs,current.dir,check,resourceBudget(check,recheckedBytes));
              if (latest.budgetExceeded || graphFailed(latest) || graphIdentity(latest)!==saved.identity) throw new FormulaExportFailure("stale");
            }
          }
          configCurrent();
        },
        assertPublication:configCurrent,
        *resourceVersions(formulaIds) {
          const graphs = new Set(formulaIds.map(id=>graphByFormula.get(id)));
          for (const graph of graphs) {
            if (!graph) continue;
            // Join by VFS path only within each graph. Refuse ambiguous or
            // incomplete joins rather than letting either side win by order.
            const origins = new Map(graph.origins);
            if (origins.size !== graph.origins.length || origins.size !== graph.resources.length) throw new FormulaExportFailure("stale");
            for (const {path,sha256} of graph.resources) {
              const origin = origins.get(path);
              if (!origin) throw new FormulaExportFailure("stale");
              origins.delete(path);
              // Restore the prefix stripped from the admitted kernel path.
              // Re-normalizing the suffix could collapse a literal data/ segment.
              yield [`data/${origin}`,sha256] as const;
            }
          }
        },
      };
    };
    const exportReferences = {resolve:equations.resolveExport!, templates:()=>templates};
    const exporter = createPortableDocumentExporter({document, references:exportReferences, navigation:structure.navigation, createPlan: (capture, attrs, signal) =>
      createExportPlan(capture.snapshot.docId, attrs, !!capture.typstMarker,
        new Set(capture.issues.filter(x=>x.code==='math-source-encoding').map(x=>x.id)), signal)});
    // A native inline reference owns its template. The older paragraph-level
    // link instead stores an attribute on its source block.
    const referenceAction = (anchor: HTMLElement, host?: unknown) => {
      const root = anchor.closest<HTMLElement>(".protyle-wysiwyg");
      const source = anchor.closest<HTMLElement>("[data-node-id]");
      if (!root || !source || !editable_mode_node(source)) return null;
      const blockId = source.getAttribute("data-node-id");
      const docId = mode_document_id(root);
      if (!blockId || !docId) return null;
      const paragraph = anchor.hasAttribute("data-typst-equation-link");
      const ref = paragraph ? source.getAttribute(equationRefAttribute) : null;
      const targetId = paragraph ? anchor.getAttribute("href")?.split("/").pop() : anchor.getAttribute("data-id");
      const inline = paragraph ? null : inlineTemplateTarget(anchor, host ?? protyle_roots.get(root));
      if (!targetId || (!inline && !ref)) return null;
      return () => {
        if (close_equation_label || !anchor.isConnected || !editable_mode_node(source)) return;
        const outline = equations.current(root);
        const label = paragraph ? parseEquationReference(ref ?? "")?.label : parseInlineEquationAnchor(anchor.textContent)?.label;
        const matches = outline?.ok ? outline.targets.filter(item => item.blockId === targetId && (!label || item.label === label)) : [];
        const parsed = paragraph ? parseEquationReference(ref ?? "") : null;
        const resolution = equations.remote(root)?.get(keyOf(paragraph
          ? {documentId:parsed?.documentId ?? docId, label} : {blockId:targetId,label}));
        const context = resolution?.context;
        const target = matches.length === 1 && matches[0].state === "unique" ? matches[0] :
          resolution?.state === "resolved" && resolution.target.blockId === targetId && resolution.target;
        if (!target) { showMessage(t("equation.unavailable"), 4000); return; }
        const previous = source.getAttribute(referenceTemplateAttribute);
        const dismiss = openReferenceEditor(document, {
          origin: anchor,
          label:target.label, number:formatEquationNumber(target.number), reset:referenceTemplateFor(templates,context), context,
          value:inline ? inline.value : isReferenceTemplate(previous) ? previous : "",
          motion:numberingMotion, onClose:()=>{close_equation_label = null;},
          async save(value) {
            const current = () => close_equation_label === dismiss && anchor.isConnected &&
              editable_mode_node(source) && source.getAttribute("data-node-id") === blockId &&
              mode_document_id(root) === docId && scan_root_of(source) === root && source.contains(anchor);
            if (!current()) return false;
            if (inline) {
              if (!inline.save(value)) return false;
              refresh_numbers(root);
              return true;
            }
            if (!ref) return false;
            const post = createKernelPost(fetchPost as unknown as Parameters<typeof createKernelPost>[0]);
            await saveReferenceFormat(post,blockId,ref,previous,value,()=>current() &&
              source.getAttribute(equationRefAttribute) === ref && source.getAttribute(referenceTemplateAttribute) === previous);
            if (stopped) return false;
            for (const view of new Set([root, ...document_mode_roots(docId)])) {
              for (const node of view.querySelectorAll<HTMLElement>(`[data-node-id="${blockId}"]`)) {
                if (scan_root_of(node) !== view || node.getAttribute(equationRefAttribute) !== ref || !editable_mode_node(node)) continue;
                if (value) node.setAttribute(referenceTemplateAttribute, value);
                else node.removeAttribute(referenceTemplateAttribute);
              }
              refresh_numbers(view);
            }
            return true;
          },
        });
        close_equation_label = dismiss;
      };
    };
    const readReference = async (docId:string,id:string,signal:AbortSignal,root?:HTMLElement) => {
        if (!/^\d{14}-[a-z0-9]{7}$/.test(docId) || !/^\d{14}-[a-z0-9]{7}$/.test(id)) return null;
        const mounted = root?.querySelector<HTMLElement>(`[data-type="NodeMathBlock"][data-node-id="${id}"]`);
        const svg = mounted && block_shadow_root_of(mounted)?.querySelector("svg");
        if (svg) return svg.cloneNode(true) as Element;
        let block = mounted;
        if (!block) {
          // Read only the referenced block. Never mount a second editor or page the document.
          const response = await fetch("/api/block/getBlockDOM", {method:"POST", signal,
            headers:{"Content-Type":"application/json"}, body:JSON.stringify({id})});
          if (!response.ok) return null;
          const result = await response.json();
          if (result.code !== 0 || result.data?.id !== id || typeof result.data.dom !== "string") return null;
          const fragment = document.createElement("template");
          fragment.innerHTML = result.data.dom.trim();
          block = fragment.content.firstElementChild as HTMLElement | null;
          if (!block || block.dataset.nodeId !== id || block.dataset.type !== "NodeMathBlock") return null;
        }
        const source = block.getAttribute("data-content");
        if (!source || signal.aborted) return null;
        const attrs = root && mode_document_id(root) === docId
          ? is_typst_doc_root(root) ? {typstOverride:"1"} : {katexOverride:"1"}
          : await nativeDocumentExportInput().attrs(docId, signal);
        const plan = await createExportPlan(docId, attrs,
          false, new Set(), signal);
        const formula = await plan.prepare({id, blockId:id, source, display:"block",
          typstOverride:block.getAttribute("custom-typstmath") ?? "", katexOverride:block.getAttribute("custom-katexmath") ?? ""}, signal);
        const image = await formula.render(signal);
        throwIfAborted(signal);
        const fragment = document.createElement("template");
        fragment.innerHTML = "svg" in image ? image.svg : image.mathml;
        return fragment.content.firstElementChild;
    };
    const picker = createEquationPicker(document,{
      post:referencePost,
      outline:(docId,signal)=>equations.workspace!.outline(docId,signal),
      freshOutline:equations.workspace!.freshOutline,
      render:(docId,id,signal,row)=>row ? renderTag(row,signal) : readReference(docId,id,signal),
    });
    stop_event_subscriptions.add(()=>picker.dispose());
    const insertReference = (host: unknown, replaceQuery = false) => {
      const focus = document.getSelection()?.focusNode;
      const node = focus instanceof Element ? focus : focus?.parentElement;
      const origin = node?.closest<HTMLElement>('[data-type="NodeParagraph"],[data-type="NodeHeading"]');
      const id = origin && mode_document_id(origin);
      if (!id || !origin || !editable_mode_node(origin) ||
          !picker.open(origin,id,host,undefined,undefined,replaceQuery)) {
        showMessage(t("equation.unavailable"),4000);
        return false;
      }
      return true;
    };
    this.addCommand?.({
      langKey:"insertEquationReference", langText:pickerText("insert"), hotkey:"",
      editorCallback:protyle=>insertReference(protyle),
    });
    this.protyleSlash?.push({
      id:"insertEquationReference",
      filter:["插入公式引用","公式引用","引用公式","gongshi","gsyy","equation","eqref","reference",pickerText("insert")],
      html:'<svg class="b3-list-item__graphic"><use xlink:href="#iconMath"></use></svg><span class="b3-list-item__text">'+pickerText("insert")+'</span><span class="b3-list-item__meta">((=</span>',
      callback:editor=>insertReference(editor.protyle,true),
    });
    stop_event_subscriptions.add(equationShortcut(document,protyle_roots,host=>insertReference(host,true)));
    this.eventBus.on("paste",pasteEquationReference);
    stop_event_subscriptions.add(()=>this.eventBus.off("paste",pasteEquationReference));
    const onReferenceMenu = (event: CustomEvent) => {
      const {menu, element, protyle} = event.detail ?? {};
      if (!element?.hasAttribute?.("data-typst-inline-equation-number")) return;
      const click = referenceAction(element, protyle);
      if (click && !element.hasAttribute("data-typst-ref-state")) menu?.addItem({label:t("refTemplate.edit"),click});
      const docId = mode_document_id(element);
      if (docId) menu?.addItem({label:pickerText("repair"),click:()=>{
        if (!picker.open(element,docId,protyle,element)) showMessage(t("equation.unavailable"),4000);
      }});
    };
    this.eventBus.on("open-menu-blockref",onReferenceMenu);
    track_event_unsubscribe("open-menu-blockref",onReferenceMenu);
    stop_event_subscriptions.add(installEquationPreview(document, {
      edit: referenceAction,
      open: openEquationBlock,
      async read(anchor, id, signal) {
        const root = anchor.closest<HTMLElement>(".protyle-wysiwyg");
        const docId = anchor.getAttribute("data-typst-ref-doc") ?? (root && mode_document_id(root));
        return root && docId ? readReference(docId,id,signal,root) : null;
      },
    }));
    copilotChat = installCopilotChat(document,render_mode === "typst-first",renderDetached);
    const stopModeListener = listenForGlobalMode(this, async mode => {
      if (stopped || (mode !== "typst-first" && mode !== "katex-first")) return;
      // Ignore stale broadcasts and never write a received setting back to disk.
      const saved = await this.loadData("settings.json").catch(() => null);
      if (!stopped && saved?.mode === mode) apply_render_mode(mode);
    });
    const stopCopilotDebug = installFormulaDebugClient(this, async (job, signal) => {
      const plan = await createExportPlan(job.documentId, {}, false, new Set(), signal, true);
      const formula = await plan.prepare({id:job.blockId ?? job.documentId, blockId:job.blockId,
        source:job.source, display:job.display,
        ...(job.engine === "typst" ? {typstOverride:"1"} : {katexOverride:"1"})}, signal);
      const generation = compile_scheduler.generation;
      return {
        key: generation + ":" + formula.key, debug: formula.debug,
        async assertCurrent(check) {
          await plan.assertCurrent?.(check);
          if (generation !== compile_scheduler.generation) throw new FormulaExportFailure("stale");
        },
      };
    });
    const stopCopilotExports = installFormulaExportClient(this, async (job, signal) => {
      // Saved tree text is already decoded. The kernel resolved all document and block overrides.
      const plan = await createExportPlan(job.documentId, {}, false, new Set(), signal, true);
      const formula = await plan.prepare({id:job.blockId, blockId:job.blockId, source:job.source, display:job.display,
        ...(job.engine === "typst" ? {typstOverride:"1"} : {katexOverride:"1"})}, signal);
      const image = await formula.render(signal);
      await plan.assertCurrent?.(signal);
      return image;
    });
    let dismissDocumentExport: (()=>void)|null=null;
    let dismissFormulaIndex: (()=>void)|null=null;
    let indexedFormulaRoot: HTMLElement|null=null;
    stop_document_export=()=>{stopModeListener();copilotChat?.dispose();stopCopilotExports();stopCopilotDebug();dismissFormulaIndex?.();dismissDocumentExport?.();exporter.dispose();};
    const addDocumentExportMenu = createDocumentExportMenuInstaller();
    const on_document_mode_menu = (event: any) => {
      if (stopped) {
        return;
      }
      const detail = event?.detail ?? {};
      const menu = detail.menu;
      const protyle = detail.protyle ?? null;
      const doc_id = typeof detail.data?.id === "string"
        ? detail.data.id
        : (typeof detail.protyle?.block?.rootID === "string" ? detail.protyle.block.rootID : null);
      if (!menu || typeof menu.addItem !== "function" || doc_id === null) {
        // 事件负载形态变化时不要静默：留一条可诊断的日志（不影响用户）。
        console.info("[typst] 文档档位菜单未注入", {
          hasMenu: typeof menu?.addItem === "function",
          hasDocId: doc_id !== null,
          detailKeys: Object.keys(detail),
        });
        return;
      }
      if (protyle !== null) remember_doc_root(protyle);
      const mode_host = createDocumentModeHost(createKernelPost(fetchPost as unknown as Parameters<typeof createKernelPost>[0]));
      const apply_mode = (target: DocumentMode, label: string) => {
        if (stopped) return;
        const key = mode_sync_key(doc_id);
        if (pending_mode_writes.has(key)) {
          showMessage(t("index.documentModePending"), 3000);
          return;
        }
        pending_mode_writes.add(key);
        if (pending_mode_reads.delete(key)) dirty_mode_reads.add(key);
        void mode_host.applyMode(doc_id,target,() => { if (stopped) throw new Error(t("index.pluginClosed")); })
          .then((state) => {
            if (stopped) return;
            if (!dirty_mode_reads.has(key)) {
              for (const root of document_mode_roots(doc_id)) apply_confirmed_document_mode(root,state);
            }
            signal_mode(doc_id,target);
            showMessage(t("notice.docMode", { label }), 4000);
          })
          .catch((error: unknown) => {
            if (!stopped) showMessage(t("notice.docFailed", { detail: error instanceof Error ? error.message : String(error) }), 6000);
          })
          .finally(() => finish_mode_write(doc_id));
      };
      let addIndexMenu: (()=>void)|undefined;
      if (/^\d{14}-[a-z0-9]{7}$/.test(doc_id)) {
        const indexRoot = protyle?.wysiwyg?.element as unknown;
        if (indexRoot instanceof HTMLElement && indexRoot.matches('.protyle-wysiwyg')) {
          const current = () => !stopped && indexRoot.isConnected && !is_retired_scan_root(indexRoot) &&
            protyle.wysiwyg?.element === indexRoot && protyle.block?.rootID === doc_id && mode_document_id(indexRoot) === doc_id;
          if (current()) menu.addItem({label:t("group.structure"),icon:"iconTags",click:()=>{
            if (current()) void structure.open(doc_id,[]);
          }});
          if (current()) addIndexMenu=()=>menu.addItem({label:t("index.searchLoadedFormulas"),click:()=>{
            if (!current() || dismissFormulaIndex !== null || dismissDocumentExport !== null) return;
            indexedFormulaRoot = indexRoot;
            try {
              dismissFormulaIndex = openFormulaIndexDialog({document,root:indexRoot,documentId:doc_id,current,
                admit:node=>!is_unclaimable_surface(node) && queryEmbedResultOf(node) === null,
                equationView: {
                  read: () => { void equations.ensure(indexRoot); return equations.current(indexRoot); },
                  subscribe: equations.subscribe, openBlock: openEquationBlock,
                },
                library:symbolLibraryFor(doc_id),
                observedDiagnostic:(element,locator)=>{
                  const seen=observed_formula_errors.get(element);
                  if (!seen || seen.source!==locator.source || seen.documentId!==doc_id ||
                      active_render_requests.has(element) || !mounted_package_scope_current(element)) return;
                  const shadow=locator.kind==='block'?block_shadow_root_of(element):inline_shadow_root_of(element);
                  if (shadow && seen.panel.parentNode===shadow) return seen.diagnostic;
                },
                openConcept:blockId=>{
                  if (!current() || !/^\d{14}-[a-z0-9]{7}$/.test(blockId)) return false;
                  const host=window as unknown as {openFileByURL?: (uri:string)=>boolean};
                  try {return host.openFileByURL?.(`siyuan://blocks/${blockId}`)===true;}
                  catch { return false; }
                },
                closed:()=>{dismissFormulaIndex=null;indexedFormulaRoot=null;}});
            } catch {
              indexedFormulaRoot=null;
              showMessage(t("index.formulaIndexUnavailable"),5000,'error');
            }
          }});
        }
        const safeTitle = typeof detail.data?.name === 'string' && detail.data.name.trim() ? detail.data.name.slice(0,1024) : doc_id;
        const isWebExport = () => !mobile_frontend && host_frontend()==="browser-desktop";
        addDocumentExportMenu(menu,isWebExport(),action=>{
          if (stopped || exporter.active || dismissDocumentExport!==null || dismissFormulaIndex!==null) return;
          if ((action==="browser-print" || action==="direct-pdf") && !isWebExport()) return;
          const format=action==="compact-zip" ? "compact" : "portable";
          const common={document,title:safeTitle,cancel:exporter.cancel,closed:()=>{dismissDocumentExport=null;},
            run:(progress:Parameters<typeof exporter.run>[3])=>exporter.run(doc_id,safeTitle,format,progress)};
          try {
            if (action==="browser-print") {
              dismissDocumentExport=openDocumentExportDialog({...common,format:"portable",browserPrint:true});
            } else if (action==="direct-pdf") {
              dismissDocumentExport=openDocumentExportDialog({...common,format:"portable",
                downloadPdf:(artifact,signal)=>compileExportedNotePdf({document,artifact,signal,create:()=>createTypstNotePdfCompileService({
                  pluginName:compile_options.pluginName,assetBaseUrl:compile_options.assetBaseUrl,
                  trustedOrigin:compile_options.trustedOrigin,workerUrl:compile_options.workerUrl,
                })}),
              });
            } else {
              dismissDocumentExport=openDocumentExportDialog({...common,format});
            }
          } catch { showMessage(t("index.documentExportUnavailable"),4000,"error"); }
        });
      }
      for (const item of documentModeMenuItems({ mode: "follow", conflict: false })) {
        menu.addItem({
          label: t("index.mathEngineLabel", { engine: item.label }),
          click: () => apply_mode(item.id, item.label),
        });
      }
      addIndexMenu?.();
    };
    this.eventBus.on("click-editortitleicon", on_document_mode_menu);
    track_event_unsubscribe("click-editortitleicon", on_document_mode_menu);

    const snippet_preference_store = createSnippetPreferenceStore({
      read: () => readSnippetPreferenceFile(fetch, this.name),
      write: async (preferences) => {
        if (stopped) return false;
        // Host saveData enforces readonly/published workspaces. Only this
        // plugin-private file can be written; no document transaction here.
        const receipt: unknown = await this.saveData(snippetPreferencesFilename, preferences);
        return typeof receipt === "object" && receipt !== null && (receipt as {code?:unknown}).code === 0;
      },
    });
    // Preserve the native save/print flow; PDF content is prepared in the preview
    // window on Electron, and before the print bridge on the mobile app.
    try {
      if (export_settings.nativeExport !== false) {
        const native_export_hook = installNativeExportTakeoverOn(
          window as unknown as { fetch: typeof fetch },
          {
            navigation:structure.navigation,
            bake: (docId, title, signal) => exporter.bake(docId, title, signal),
            document: document as unknown as NativeExportDocument,
            origin: location.origin,
            title: () => document.title.split(" - ")[0] || "",
            nativeMobilePrint: () => hasNativeMobilePrint(window),
          },
        );
        this.nativeExportStop = () => native_export_hook.dispose();
        const markdown = installMarkdownNavigation(window,structure.navigation,tagEnglish,exportReferences);
        this.nativeExportStop = () => { markdown.dispose(); native_export_hook.dispose(); };
      }
    } catch (error) {
      console.warn("[typst] 原生导出接管安装失败，保持宿主原样:", error);
    }
    // E2-02 editor opens a working copy without a document writer.
    const open_formula_editor = (mathElement: HTMLElement) => {
      if (!editable_mode_node(mathElement) || close_formula_editor !== null) return;
      try {
      const source = mathElement.getAttribute("data-content") ?? "";
      const openedPackageScope=package_route_of(mathElement)?.key;
      const display = math_display_of(mathElement);
      // 行内公式没有 data-node-id：写回对象是**父块**，替换粒度是"该块里的第 N 条行内公式"。
      const parentBlock = mathElement.closest<HTMLElement>("[data-node-id]");
      const directInlineMath = () => Array.from(parentBlock?.querySelectorAll<HTMLElement>(inline_selector) ?? [])
        .filter(node=>node.closest("[data-node-id]")===parentBlock);
      const inlineSiblings = display === "inline" ? directInlineMath() : [];

      const inlineIndex = display === "inline" ? inlineSiblings.indexOf(mathElement) : -1;
      const id = display === "inline"
        ? (parentBlock?.getAttribute("data-node-id") ?? "")
        : (mathElement.getAttribute("data-node-id") ?? "");
      if (id.length === 0 || (display === "inline" && inlineIndex < 0)) {
        showMessage(t("index.formulaBlockMissing"), 6000);
        return;
      }
      const blockElement = mathElement;
      let closed = false;
      const isTypst = blockElement.hasAttribute("data-render-typst") || /^\s*\\t(raw)?\{/.test(source);
      let model: FormulaEditorModel = createFormulaEditorModel({
        id,
        source,
        dialect: isTypst ? "typst" : "katex",
        display,
        // Neither supported host exposes an in-place conditional formula edit
        // with an acknowledged document undo entry. Do not fall back to updateBlock.
        reviewOnly: true,
      });
      let validationTimer: ReturnType<typeof setTimeout> | null = null;
      const cancel_validation = () => {
        if (validationTimer !== null) {
          clearTimeout(validationTimer);
          validationTimer = null;
        }
      };

      const readEditorSymbols = symbolLibraryFor(mode_document_id(mathElement),mathElement);
      const dialog = createFormulaEditorDialog(document as unknown as Parameters<typeof createFormulaEditorDialog>[0], model, {
        origin: mathElement,
        bindTracker: (...args) => tracker?.bind(mathElement, ...args),
        hoverProbe: (body, raw, signal) => probe_expression(mathElement, body, raw, signal),
        snippetPreferenceStore: snippet_preference_store,
        indentOptions: {
          appearance: editorAppearance,
          options: () => {
            const value = editor_settings;
            return { mode: value.indentMode, width: value.indentWidth };
          },
          guides: () => editor_settings.indentGuides,
        },
        onHistory: (host: EditorElementLike, fill: (source: string) => void) => {
          const protyleRoot = mathElement.closest<HTMLElement>(".protyle");
          const filter = {
            docId: (mode_document_id(mathElement) ??
              protyleRoot?.getAttribute("data-doc-id") ?? protyleRoot?.getAttribute("data-node-id") ?? ""),
            blockId: id,
            display,
            slot: display === "inline" ? inlineIndex : null,
          } as const;
          if (filter.docId.length === 0) {
            if (typeof host === "object" && host !== null) {
              host.textContent = t("index.historyDocumentNotReady");
            }
            return;
          }
          close_dialog_history?.();
          const panel = createFormulaHistoryPanel(document as unknown as Parameters<typeof createFormulaHistoryPanel>[0], {
            port: history_ui_port,
            filter,
            onApply: checkpoint => fill(checkpoint.source),
            onClose: () => {
              close_dialog_history?.();
              close_dialog_history = null;
              if (typeof host === "object" && host !== null) {
                const hook = (host as unknown as { closeHistoryPanel?: () => void }).closeHistoryPanel;
                if (typeof hook === "function") hook();
                else host.hidden = true;
              }
            },
          });
          if (typeof host === "object" && host !== null) {
            host.append(panel.element as unknown as EditorElementLike);
            host.hidden = false;
          }
          close_dialog_history = () => { panel.dispose(); close_dialog_history = null; };
          void panel.refresh();
        },
        readSymbolSource:()=>libraryCompletionSource(readEditorSymbols()),
        onInput: (draft: string) => {
          if (closed || model.status === "saving") return;
          if (!model.composing && draft.trim().length > 0) {
            try {
              const base = readFormulaCapture(mathElement, document);
              if (base !== null) history_capture.offer({ ...base, source: draft });
            } catch {
              // 历史捕获是增强路径，绝不打断草稿输入。
            }
          }
          model = { ...editDraft(model, draft), validation: null };
          dialog.update(model);
          cancel_validation();
          if (model.composing) return;
          schedule_preview(draft);
          validationTimer = setTimeout(() => {
            validationTimer = null;
            const validating = model;
            if (closed || validating.composing || validating.status === "saving") return;
            void validateDraft(validating, hooks).then((next) => {
              if (closed || model !== validating) return;
              model = next;
              dialog.update(model);
            });
          }, 400);
        },
        onComposition: (composing: boolean) => {
          if (closed || model.status === "saving") return;
          model = setComposing(model, composing);
          if (composing) {
            dialog.update(model);
            cancel_validation();
            invalidate_preview();
            dialog.setPreviewStatus(t("index.composing"));
          }
          // The dialog submits the committed text immediately after compositionend.
          // Updating from the old draft here would overwrite the committed IME text.
        },
        onSave: () => { /* No conditional host writer is available. */ },
        onCancel: () => { if (!closed && model.status !== "saving") close_editor(false); },
        onCopy: () => {
          if (closed || model.draft.length === 0) return;
          void (async () => {
            try {
              if (typeof navigator.clipboard?.writeText !== "function") throw new Error("Clipboard unavailable");
              await navigator.clipboard.writeText(model.draft);
              if (!closed) showMessage(t("index.formulaSourceCopied"), 3000);
            } catch {
              if (closed) return;
              dialog.selectDraft();
              showMessage(t("index.clipboardUnavailableDraft"), 5000);
            }
          })();
        },
      });
      let preview_timer: ReturnType<typeof setTimeout> | null = null;
      let preview_revision = 0;
      let preview_abort: AbortController | null = null;
      const preview_token = {};
      const invalidate_preview = () => {
        ++preview_revision;
        if (preview_timer !== null) { clearTimeout(preview_timer); preview_timer = null; }
        preview_abort?.abort();
        preview_abort = null;
        compile_scheduler.releaseConsumer(preview_token);
      };
      const close_editor = (immediate = true) => {
        if (closed) return;
        closed = true;
        // 关闭草稿时补一次立即检查点（控制器仍会按内容签名去重）。
        if (model.draft.trim().length > 0) {
          try {
            const base = readFormulaCapture(mathElement, document);
            if (base !== null) history_capture.offer({ ...base, source: model.draft }, { immediate: true });
          } catch {
            // 历史捕获失败不影响关闭草稿。
          }
        }
        close_dialog_history?.();
        if (close_formula_editor === close_editor) close_formula_editor = null;
        invalidate_preview();
        cancel_validation();
        dialog.destroy(immediate);
      };
      close_formula_editor = close_editor;
      dialog.update(model);

      // E2-02 实时编译预览：**经调度器**提交（不绕过调度与背压），成功则把 SVG 挂进对话框。
      const schedule_preview = (draft: string) => {
        invalidate_preview();
        // Never pass LaTeX or malformed/partial wrappers through the Typst math pipeline.
        const parsed = resolveEditorTypstDraft(draft,model.target.dialect);
        dialog.setPreviewDiagnostics([]);
        if (parsed === null) { dialog.setPreviewStatus(t("index.noTypstSource")); return; }
        dialog.setPreviewStatus(t("index.compiling"));
        const revision = preview_revision;
        const controller = new AbortController();
        preview_abort = controller;
        preview_timer = setTimeout(() => {
          preview_timer = null;
          if(package_route_of(mathElement)?.key!==openedPackageScope){
            dialog.setPreviewStatus(t("index.document-package-scope-changed-reopen-draft"));
            return;
          }
          const plan = prepare_render_plan(mathElement, display, { content: parsed.content, raw: parsed.raw,
            decision: parsed.raw ? "raw-prefix" : "t-prefix", explicit: true }, {}, { surface: "editor-preview", maxWidth: false }, controller.signal);
          const execute = ({ prepared, key, refs, docId, location,packageScopeCurrent,packageRoute }: MathRenderPlan) => {
            if (stopped || revision !== preview_revision || !packageScopeCurrent()) return;
          const submit = (snapshot?: Awaited<ReturnType<typeof read_render_resources>>) => {
            if (stopped || revision !== preview_revision || !packageScopeCurrent()) return;
            if (snapshot !== undefined) note_render_resources(snapshot);
            return compile_editor_source(preview_token, revision, key, prepared.source, display, parsed.raw, snapshot, packageRoute);
          };
          const pending = refs.length === 0 ? submit() : read_render_resources(refs, docId, location,controller.signal,true).then(submit);
          return pending?.then((outcome) => {
              if (outcome === undefined || stopped || revision !== preview_revision || !packageScopeCurrent()) {
                return; // 只消费最新 revision 的结果
              }
              if (outcome.status !== "success") {
                dialog.setPreviewStatus(outcome.status === "cancelled" ? t("index.previewCancelled") : t("index.previewIncomplete"));
                return;
              }
              const compiled_kind = (outcome.result as { kind?: string } | null)?.kind;
              if (compiled_kind === "compile-error") {
                // 诊断先映射回用户坐标，再换算成源区间，供点击跳转。
                const compile_outcome = (outcome.result as { outcome?: CompileOutcome } | null)?.outcome;
                if (compile_outcome === undefined) {
                  dialog.setPreviewStatus(t("index.previewCompileFailed"));
                  return;
                }
                const located = locateCompileOutcome(
                  compile_outcome,
                  { composedSource: prepared.source, userOffset: prepared.userOffset, insertions: prepared.insertions, userLength: parsed.content.length },
                );
                const anchors = (located.diagnostics ?? []).slice(0, 5).map((diagnostic) => ({
                  message: `${diagnostic.severity === "warning" ? "[warning] " : "[error] "}${diagnostic.message}${diagnostic.origin === "user" && typeof diagnostic.userRange === "string" ? `（${diagnostic.userRange}）` : ""}`,
                  range: diagnostic.origin === "user" && typeof diagnostic.userRange === "string" ? diagnostic.userRange : null,
                }));
                dialog.setPreviewDiagnostics(resolveDiagnosticTargets(parsed.content, anchors).map((item, index) => ({
                  ...item, from: item.from + parsed.offset, to: item.to + parsed.offset,
                  navigable: parseUserRange(anchors[index].range) !== null,
                })));
                return;
              }
              const svg = (outcome.result as { svg?: string } | null)?.svg;
              if (typeof svg !== "string" || svg.length === 0) {
                dialog.setPreviewStatus(t("index.previewEmpty"));
                return;
              }
              dialog.setPreviewStatus(null);
              dialog.setPreviewDiagnostics([]);
              try {
                mountSanitizedSvg(dialog.preview() as unknown as Parameters<typeof mountSanitizedSvg>[0], svg);
              } catch (error) {
                dialog.setPreviewStatus(`预览渲染失败：${error instanceof Error ? error.message : String(error)}`);
              }
            });
          };
          const output = plan instanceof Promise ? plan.then(execute) : execute(plan);
          void output?.catch((error: unknown) => {
            if (stopped || revision !== preview_revision) return;
            dialog.setPreviewStatus(`预览失败：${error instanceof Error ? error.message : String(error)}`);
          });
        }, 350);
      };
      schedule_preview(source);

      const hooks = {
        // 只做语法层校验：真正编译必须走调度器（工程上有钉死不变量：compile_service.compileSvg
        // 只允许块级/行内两条路径）。编辑器的实时编译预览待接入调度器后再补，不能在这里绕开。
        validate: async (draft: string): Promise<ValidationResult> => {
          const issues = checkDelimiterBalance(draft);
          return issues.length === 0 ? { ok: true, issues: [] } : { ok: false, issues };
        },
        save: async () => ({ status: "rejected" as const, message: t("index.safeSaveUnsupported") }),
      };
      } catch (error) {
        (window as any).__typstEditorError = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        console.warn("[typst] 打开公式编辑器失败", error);
      }
    };

    const open_conversion_preview = (target: HTMLElement, initialDirection: ConversionDirection): void => {
      if (close_conversion_preview !== null || close_formula_editor !== null || !editable_mode_node(target)) return;
      const source = target.getAttribute("data-content");
      const owningBlock = target.closest("[data-node-id]");
      const root = scan_root_of(target);
      const docId = mode_document_id(target);
      const stableId = owningBlock?.getAttribute("data-node-id");
      if (source === null || !stableId || root === null) return;
      let dismissModal: (() => void) | undefined;
      const modal = document.createElement("dialog");
      modal.className = "typst-formula-png-options typst-conversion-preview";
      modal.setAttribute("aria-label", t("index.formula-conversion-preview"));
      modal.setAttribute("data-typst-conversion-modal", "1");
      const direction = document.createElement("select");
      direction.setAttribute("aria-label", t("index.conversion-direction"));
      direction.setAttribute("data-conversion-direction", "1");
      for (const [value,label] of [["latex-to-typst","LaTeX → Typst"],["typst-to-latex","Typst → LaTeX"]]) {
        const option=document.createElement("option");option.value=value;option.textContent=label;direction.append(option);
      }
      direction.value=initialDirection;
      const body=document.createElement("section"), status=document.createElement("p"), controls=document.createElement("div");
      status.setAttribute("role","status");
      const button=(key:string,label:string)=>{
        const item=document.createElement("button");item.type="button";item.className="b3-button b3-button--outline";
        item.textContent=label;item.setAttribute("data-conversion-action",key);controls.append(item);return item;
      };
      const copy=button("copy",t("index.copy-selected-result"));
      const dismiss=button("close",t("index.close"));
      let generation=0, open=true;
      let controller: ReturnType<typeof renderDiff>;
      let result: ReturnType<typeof previewFormulaConversion>;
      const current=()=>open && editable_mode_node(target) && scan_root_of(target)===root && mode_document_id(target)===docId &&
        target.closest("[data-node-id]")===owningBlock && owningBlock?.getAttribute("data-node-id")===stableId &&
        target.getAttribute("data-content")===source;
      const prior=document.activeElement as HTMLElement | null;
      const close=()=>{
        if(!open)return;
        open=false;++generation;close_conversion_preview=null;
        if (dismissModal) dismissModal(); else modal.remove();
        if(prior?.isConnected)prior.focus();
      };
      const draw=()=>{
        ++generation;
        result=previewFormulaConversion(stableId,source,direction.value==="typst-to-latex"?"typst-to-latex":"latex-to-typst");
        controller=renderDiff(buildDiffRows({items:[result]}), {document:document as unknown as Parameters<typeof renderDiff>[1]["document"],
          onToggle:()=>{copy.disabled=controller.selectedIds().length===0;}});
        body.replaceChildren(controller.element as unknown as Node);
        copy.disabled=controller.selectedIds().length===0;
        status.textContent=t("index.copy-only-no-note-is-changed");
      };
      direction.addEventListener("change",draw);
      copy.addEventListener("click",()=>{
        if(!current()){status.textContent=t("index.formula-changed-reopen-the-preview");copy.disabled=true;return;}
        if(result.status!=="converted"||controller.selectedIds().length!==1)return;
        const ticket=generation;
        const write=typeof navigator.clipboard?.writeText==="function"?navigator.clipboard:null;
        if(write===null){status.textContent=t("index.clipboard-unavailable");return;}
        void write.writeText(result.target).then(()=>{
          if(open&&ticket===generation)status.textContent=t("index.copied-no-note-changed");
        },()=>{
          if(open&&ticket===generation)status.textContent=t("index.clipboard-denied-copy-from-the-right-column");
        });
      });
      dismiss.addEventListener("click",close);
      modal.addEventListener("close",close);
      modal.addEventListener("cancel",event=>{event.preventDefault();close();});
      modal.append(direction,body,controls,status);
      close_conversion_preview=close;
      try {draw();document.body.append(modal);modal.showModal();dismissModal=contextMotion.mount(modal,target);direction.focus();}
      catch {close();showMessage(t("index.conversion-preview-unavailable"),6000);}
    };

    const open_scoped_presets = async (element: HTMLElement): Promise<void> => {
      if (close_scoped_presets !== null || close_formula_editor !== null || close_formula_png_options !== null ||
          !editable_mode_node(element) || !is_block_math_element(element)) return;
      const documentId = docIdOf(element);
      const formulaId = element.getAttribute("data-node-id");
      const hostId = (id: string | null | undefined): id is string => typeof id === "string" && /^[0-9]{14}-[a-z0-9]{7}$/.test(id);
      if (!hostId(documentId) || !hostId(formulaId)) {
        showMessage(t("index.cannot-verify-formula-and-document-ownership"),6000);
        return;
      }
      const sameContext = () => editable_mode_node(element) && is_block_math_element(element) &&
        docIdOf(element) === documentId && element.getAttribute("data-node-id") === formulaId;
      const openAbort = new AbortController();
      close_scoped_presets = () => { openAbort.abort(); close_scoped_presets = null; };
      const readLocation = () => withAbortScope({ parents: [openAbort.signal], timeoutMs: 5000 }, signal => resolve_doc_location(documentId,true,signal));
      const viewOf = (state: PresetState,target: PresetTarget): ScopedPresetView =>
        ({target,revision:scopedRevision(state,target),draft:scopedDraft(state,target)});
      try {
        const [base,location] = await Promise.all([read_fresh_presets(),readLocation()]);
        if (openAbort.signal.aborted || stopped) return;
        if (base.ok === false || !sameContext()) throw Error("Unavailable preset document");
        const targets: PresetTarget[] = [{kind:"document",id:documentId},{kind:"formula",id:formulaId}];
        if (hostId(location.box)) targets.unshift({kind:"notebook",id:location.box});
        close_scoped_presets = showScopedPresetDialog(document,targets.map(target=>viewOf(base.state,target)), {
          origin: element, motion: contextMotion,
          closed: () => { openAbort.abort(); close_scoped_presets = null; },
          save: async (view,draft): Promise<ScopedPresetSaveResult> => {
            const fail = (message: string, refresh = true) => ({ok:false as const,message,refresh});
            if (preset_save_pending) return fail(t("index.another-save-is-pending"),false);
            preset_save_pending = true;
            try {
              if (openAbort.signal.aborted || !sameContext()) return fail(t("index.formula-is-no-longer-in-this-document"));
              if (view.target.kind === "notebook" && (await readLocation()).box !== view.target.id) {
                return fail(t("index.notebook-ownership-changed-or-could-not-be-verified"));
              }
              const before = await read_fresh_presets();
              if (before.ok === false) return fail(t("index.unsupported-preset-data-not-overwritten"));
              const changed = updateScopedPreset(before.state,view.target,view.revision,draft);
              if (changed.ok === false) {
                if (changed.reason === "invalid-processor") return fail(t("index.enter-a-typst-function-name"),false);
                if (changed.reason === "invalid-macros") return fail(t("index.use-one-unique-valid-name-and-value-per"),false);
                return fail(t("index.target-preset-changed-not-saved"));
              }
              const expected = serializePresetState(changed.state);
              if (openAbort.signal.aborted || !sameContext() || new TextEncoder().encode(expected).length > 1024 * 1024) {
                return fail(t("index.target-unavailable-or-presets-too-large"));
              }
              const receipt: unknown = await this.saveData("presets.json",expected);
              if (typeof receipt !== "object" || receipt === null || (receipt as {code?:unknown}).code !== 0) {
                return fail(t("index.host-did-not-acknowledge-save"));
              }
              const confirmed=await read_fresh_presets();
              if (confirmed.missing || confirmed.ok === false || serializePresetState(confirmed.state) !== expected || stopped) {
                return fail(t("index.readback-differs-current-rendering-unchanged-2"));
              }
              const layers=readPresetLayers(expected);
              if (layers === null) return fail(t("index.stored-presets-could-not-be-loaded"));
              // A write already acknowledged is still loaded if the user closed
              // the dialog while readback was in flight.
              accept_confirmed_presets(layers);
              return {ok:true,view:viewOf(confirmed.state,view.target)};
            } catch {
              return fail(t("index.save-could-not-be-confirmed"));
            } finally { preset_save_pending = false; }
          },
        });
      } catch {
        close_scoped_presets?.();
        if (!stopped) showMessage(t("index.could-not-safely-load-scoped-presets"),6000);
      }
    };

    const equation_numbering_action = (target: HTMLElement, showFirst = false, origin = target) => {
      if (!is_block_math_element(target) || !editable_mode_node(target)) return null;
      const blockId = target.getAttribute("data-node-id");
      const docId = mode_document_id(target);
      if (!blockId || !docId || !/^\d{14}-[a-z0-9]{7}$/.test(blockId)) return null;
      return (onClose?: () => void, anchor?: ToolAnchor) => {
        const current = (node: HTMLElement) => editable_mode_node(node) && is_block_math_element(node) &&
          mode_document_id(node) === docId && node.getAttribute("data-node-id") === blockId;
        if (close_equation_label || !current(target)) return;
        const root = target.closest<HTMLElement>(".protyle-wysiwyg");
        if (!root) return;
        void equations.ensure(root);
        const previous = target.getAttribute(equationLabelAttribute);
        const previousStyle = target.getAttribute(equationStyleAttribute);
        const post = createKernelPost(fetchPost as unknown as Parameters<typeof createKernelPost>[0]);
        try {
          const dismiss = openLabelDialog(document, previous ?? `eq:b${blockId}`, async (label, style) => {
            if (label && label !== previous) {
              await equations.ensure(root);
              const snapshot = equations.current(root);
              if (!snapshot?.ok || snapshot.targets.some(row => row.label === label && row.blockId !== blockId)) {
                throw new Error("Unconfirmed equation label");
              }
            }
            await saveEquationLabel(post, blockId, previous, label, () =>
              close_equation_label === dismiss && current(target) && target.getAttribute(equationLabelAttribute) === previous &&
              target.getAttribute(equationStyleAttribute) === previousStyle, previousStyle, style);
            if (stopped) return;
            equations.invalidate(docId);
            for (const node of new Set([target, ...mode_block_targets(docId, blockId)])) {
              if (!current(node)) continue;
              if (label === null) node.removeAttribute(equationLabelAttribute);
              else node.setAttribute(equationLabelAttribute, label);
              if (!label || style === "section") node.removeAttribute(equationStyleAttribute);
              else node.setAttribute(equationStyleAttribute, style);
              refresh_numbers(scan_root_of(node) as HTMLElement);
            }
          }, label => {
            const outline = equations.current(root);
            return !!outline?.ok && outline.targets.some(row => row.label === label && row.blockId !== blockId);
          }, () => { close_equation_label = null; onClose?.(); }, previous || previousStyle ? equationStyle(previousStyle) : defaultEquationStyle, undefined, numberingMotion, anchor ?? origin,
          anchor && resolve_typst(target)?.raw === false ? {
            base: `eq:b${blockId}`, hasBlockLabel: !!previous,
            inherited: previousStyle ? equationStyle(previousStyle) : defaultEquationStyle,
          } : undefined, {
            post, blockId, documentId:docId, showFirst, templates, resolve:equations.workspace?.resolve,
            referenceTemplate:templates.referenceTemplate, render:renderTag,
            rowsOnly: !anchor && parseEquationRows(equationSource(target)).length > 0,
            async targets() {
              if (!current(target)) throw new Error("Source block closed");
              await equations.ensure(root);
              if (!current(target)) throw new Error("Source block closed");
              const outline = equations.current(root);
              return outline?.ok ? outline.targets : null;
            },
            open:id => visitBacklink(target, id),
          });
          close_equation_label = dismiss;
          return dismiss;
        } catch {
          showMessage(t("notice.labelOpen"), 5000);
        }
      };
    };

    stop_event_subscriptions.add(installBacklinkCounter(window, (target, badge) => {
      if (!target.hasAttribute(equationLabelAttribute) && !parseEquationRows(equationSource(target)).length) return false;
      return !!equation_numbering_action(target, true, badge)?.();
    }));

    /**
     * 构造单公式的块菜单项。handler 与调试分发（__typstNextMenu）共用这里，
     * 保证"测试触发的处理器"与"用户点到的处理器"是同一份代码——上次功能回退就出在这层。
     */
    const build_block_menu_items = (
      menu: { addItem: (item: { label: string; click: () => void }) => void },
      target: HTMLElement,
    ): void => {
      menu.addItem({
        label: t("index.edit-formula-draft-preview-copy"),
        click: () => open_formula_editor(target),
      });
      if (is_block_math_element(target) && editable_mode_node(target)) {
        const blockId = target.getAttribute("data-node-id");
        const rowLabels = parseEquationRows(equationSource(target));
        const numbering = equation_numbering_action(target, rowLabels.length > 0);
        if (numbering) menu.addItem({label:t("equation.menu"), click: () => numbering()});
        if (blockId && /^\d{14}-[a-z0-9]{7}$/.test(blockId) && (rowLabels.length || target.hasAttribute(equationLabelAttribute))) {
          for (const row of rowLabels.length ? rowLabels : [null]) menu.addItem({
            label:row ? t("equation.copyRow", {line:row.line + 1, label:row.label}) : t("equation.copy"),click:async () => {
            if (!editable_mode_node(target) || target.getAttribute("data-node-id") !== blockId) return;
            try {
              await navigator.clipboard.writeText(`((${blockId} "${row?.label ?? t("equation.anchor")}"))`);
              showMessage(t("equation.copied"), 2500);
            } catch { showMessage(t("equation.copyFailed"), 4000); }
          }});
        }
        menu.addItem({label:t("index.edit-scoped-presets"),click:()=>void open_scoped_presets(target)});
        menu.addItem({label:t("index.preview-formula-conversion"),click:()=>open_conversion_preview(target,
          /^\s*\\t\{/.test(target.getAttribute("data-content") ?? "") ? "typst-to-latex" : "latex-to-typst")});
      }

      const safe_export = async (label: string, action: () => Promise<void>): Promise<void> => {
        try {
          await action();
        } catch (error) {
          showMessage(t("notice.actionFailed", { action: label, detail: exportFailureDetail(error) }), 7000);
        }
      };

      // 单公式覆盖三态（ADR 方案 B）：与文档级菜单同构。
      for (const item of is_block_math_element(target) ? blockOverrideMenuItems(readBlockOverride({
        [documentModeAttributes.typst]: target.getAttribute(documentModeAttributes.typst),
        [documentModeAttributes.katex]: target.getAttribute(documentModeAttributes.katex),
      })) : []) {
        menu.addItem({
          label: t("index.formulaOverride", { label: item.label }),
          click: () => apply_block_override(target, item.id),
        });
      }

      // E2-06 导出：全部走内部函数，**不得**依赖调试钩子（生产会被开关切断）。
      menu.addItem({
        label: t("index.copy-svg"),
        click: () => safe_export(t("index.copySvgAction"), async () => {
          const exported = await prepare_export_svg(target);
          if (exported === null) {
            showMessage(t("index.noExportOutput"), 4000);
            return;
          }
          const write = typeof navigator !== "undefined" && navigator.clipboard?.writeText
            ? async (items: { svg?: string }) => {
                if (typeof items.svg !== "string") return false;
                await navigator.clipboard.writeText(items.svg);
                return true;
              }
            : null;
          void copyToClipboard(write, { svg: exported.svg }).then((outcome) => {
            showMessage(outcome.status === "copied" ? t("index.svgCopied") : exportFailureDetail(outcome.reason), 6000);
          });
        }),
      });
      menu.addItem({
        label: t("index.download-svg"),
        click: () => safe_export(t("index.downloadSvgAction"), async () => {
          const result = await download_export_svg(target);
          if (result.reason === "no-render") {
            showMessage(t("index.noExportOutput"), 4000);
            return;
          }
          showMessage(result.ok ? t("notice.downloaded", { file: result.fileName ?? "" }) : exportFailureDetail(result.reason), 5000);
        }),
      });
      menu.addItem({
        label: t("index.download-png"),
        click: () => {
          void download_export_png(target)
            .then((result) => {
              showMessage(result.ok ? t("notice.downloaded", { file: result.fileName ?? "" }) : exportFailureDetail(result.reason), 6000);
            })
            .catch((error: unknown) => {
              showMessage(t("notice.imageFailed", { detail: exportFailureDetail(error) }), 7000);
            });
        },
      });
      menu.addItem({
        label: t("index.download-png-white"),
        click: () => {
          void download_export_png(target, { background: "#ffffff" })
            .then((result) => {
              showMessage(result.ok ? t("notice.downloaded", { file: result.fileName ?? "" }) : exportFailureDetail(result.reason), 6000);
            })
            .catch((error: unknown) => {
              showMessage(t("notice.imageFailed", { detail: exportFailureDetail(error) }), 7000);
            });
        },
      });
      menu.addItem({
        label: t("index.save-png-to-assets"),
        click: () => {
          void save_png_to_assets(target).catch((error: unknown) => {
            showMessage(t("notice.imageFailed", { detail: exportFailureDetail(error) }), 7000);
          });
        },
      });
      menu.addItem({
        label: t("index.png-export-options"),
        click: () => open_formula_png_options(target),
      });
    };

    const open_formula_png_options = (target: HTMLElement): void => {
      if (stopped || close_formula_png_options !== null || !target.isConnected) return;
      let dismissModal: (() => void) | undefined;
      const modal = document.createElement("dialog");
      modal.setAttribute("data-formula-png-options", "1");
      modal.setAttribute("aria-label", t("index.formula-png-export"));
      modal.className = "typst-formula-png-options";
      const makeChoice = (id: string, label: string, choices: readonly (readonly [string,string])[]) => {
        const labelNode = document.createElement("label");
        labelNode.textContent = label;
        const select = document.createElement("select");
        select.setAttribute("data-export-option",id);
        select.setAttribute("aria-label",label);
        for (const [value,text] of choices) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = text;
          select.append(option);
        }
        labelNode.append(select);
        modal.append(labelNode);
        return select;
      };
      const scale = makeChoice("scale", t("index.resolution-scale"), [["1","1×"],["2","2×"],["3","3×"],["4","4×"]]);
      scale.value = "3";
      const background = makeChoice("background", t("index.background"), [
        ["transparent",t("index.transparent")],["white",t("index.white")],["theme",t("index.current-theme")],
      ]);
      background.value = "transparent";
      // E2-06 / E4-02: opt-in equation number. The number is resolved from the
      // whole-document index when the dialog opens and re-resolved before every
      // export; a revision mismatch disables the action instead of drawing a
      // stale number. Default is off.
      const outlineRoot = scan_root_of(target);
      const outlineDocumentId = mode_document_id(target);
      const numberBlockId = target.getAttribute("data-node-id");
      const currentNumber = () => {
        if (outlineRoot === null || outlineDocumentId === null || numberBlockId === null) return null;
        try {
          const outline = equations.current(outlineRoot as HTMLElement);
          return outline?.ok ? resolveEquationNumber(outline, numberBlockId) : null;
        } catch {
          return null;
        }
      };
      const numberAtOpen = currentNumber();
      const numberLabel = document.createElement("label");
      const numberField = document.createElement("input");
      numberField.type = "checkbox";
      numberField.setAttribute("data-export-option", "equation-number");
      numberField.checked = false;
      numberField.disabled = numberAtOpen?.ok !== true;
      const numberText = document.createElement("span");
      numberText.textContent = numberAtOpen?.ok === true
        ? t("index.includeNumber", { number: formatEquationNumber(numberAtOpen.number) })
        : t("index.numberUnavailable");
      numberLabel.append(numberField, numberText);
      if (numberAtOpen?.ok !== true) {
        numberField.title = numberAtOpen === null ? t("index.outline-unavailable") : t("index.no-unique-number");
      }
      modal.append(numberLabel);
      const status = document.createElement("p");
      status.setAttribute("role","status");
      const focused = document.activeElement;
      let alive = true;
      const close = () => {
        if (!alive) return;
        alive = false;
        close_formula_png_options = null;
        if (dismissModal) dismissModal(); else modal.remove();
        if (focused instanceof HTMLElement && focused.isConnected) focused.focus();
      };
      close_formula_png_options = close;
      modal.addEventListener("close",close);
      modal.addEventListener("cancel",event => { event.preventDefault(); close(); });
      modal.addEventListener("keydown",event => {
        if (event.key === "Escape" && !event.isComposing) { event.stopPropagation(); event.preventDefault(); close(); }
      });
      const options = () => {
        const parsed = readFormulaPngOptions(scale.value,background.value);
        if (parsed === null) return null;
        const color = parsed.background === "transparent" ? null : parsed.background === "white" ? "#fff" :
          getComputedStyle(target).getPropertyValue("--b3-theme-background").trim();
        if (color === "" || (color !== null && !CSS.supports("color",color))) return null;
        return {scale:parsed.scale,background:color};
      };
      const buttons = document.createElement("div");
      let busy = false;
      const button = (id: string, label: string, handle: () => void) => {
        const control = document.createElement("button");
        control.type = "button";
        control.className = "b3-button b3-button--outline";
        control.setAttribute("data-formula-png-action",id);
        control.textContent = label;
        control.addEventListener("click",handle);
        buttons.append(control);
      };
      const numberChoice = (): { number: string } | null | "stale" => {
        if (!numberField.checked) return null;
        const now = currentNumber();
        if (now === null || now.ok !== true || numberAtOpen?.ok !== true || now.revision !== numberAtOpen.revision) return "stale";
        return { number: formatEquationNumber(now.number) };
      };
      const run = (action: (options: {scale:number;background:string|null;equationNumber:{number:string}|null}) => Promise<string>) => {
        if (busy || !alive) return;
        const value = options();
        if (value === null || !target.isConnected) { status.textContent = t("index.formula-or-background-unavailable"); return; }
        const numbering = numberChoice();
        if (numbering === "stale") {
          status.textContent = t("index.numbering-changed-export-cancelled");
          return;
        }
        busy = true;
        status.textContent = t("index.working");
        void action({ ...value, equationNumber: numbering }).then(text => { if (alive) status.textContent = text; }, () => {
          if (alive) status.textContent = t("index.failed-try-download-svg-from-the-formula-menu");
        }).finally(() => { busy = false; });
      };
      button("copy", t("index.copy-png"), () => run(async value => {
        const write = typeof ClipboardItem === "function" && typeof navigator.clipboard?.write === "function"
          ? (png: Promise<Blob>) => navigator.clipboard.write([new ClipboardItem({"image/png":png})]) : null;
        const result = await copyFormulaPng(write, async () => (await render_export_png(target,value))?.png ?? null);
        return result === "copied" ? t("index.png-copied") :
          t("index.png-copy-unavailable-use-download-png");
      }));
      button("download", t("index.download-png-2"), () => run(async value => {
        const result = await download_export_png(target,value);
        return result.ok ? t("index.downloadStarted", { file: result.fileName ?? "" }) : t("index.png-unavailable-use-download-svg");
      }));
      if (editable_mode_node(target) && is_block_math_element(target)) {
        const root = scan_root_of(target);
        const documentId = docIdOf(target);
        const blockId = target.getAttribute("data-node-id");
        const parent = target.parentElement?.closest("[data-node-id]") ?? null;
        const parentId = parent?.getAttribute("data-node-id");
        const opening_owner_current = () => root !== null && documentId !== null && !!blockId && !!parentId &&
          editable_mode_node(target) && is_block_math_element(target) && scan_root_of(target) === root &&
          docIdOf(target) === documentId && target.getAttribute("data-node-id") === blockId &&
          target.parentElement?.closest("[data-node-id]") === parent && parent?.getAttribute("data-node-id") === parentId;
        button("insert", t("index.save-png-to-assets"), () => {
          if (busy || !alive) return;
          if (!opening_owner_current()) { status.textContent = png_insert_owner_unavailable; return; }
          const value = options();
          if (value === null) return;
          const numbering = numberChoice();
          if (numbering === "stale") {
            status.textContent = t("index.numbering-changed-export-cancelled");
            return;
          }
          close();
          void save_png_to_assets(target, { ...value, equationNumber: numbering }, opening_owner_current)
            .catch(() => showMessage(t("index.asset-save-not-confirmed"), 6000));
        });
      }
      button("close", t("index.close"), close);
      modal.append(buttons,status);
      document.body.append(modal);
      try { modal.showModal(); dismissModal = contextMotion.mount(modal, target); }
      catch { close(); showMessage(t("index.export-options-unavailable"), 6000); return; }
      scale.focus();
    };

    /** E3-06：导出代码块预览（菜单与调试入口共用同一路径）。 */
    const export_typst_block = (block: HTMLElement, kind: "svg" | "png"): { ok: boolean; fileName?: string; reason?: string } => {
      const previewSelector = codePreviewSelector;
      const detected = detectTypstBlock(block as unknown as Parameters<typeof detectTypstBlock>[0]);
      if (detected.ok !== true) return { ok: false, reason: "not-typst-block" };
      if (kind === "svg") {
        const exported = read_export_svg(block, previewSelector);
        if (exported === null) return { ok: false, reason: "no-preview" };
        const fileName = typstBlockExportFileName(detected.nodeId, "svg");
        const result = triggerDownload(
          new Blob([exported.svg], { type: "image/svg+xml;charset=utf-8" }),
          fileName,
          {
            createObjectUrl: (blob) => URL.createObjectURL(blob),
            revokeObjectUrl: (url) => URL.revokeObjectURL(url),
            createAnchor: () => document.createElement("a"),
            appendToBody: (anchor) => { document.body.append(anchor as unknown as Node); },
          },
        );
        return result.ok ? { ok: true, fileName: result.fileName } : { ok: false, reason: (result as { reason?: string }).reason ?? "download-failed" };
      }
      // PNG 是异步的：这里返回受理状态，实际结果由调用方等待
      return { ok: true, fileName: typstBlockExportFileName(detected.nodeId, "png") };
    };

    /** E3-06：代码块右键菜单——识别 typst 代码块并提供t("index.copySourceAction")。 */
    const add_typst_block_menu = (menu: any, elements: any[]): boolean => {
      if (typeof menu?.addItem !== "function") return false;
      const targets = elements.filter((node) => {
        const detected = detectTypstBlock(node as unknown as Parameters<typeof detectTypstBlock>[0]);
        return detected.ok === true;
      });
      if (targets.length !== 1) return false;
      const detected = detectTypstBlock(targets[0] as unknown as Parameters<typeof detectTypstBlock>[0]);
      if (detected.ok !== true) return false;
      menu.addItem({
        label: t("index.copy-typst-block-source"),
        click: () => {
          if (stopped) return;
          const block = targets[0] as HTMLElement;
          const current = detect_code_preview(block);
          if (!block.isConnected || is_retired_scan_root(scan_root_of(block)) || current.ok !== true ||
            current.nodeId !== detected.nodeId || current.source !== detected.source) {
            showMessage(t("index.codeBlockChanged"), 6000);
            return;
          }
          void (async () => {
            try {
              const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
              if (typeof clipboard?.writeText !== "function") {
                showMessage(t("index.clipboardUnavailableCode"), 6000);
                return;
              }
              await clipboard.writeText(current.source);
              if (!stopped) showMessage(t("index.codeSourceCopied"), 5000);
            } catch (error) {
              if (!stopped) showMessage(t("notice.codeCopy", { detail: error instanceof Error ? error.message : String(error) }), 6000);
            }
          })();
        },
      });
      const exportBlock = (kind: "svg" | "png") => {
        const target = targets[0] as HTMLElement;
        if (kind === "svg") {
          const result = export_typst_block(target, "svg");
          showMessage(result.ok ? t("notice.downloaded", { file: result.fileName ?? "" }) : exportFailureDetail(result.reason), 5000);
          return;
        }
        void download_export_png(target, {
          containerSelector: "[data-typst-block-preview]",
          fileName: typstBlockExportFileName(target.getAttribute("data-node-id") ?? "", "png"),
        }).then((result) => {
          showMessage(result.ok ? t("notice.downloaded", { file: result.fileName ?? "" }) : exportFailureDetail(result.reason), 6000);
        });
      };
      menu.addItem({ label: t("index.download-block-svg"), click: () => exportBlock("svg") });
      menu.addItem({ label: t("index.download-block-png"), click: () => exportBlock("png") });
      return true;
    };

    const add_reference_menu = (menu: { addItem(item: { label: string; click(): void }): void }, source: HTMLElement) => {
      const id = source.getAttribute("data-node-id");
      const root = source.closest<HTMLElement>(".protyle-wysiwyg");
      const docId = mode_document_id(source);
      if (!id || !/^\d{14}-[a-z0-9]{7}$/.test(id) || !root || !docId || !editable_mode_node(source)) return;
      const current = (node: HTMLElement) => editable_mode_node(node) && mode_document_id(node) === docId &&
        node.getAttribute("data-node-id") === id && node.getAttribute("data-type") === "NodeParagraph";
      menu.addItem({label:pickerText("insert"),click:()=>{
        if (!picker.open(source,docId,protyle_roots.get(root))) showMessage(t("equation.unavailable"),4000);
      }});
      const link = source.querySelector<HTMLElement>("a[data-typst-equation-link]");
      const format = link && referenceAction(link);
      if (format) menu.addItem({label:t("refTemplate.edit"), click:format});
      const prior = source.getAttribute(equationRefAttribute);
      const priorTemplate = source.getAttribute(referenceTemplateAttribute);
      const updateParagraph = async (value:string|null) => {
        const valid = () => current(source) && scan_root_of(source) === root &&
          source.getAttribute(equationRefAttribute) === prior && source.getAttribute(referenceTemplateAttribute) === priorTemplate;
        if (!valid()) return false;
        await saveEquationReference(referencePost,id,prior,value,valid,priorTemplate);
        if (stopped) return false;
        for (const view of new Set([root,...document_mode_roots(docId)])) {
          for (const node of view.querySelectorAll<HTMLElement>(`[data-node-id="${id}"]`)) {
            if (!current(node) || scan_root_of(node)!==view || node.getAttribute(equationRefAttribute)!==prior) continue;
            if (value) node.setAttribute(equationRefAttribute,value);
            else { node.removeAttribute(equationRefAttribute); node.removeAttribute(referenceTemplateAttribute); }
          }
          refresh_numbers(view);
        }
        return true;
      };
      menu.addItem({label:t(prior ? "equation.changeParagraph" : "equation.external"),click:()=>{
        picker.open(source,docId,null,undefined,(target,owner)=>updateParagraph((owner===docId ? "" : owner+"#")+target.label));
      }});
      if (prior && parseEquationReference(prior)?.documentId) {
        menu.addItem({label:t("equation.removeParagraph"),click:()=>{
          void updateParagraph(null).catch(()=>showMessage(t("notice.refOpen"),4000));
        }});
        return;
      }
      menu.addItem({label:t("equation.reference"), click: async () => {
        if (close_equation_label || !current(source) || scan_root_of(source) !== root) return;
        const previous = source.getAttribute(equationRefAttribute);
        const previousTemplate = source.getAttribute(referenceTemplateAttribute);
        await equations.ensure(root);
        if (close_equation_label || !current(source) || scan_root_of(source) !== root) return;
        const outline = equations.current(root);
        if (!outline?.ok) { showMessage(t("equation.unavailable"), 4000); return; }
        const choices = outline.targets.filter(row => row.state === "unique");
        if (!previous && !choices.length) {
          showMessage(t("equation.noTargets"), 4000);
          return;
        }
        try {
          const post = createKernelPost(fetchPost as unknown as Parameters<typeof createKernelPost>[0]);
          const dismiss = openLabelDialog(document, previous ?? "", async label => {
            if (label === previous) return;
            const target = choices.find(row => row.label === label);
            await saveEquationReference(post, id, previous, label, () => {
              if (close_equation_label !== dismiss || !current(source) || scan_root_of(source) !== root ||
                  source.getAttribute(equationRefAttribute) !== previous) return false;
              if (!label) return true;
              const now = equations.current(root);
              return !!now?.ok && now.targets.some(row => row.state === "unique" && row.label === label &&
                row.blockId === target?.blockId && row.number === target.number);
            }, previousTemplate);
            if (stopped) return;
            for (const view of new Set([root, ...document_mode_roots(docId)])) {
              for (const node of view.querySelectorAll<HTMLElement>(`[data-node-id="${id}"]`)) {
                if (!current(node) || scan_root_of(node) !== view) continue;
                if (label) node.setAttribute(equationRefAttribute, label);
                else { node.removeAttribute(equationRefAttribute); node.removeAttribute(referenceTemplateAttribute); }
              }
              refresh_numbers(view);
            }
          }, () => false, () => { close_equation_label = null; }, "section", choices, numberingMotion, source);
          close_equation_label = dismiss;
        } catch {
          showMessage(t("notice.refOpen"), 5000);
        }
      }});
    };

    const on_block_icon_menu = (event: any) => {
      if (stopped) {
        return;
      }
      const menu = event?.detail?.menu;
      const elements: HTMLElement[] = event?.detail?.blockElements ?? [];
      if (!menu || typeof menu.addItem !== "function") {
        return;
      }
      const owner = elements[0] && mode_document_id(elements[0]);
      const ids = elements.map(el=>el.getAttribute("data-node-id") ?? "");
      if (owner && ids.every(id=>/^\d{14}-[a-z0-9]{7}$/.test(id)) &&
          elements.every(el=>mode_document_id(el)===owner && !el.closest(".protyle-wysiwyg__embed"))) {
        menu.addItem({label:t("group.structure"),icon:"iconTags",click:()=>{
          if (!stopped) void structure.open(owner,ids,elements[0]);
        }});
      }
      if (elements.length === 1 && elements[0].getAttribute("data-type") === "NodeParagraph") {
        add_reference_menu(menu, elements[0]);
        return;
      }
      // E3-06：typst 代码块先走自己的菜单（与数学菜单互不干扰）。
      if (elements.length === 1 && add_typst_block_menu(menu, elements)) return;
      const mathElements = elements.filter(
        (element) => is_block_math_element(element) || is_inline_math_element(element),
      );
      if (mathElements.length !== 1) {
        return; // 只处理单条公式，多选不猜
      }
      build_block_menu_items(menu, mathElements[0]);
    };
    this.eventBus.on("click-blockicon", on_block_icon_menu);
    track_event_unsubscribe("click-blockicon", on_block_icon_menu);

    // 单公式覆盖菜单（ADR 方案 B）：块属性三态，和文档级菜单同构。
    const apply_block_override = (element: HTMLElement, target: DocumentMode) => {
      const block_id = element.getAttribute("data-node-id");
      const root_id = mode_document_id(element);
      const isCurrentBlock = (candidate: HTMLElement) =>
        is_block_math_element(candidate) && candidate.getAttribute("data-node-id") === block_id &&
        mode_document_id(candidate) === root_id && editable_mode_node(candidate);
      if (!block_id || root_id === null || !isCurrentBlock(element)) {
        if (!stopped) showMessage(t("index.overrideUnavailable"), 5000);
        return;
      }
      const key = mode_sync_key(root_id,block_id);
      if (pending_mode_writes.has(key)) {
        showMessage(t("index.formulaModePending"), 3000);
        return;
      }
      pending_mode_writes.add(key);
      if (pending_mode_reads.delete(key)) dirty_mode_reads.add(key);
      const assertTarget = () => {
        if (!isCurrentBlock(element)) throw new Error(t("index.formulaBlockSwitched"));
      };
      const host = createDocumentModeHost(createKernelPost(fetchPost as unknown as Parameters<typeof createKernelPost>[0]));
      void host.applyMode(block_id,target,assertTarget)
        .then((confirmed) => {
          if (stopped) return;
          // A committed write still belongs to sibling views even if its origin pane closed.
          if (!dirty_mode_reads.has(key)) {
            const instances = new Set([element,...mode_block_targets(root_id,block_id)]);
            for (const candidate of instances) if (isCurrentBlock(candidate)) apply_confirmed_block_mode(candidate,confirmed);
          }
          signal_mode(root_id,target,block_id);
          showMessage(t("notice.blockMode", { label: target === "follow" ? t("index.followDocumentMode") : target === "typst" ? t("index.forceTypst") : t("index.forceKatex") }), 4000);
        })
        .catch((error: unknown) => {
          if (!stopped) showMessage(t("notice.blockFailed", { detail: error instanceof Error ? error.message : String(error) }), 6000);
        })
        .finally(() => finish_mode_write(root_id,block_id));
    };


    // 双击入口：只接管**已被本插件渲染**的公式（此时宿主的公式编辑已不可用），
    // 因此不会抢占未接管公式的宿主原生行为。用 document 捕获阶段，跨视图统一生效。
    const on_math_dblclick = (event: MouseEvent) => {
      if (stopped) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const host = target?.closest?.('[data-type="NodeMathBlock"], span[data-type~="inline-math"]') as HTMLElement | null;
      if (host === null || !host.hasAttribute("data-render-typst")) {
        return;
      }
      // 宿主原生浮窗才是主编辑入口：不阻止默认行为；若宿主没有弹出浮窗，
      // 定时回退到自绘编辑器（patched/嵌入宿主上尤其需要这条兜底）。
      // 若宿主没有浮窗（少数嵌入/导出场景），短延迟后回退到自绘编辑器。
      if (typeof document.defaultView?.getComputedStyle !== "function") {
        // 无真实布局的极小 DOM 夹具：没有原生浮窗可等，直接走自绘回退。
        open_formula_editor(host);
        return;
      }
      setTimeout(() => {
        if (stopped || !host.isConnected || host_formula_editor_visible()) return;
        open_formula_editor(host);
      }, 180);
    };
    if (!mobile_frontend) {
      document.addEventListener("dblclick", on_math_dblclick, true);
      dblclick_listener = on_math_dblclick;
    }

    // 键盘入口（E2-07『无鼠标可完成主要操作』）：聚焦到已渲染公式上按 Ctrl/Cmd+Enter 打开编辑器。
    const on_math_keydown = (event: KeyboardEvent) => {
      if (stopped) {
        return;
      }
      // 与公式编辑器一致：组合期间的按键交还给输入法（兼容旧式 keyCode 229）。
      if (event.isComposing === true || event.keyCode === 229) {
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.key !== "Enter") {
        return;
      }
      const target = event.target as HTMLElement | null;
      const host = target?.closest?.('[data-type="NodeMathBlock"], span[data-type~="inline-math"]') as HTMLElement | null;
      if (host === null || !host.hasAttribute("data-render-typst") || native_preview_claims.has(host)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      open_formula_editor(host);
    };
    if (!mobile_frontend) {
      document.addEventListener("keydown", on_math_keydown, true);
      keydown_listener = on_math_keydown;
    }

    stopPreviewSelection = observePreviewSelection(document);
    stopSelectControls = installPluginSelectControls(document.body);

    // 跨标签同步：收到同 origin 的档位信号后，**重新向内核读取属性**再重扫（信号不承载真相）。
    const on_document_mode_storage = (event: StorageEvent) => {
      if (stopped || event.key !== documentModeSignalKey) {
        return;
      }
      const signal = parseDocumentModeSignal(event.newValue);
      if (signal === null) {
        return;
      }
      reconcile_mode_signal(signal.docId,signal.blockId);
    };
    window.addEventListener("storage", on_document_mode_storage);
    // storage 是浏览器事件，不在宿主 eventBus 的类型表里，因此直接走 unload 清理。
    storage_listener = on_document_mode_storage;

    const on_destroy_protyle = (event: any) => {
      if (stopped) {
        return;
      }
      const p = event.detail.protyle;
      if (p?.wysiwyg?.element === indexedFormulaRoot && indexedFormulaRoot !== null) dismissFormulaIndex?.();
      if (p?.wysiwyg?.element instanceof HTMLElement) {
        equations.forget(p.wysiwyg.element);
        forget_doc_root(p.wysiwyg.element);
      }
      const observer = protyle_observer_map.get(p);
      if (observer) {
        observer.disconnect();
        protyle_observer_map.delete(p);
        // console.log("observer disconnected");
      }
      // E1-03.d1/d2：销毁是真正失效边界。只释放该 protyle 范围内的认领与调度
      // consumer，并 abort 其范围内仍在途的 compile；其他视图/导出保持运行。
      try {
        release_destroyed_protyle_claims(p);
      } catch (error) {
        console.warn("[typst] 释放销毁文档的公式生命周期失败:", error);
      }
      // console.log(`Destroy Protyle. id: ${p.id}, block id: ${p.block.id}`);
    };
    this.eventBus.on("destroy-protyle", on_destroy_protyle);
    track_event_unsubscribe("destroy-protyle", on_destroy_protyle);

    // 全局兜底扫描：覆盖所有"事件早于插件就绪"的已打开文档。
    // 不再等待 wasm：扫描只做标记与清理，真正渲染时才由 render_*_once 按需初始化。
    // 这样普通文档（没有 Typst 公式）整个会话都不会下载那个 21.7MB 的 wasm。
    const scan_all_protyle = () => {
      if (stopped) {
        return;
      }
      // 在已打开文档里启用插件时，不会重发 static 事件。首扫时也要监听
      // 这些页签，否则之后一次 HTML 重建就会丢失已挂载的 ShadowRoot。
      try {
        const { getAllEditor } = siyuanApi as { getAllEditor?: () => Array<{ protyle?: IProtyle }> };
        for (const editor of getAllEditor?.() ?? []) {
          const p = editor?.protyle;
          if (p?.wysiwyg?.element?.isConnected && p.contentElement?.contains(p.wysiwyg.element)) {
            attach_observer(p);
          }
        }
      } catch (error) {
        console.warn("[typst] 无法枚举已打开的编辑器，继续扫描文档:", error);
      }
      document
        .querySelectorAll<HTMLElement>(".protyle-wysiwyg")
        .forEach(sync_typst_math_flag);
      scan_element(document.body);
    };
    try {
      scan_all_protyle();
      // 思源懒渲染回填占位节点需要时间，稍后复扫一次
      let initial_rescan_timer: ReturnType<typeof setTimeout> | null = null;
      initial_rescan_timer = setTimeout(() => {
        if (initial_rescan_timer !== null) {
          pending_timers.delete(initial_rescan_timer);
        }
        if (stopped) {
          return;
        }
        scan_all_protyle();
      }, 1500);
      pending_timers.add(initial_rescan_timer);
    } catch (e) {
      console.error("[typst] 初始扫描失败:", e);
    }

    // 样式：
    // 1) typst-math 文档中，尚未接管的公式先隐藏 KaTeX 内容（含其报错红字），避免闪烁；
    // 2) 隐藏文档首段的 <!-- typst-math --> 标记段落本身。
    const style_element = document.createElement("style");
    style_element.id = "siyuan-typst-math-style";
    style_element.textContent = `
/* The outer document has no authority to hide a projected source document. */
.protyle-wysiwyg[data-typst-math="1"] div.render-node[data-type="NodeMathBlock"]:not([data-render-typst]):not([data-typst-katex-fallback]):not([data-type="NodeBlockQueryEmbed"] > .protyle-wysiwyg__embed *),
.protyle-wysiwyg[data-typst-math="1"] span[data-type~="inline-math"]:not([data-render-typst]):not([data-typst-katex-fallback]):not([data-type="NodeBlockQueryEmbed"] > .protyle-wysiwyg__embed *) {
  color: transparent !important;
}
.protyle-wysiwyg[data-typst-math="1"] [data-typst-math-marker="1"] {
  display: none;
}
/* 行内公式左右外边距：默认关闭时两个属性都不存在；只由设置显式打标。 */
span[data-type~="inline-math"][data-typst-inline-margin-left="1"] { margin-left: var(--typst-inline-margin-left, 0px) !important; }
span[data-type~="inline-math"][data-typst-inline-margin-right="1"] { margin-right: var(--typst-inline-margin-right, 0px) !important; }
/* 编译失败余辉（#4 ghost）：保留上一次成功渲染但置灰，退出编辑后再显示错误。 */
[data-typst-ghost="1"] {
  --typst-math-fill: var(--typst-math-muted, #8b949e);
  --typst-math-stroke: var(--typst-math-muted, #8b949e);
  --glyph_fill: var(--typst-math-muted, #8b949e);
  opacity: var(--typst-math-ghost-opacity, .55);
  filter: grayscale(1);
}
[data-typst-ghost="1"] svg { pointer-events: none; }
/* 公式容器：背景/焦点均由插件变量控制；去掉浏览器默认的黑色 focus ring。 */
/* Keep hover backdrops below the glyphs and inside the document's scroll clip. */
[data-typst-preview], .typst-formula-editor__preview { position: relative; isolation: isolate; }
[data-typst-preview] { background: var(--typst-math-background, transparent); border-radius: 3px; }
[data-typst-preview="block"] { display: block; width: 100%; box-sizing: border-box; }
@media screen {
  /* The outer flex baseline follows the SVG/MathML line, including its
     descent. Scrolling an inline-block directly would align its bottom. */
  :is(.protyle-wysiwyg, .table__cell-rich) span[data-type~="inline-math"]:has(> [data-typst-preview="inline"]) {
    display: inline-flex;
    align-items: baseline;
    max-width: calc(100% - var(--typst-gap-left, 0px) - var(--typst-gap-right, 0px));
  }
  span[data-typst-inline-margin-left="1"] { --typst-gap-left: var(--typst-inline-margin-left, 0px); }
  span[data-typst-inline-margin-right="1"] { --typst-gap-right: var(--typst-inline-margin-right, 0px); }
  :is(.protyle-wysiwyg, .table__cell-rich) :is(span[data-type~="inline-math"], .katex-display) > [data-typst-preview] {
    min-width: 0;
    overflow-x: auto;
    overscroll-behavior-x: contain;
  }
}
/* Keep touch overlay scrollbars clear of descenders without shifting the
   equation or its number. The host frame already supplies bottom spacing. */
@media screen and (pointer: coarse) {
  .katex-display > [data-typst-preview="block"] {
    padding-block-end: 6px;
    margin-block-end: -6px;
  }
}
/* 块公式单击时应让思源放置光标。整块 user-select: all 会在按下时选中源码。 */
[data-typst-preview="block"]:has(> [data-typst-source]) { user-select: auto; }
[data-typst-preview="inline"]:has(> [data-typst-source]) { user-select: all; }
[data-typst-preview] > [data-typst-source] {
  position: absolute; inset: 0; overflow: hidden; pointer-events: none;
  opacity: 0 !important; white-space: pre; user-select: all;
}
[data-typst-preview]:focus { outline: none; }
[data-typst-preview]:focus-visible { outline: 1px solid var(--b3-theme-primary, #3575f0); outline-offset: 2px; }
${formulaToolbarCss}
${toolPopupCss}
${selectControlsCss}
${pluginScrollbarCss}
${equationLinksCss}
${backlinkCss}
${templateEditorCss}
/* Center short formulas. For wide ones, consume the empty left gutter before
   scrolling the formula. Only the label column has a minimum width. */
.protyle-wysiwyg [data-type="NodeMathBlock"] > [data-typst-equation-number]:has(> [data-typst-preview="block"]) {
  container: typst-numbered / inline-size;
  display: grid;
  grid-template-columns: minmax(0,1fr) minmax(0,max-content) minmax(auto,1fr);
  align-items: center;
  position: relative;
}
[data-typst-row-aligned]::after { visibility:hidden; }
/* The number belongs to the holder, outside the scrolling SVG viewport. */
[data-typst-row-aligned] > [data-typst-preview="block"] { position:static; }
[data-typst-equation-number] > [data-typst-preview="block"] { grid-column: 2; overflow-x: auto; }
[data-typst-equation-number]:has(> [data-typst-preview="block"])::after {
  content: attr(data-typst-equation-number);
  grid-column: 3;
  justify-self: end;
  margin-inline: .6em min(var(--typst-equation-inset,2em),8cqi);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  pointer-events: none;
}
/* Use the holder width so narrow panes and indented blocks also reflow. */
@container typst-numbered (max-width: 30em) {
  [data-typst-equation-number]:not([data-typst-row-aligned]) > [data-typst-preview="block"] { grid-column: 1 / -1; }
  [data-typst-equation-number]:not([data-typst-row-aligned]):has(> [data-typst-preview="block"])::after {
    grid-column: 1 / -1;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: end;
    margin-top: .25em;
  }
}
/* 转换结果的双栏 diff 模态（E3-02）：自建、不依赖宿主 Dialog。 */
.typst-conversion-modal {
  position: fixed; inset: 0; z-index: 9999;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, .45);
}
.typst-conversion-modal__panel {
  max-width: 860px; width: calc(100% - 48px); max-height: 80vh; overflow: auto;
  background: var(--b3-theme-background, #fff); color: var(--b3-theme-on-background, #222);
  border-radius: 6px; padding: 16px; box-shadow: 0 8px 32px rgba(0, 0, 0, .3);
}
.typst-conversion-modal__title { font-weight: 600; margin-bottom: 12px; }
.typst-conversion-modal__footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.typst-conversion-diff__row { border-top: 1px solid var(--b3-border-color, #e0e0e0); padding: 8px 0; }
.typst-conversion-diff__row--refused, .typst-conversion-diff__row--unchanged { opacity: .7; }
.typst-conversion-diff__badges { font-size: 12px; opacity: .8; }
.typst-conversion-preview[data-typst-conversion-modal] {
  box-sizing: border-box;
  width: min(680px, calc(100% - 32px));
  max-height: calc(100vh - 32px);
  max-height: calc(100dvh - 32px);
  overflow-wrap: anywhere;
}
.typst-conversion-preview[open] {
  display: flex;
  flex-direction: column;
}
.typst-conversion-preview > section { overflow: auto; overscroll-behavior: contain; }
.typst-conversion-preview > :not(section) { flex: none; }
.typst-conversion-preview > select { align-self: start; max-width: 100%; }
.typst-conversion-diff__columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
  gap: 12px;
}
.typst-conversion-diff__source, .typst-conversion-diff__target {
  margin: 4px 0 0; padding: 6px; white-space: pre-wrap; word-break: break-all;
  background: var(--b3-theme-surface, #f5f5f5); border-radius: 4px; font-family: inherit;
}
.typst-conversion-diff__note { margin: 4px 0 0; font-size: 12px; color: var(--b3-theme-on-surface, #666); }
/* Folded previews reflow source lines. Reserve the gutter width without stale numbers. */
.protyle-util__scroll:has(.typst-assist-folded:not([hidden])) .protyle-linenumber__rows { visibility: hidden; }
.typst-assist-controls > button[hidden] { display: none !important; }
/* Keep focus in the native textarea; show which completion arrows/Enter will accept. */
.typst-formula-editor__suggestions[hidden] { display: none !important; }
.typst-formula-editor__suggestion { padding: 3px 8px; cursor: pointer; }
.typst-formula-editor__suggestion--active {
  background: var(--b3-list-hover, rgba(125, 125, 125, .2));
  box-shadow: inset 2px 0 var(--b3-theme-primary, #2959ac);
}
.typst-formula-editor__snippets, .typst-formula-editor__snippet-count {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
}
.typst-formula-editor__snippet-status { color: var(--b3-theme-on-surface, #555); }
.typst-formula-editor__snippet-status[hidden], .typst-formula-editor__snippet-preferences[hidden] { display: none !important; }
.typst-formula-editor__snippet-group, .typst-formula-editor__snippet-groups,
.typst-formula-editor__snippet-preferences > div, .typst-formula-editor__snippet-preferences label {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
}
.typst-formula-editor__snippet-group [data-snippet-category] { font-weight: 600; }
.typst-formula-editor__snippet-preferences { padding: 6px; }
.typst-formula-png-options { color: var(--b3-theme-on-background); background: var(--b3-theme-background); border: 1px solid var(--b3-border-color); padding: 16px; max-width: calc(100vw - 32px); }
.typst-formula-png-options::backdrop { background: rgba(0,0,0,.4); }
.typst-formula-png-options label { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.typst-formula-png-options > div { display: flex; flex-wrap: wrap; gap: 8px; }
[data-scoped-preset-dialog] label { display: grid; }
[data-scoped-preset-dialog] textarea { width: min(560px,74vw); font-family: monospace; }
` + typstMathBlockLayoutStyles + draftHighlightStyles + typstSettingsStyles;
    style = style_element;
    document.getElementById(style_element.id)?.remove();
    document.head.append(style_element);
  }

  onunload() {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    const stop_native_export = this.nativeExportStop;
    this.nativeExportStop = null;
    if (stop_native_export !== null) {
      try { stop_native_export(); } catch (error) { console.warn("[typst] 停止原生导出接管失败:", error); }
    }
    const stop_runtime = this.runtimeStop;
    this.runtimeStop = null;
    if (stop_runtime !== null) {
      try {
        stop_runtime();
      } catch (error) {
        console.warn("[typst] 停止运行时失败:", error);
      }
    }
    // 注销注册表渲染器：只在认领释放、调度器/service 停机之后执行，
    // patched 思源上卸载后不会残留认领逻辑。
    const registry_api = this as any;
    if (typeof registry_api.unregisterMathRenderer === "function") {
      try {
        registry_api.unregisterMathRenderer("siyuan-typst-math");
      } catch (e) {
        console.warn("[typst] 注销渲染器失败:", e);
      }
    }
  }
}

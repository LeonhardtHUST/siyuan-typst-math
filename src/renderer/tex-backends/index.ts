/**
 * OPT-TEX-01 · TeX 后端工厂与身份描述（契约 B / `ARCHITECTURE-FREEZE.md` §6、§2、§9）。
 *
 * 本模块是 `src/renderer/tex-backends/` 的唯一公共入口，但**没有任何生产调用方**：
 * 未接进 `src/index.ts`，未接入任何渲染路径（D3：Temml 不进默认、不接线）。
 *
 * 两个后端同名同接口，身份不同：
 * - `temml`：实验后端，原生 `mathml`，净增 brotli 93,250 B（宿主已自带 KaTeX，属净增而非替代）；
 * - `katex`：**仅测试/对照**的样板实现（T-3），原生 `html`，净增 0（生产 KaTeX 由宿主负责）。
 */

import { createTemmlBackend, TEMML_BASELINE_VERSION } from "./temml-backend.ts";
import { createKatexReferenceBackend, KATEX_REFERENCE_VERSION } from "./katex-reference.ts";
import type { TexBackend, TexBackendId, TexBackendIdentity, TexModuleLoader } from "./types.ts";

export type * from "./types.ts";
export { createTemmlBackend, TEMML_BASELINE_VERSION } from "./temml-backend.ts";
export type { TemmlBackendOptions, TemmlLike, TemmlModuleLoader } from "./temml-backend.ts";
export { createKatexReferenceBackend, KATEX_REFERENCE_VERSION } from "./katex-reference.ts";
export type { KatexLike, KatexModuleLoader, KatexReferenceOptions } from "./katex-reference.ts";

/**
 * Temml `dist/temml.mjs` 的 brotli 体积（ARCHITECTURE-FREEZE §3.1 实测 93,250 B；
 * 本轮复测同值）。这是**净增**传输量：宿主已自带 KaTeX，两个引擎不会互相替代。
 * CSS 与字体不计入（见 `docs/engineering/OPT/reports/TEMML-EVALUATION.md` §3）。
 */
const TEMML_EXTRA_TRANSFER_BYTES = 93_250;

const identity = (
  id: TexBackendId,
  version: string,
  output: TexBackendIdentity["output"],
  extraTransferBytes: number,
): TexBackendIdentity => Object.freeze({ id, version, output, extraTransferBytes });

const IDENTITIES: Readonly<Record<TexBackendId, TexBackendIdentity>> = Object.freeze({
  // 宿主的 KaTeX 是既有资产：对照臂不新增任何传输字节。
  katex: identity("katex", KATEX_REFERENCE_VERSION, "html", 0),
  temml: identity("temml", TEMML_BASELINE_VERSION, "mathml", TEMML_EXTRA_TRANSFER_BYTES),
});

/** 全部后端身份（纯数据、已冻结）。顺序固定：katex 在前 = 默认仍是 KaTeX。 */
export const texBackendIdentities: readonly TexBackendIdentity[] = Object.freeze([
  IDENTITIES.katex,
  IDENTITIES.temml,
]);

/**
 * 后端身份描述。纯数据：可 `JSON.stringify`、可 `deepEqual`、不含函数与宿主句柄。
 * `version` 是声明的对照/基线版本；运行时真实版本以 `rendered.version` 为准。
 * 未知 id 属调用方编程错误，直接抛 `TypeError`（本函数不参与渲染，不受 F-1/T-4 约束）。
 */
export const describeTexBackendIdentity = (id: TexBackendId): TexBackendIdentity => {
  const descriptor = IDENTITIES[id];
  if (descriptor === undefined) throw new TypeError(`unknown TeX backend id: ${String(id)}`);
  return descriptor;
};

export type CreateTexBackendOptions = {
  /** 模块加载器注入（测试/未来接线用）；由后端在加载时做结构校验。 */
  readonly load?: TexModuleLoader;
  /** mhchem contrib 加载器注入（可选，默认不挂，理由见各后端头部注释）。 */
  readonly loadMhchem?: TexModuleLoader;
  /** 源文长度预算，缺省 32,768。 */
  readonly maxSourceLength?: number;
};

/**
 * 工厂：按 id 造后端实例。构造**零副作用**（不加载模块、不探测 mhchem、不碰 DOM），
 * 因此 `createTexBackend("temml")` 在 temml 未安装时也成功返回实例，
 * 只是 `render()` 得 `unavailable`（契约测试钉死这一点）。
 */
export const createTexBackend = (id: TexBackendId, options: CreateTexBackendOptions = {}): TexBackend => {
  if (id === "temml") return createTemmlBackend(options);
  if (id === "katex") return createKatexReferenceBackend(options);
  throw new TypeError(`unknown TeX backend id: ${String(id)}`);
};

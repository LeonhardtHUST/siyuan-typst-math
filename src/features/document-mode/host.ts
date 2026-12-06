/**
 * E2-01 的宿主适配：文档属性的读取与三态写入。
 *
 * 只调用两个内核接口：`/api/attr/getBlockAttrs`（读）与 `/api/attr/setBlockAttrs`（写）。
 * 每次变更把两项都放进同一个内核请求；即使另一视图也从旧快照
 * 切换档位，后执行的事务仍只会留下自己选中的属性。
 *
 * 关键未知点（必须由真实宿主确认，不能靠猜）：`setBlockAttrs` 里如何**删除**一个属性。
 * 本模块用 `null` 表达删除；若宿主不支持，`applyDocumentMode` 会通过写后读回校验发现并报错，
 * 而不是静默留下脏属性。
 */
import {
  documentModeAttributes,
  planDocumentModeUpdate,
  readDocumentMode,
  type DocumentMode,
  type DocumentModeState,
} from "./mode.ts";

export type KernelPostLike = (
  path: string,
  body: Record<string, unknown>,
) => Promise<{ code?: number; msg?: string; data?: unknown }>;

export class DocumentModeHostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentModeHostError";
  }
}

export type DocumentModeHost = {
  readonly readMode: (docId: string) => Promise<DocumentModeState>;
  /** 把文档切到目标档位；返回写后读回的状态。失败抛错，不静默。 */
  readonly applyMode: (docId: string, target: DocumentMode, assertTarget?: () => void) => Promise<DocumentModeState>;
};

const extractAttrs = (data: unknown): Record<string, string | null | undefined> => {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new DocumentModeHostError("getBlockAttrs returned invalid attributes");
  }
  const candidate = Object.prototype.hasOwnProperty.call(data,"attrs") ? (data as { attrs?: unknown }).attrs : data;
  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new DocumentModeHostError("getBlockAttrs returned invalid attributes");
  }
  const attrs: Record<string, string | null | undefined> = Object.create(null);
  for (const key of [documentModeAttributes.typst, documentModeAttributes.katex]) {
    if (!Object.prototype.hasOwnProperty.call(candidate,key)) continue;
    const value = (candidate as Record<string, unknown>)[key];
    if (typeof value === "string") attrs[key] = value;
    else if (value === null) attrs[key] = null;
    else throw new DocumentModeHostError("getBlockAttrs returned invalid policy attribute");
  }
  return attrs;
};

export const createDocumentModeHost = (post: KernelPostLike): DocumentModeHost => {
  const readMode = async (docId: string): Promise<DocumentModeState> => {
    const response = await post("/api/attr/getBlockAttrs", { id: docId });
    if (response.code !== 0) {
      throw new DocumentModeHostError(`getBlockAttrs failed (${response.code}): ${response.msg ?? ""}`);
    }
    return readDocumentMode(extractAttrs(response.data));
  };

  const applyMode = async (docId: string, target: DocumentMode, assertTarget?: () => void): Promise<DocumentModeState> => {
    assertTarget?.();
    const current = await readMode(docId);
    assertTarget?.();
    const update = planDocumentModeUpdate(current, target);
    if (update.set.length === 0 && update.remove.length === 0) {
      return current;
    }
    const attrs: Record<string, string | null> = {
      [documentModeAttributes.typst]: null,
      [documentModeAttributes.katex]: null,
    };
    for (const name of update.set) attrs[name] = "1";
    const response = await post("/api/attr/setBlockAttrs", { id: docId, attrs });
    if (response.code !== 0) {
      throw new DocumentModeHostError(`setBlockAttrs failed (${response.code}): ${response.msg ?? ""}`);
    }
    // 写后读回：宿主若不支持 null 删除，这里会发现互斥属性并存，抛错而不是假装成功。
    const after = await readMode(docId);
    if (after.mode !== target || after.conflict) {
      throw new DocumentModeHostError(
        `document mode not applied: wanted ${target}, got ${after.mode}${after.conflict ? " (conflict)" : ""}`,
      );
    }
    return after;
  };

  return { readMode, applyMode };
};

/** 属性名集合，供 UI 提示用（避免调用方硬编码字符串）。 */
export const documentModeAttributeNames: readonly string[] = [
  documentModeAttributes.typst,
  documentModeAttributes.katex,
];

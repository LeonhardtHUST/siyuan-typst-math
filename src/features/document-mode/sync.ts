/**
 * E2-01 的跨视图同步信号（同一浏览器的多个标签/窗口）。
 *
 * 背景（真机实测）：宿主**不广播仅属性变更**，因此 A 标签切档位后 B 标签收不到任何 ws 消息。
 * 浏览器自身的 `storage` 事件是同一 origin 下唯一不依赖宿主的通道，所以用它作"信号"，
 * 收到信号的一方**重新向内核读取属性**（信号不承载真相，真相永远来自内核）。
 *
 * 适用范围（必须如实告知）：同一浏览器同一 origin 的不同标签/窗口。
 * SiYuan 桌面版的多窗口若共用同一 profile，也同样适用；不共用时无效。
 */

export const documentModeSignalKey = "siyuan-typst-math:document-mode";

export type DocumentModeSignal = {
  readonly docId: string;
  /** Absent for document mode; otherwise one persisted math block in that document. */
  readonly blockId?: string;
  /** 目标档位，仅用于日志/诊断；接收方不据此直接渲染。 */
  readonly mode: string;
  readonly at: number;
};

export type StorageLike = {
  setItem: (key: string, value: string) => void;
};

/** 发出信号；任何异常都不得影响主流程（切档位本身已经成功）。 */
export const publishDocumentModeSignal = (
  storage: StorageLike | null | undefined,
  signal: DocumentModeSignal,
): boolean => {
  if (storage === null || storage === undefined) return false;
  try {
    storage.setItem(documentModeSignalKey, JSON.stringify(signal));
    return true;
  } catch {
    return false;
  }
};

/** 解析信号；格式不对或不是本插件的键都返回 null（绝不抛错）。 */
export const parseDocumentModeSignal = (raw: unknown): DocumentModeSignal | null => {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 1024) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object") return null;
  const candidate = parsed as Partial<DocumentModeSignal>;
  const isId = (value:unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
  if (!isId(candidate.docId) || typeof candidate.mode !== "string") return null;
  if (candidate.blockId !== undefined && !isId(candidate.blockId)) return null;
  if (typeof candidate.at !== "number" || !Number.isFinite(candidate.at)) return null;
  return { docId: candidate.docId, mode: candidate.mode, at: candidate.at,
    ...(candidate.blockId === undefined ? {} : {blockId:candidate.blockId}) };
};

/**
 * 是否需要在本上下文处理该信号：
 *   - 信号有效；
 *   - 且该文档确实在本上下文打开（否则无谓重扫）。
 */
export const shouldHandleDocumentModeSignal = (
  signal: DocumentModeSignal | null,
  openDocIds: readonly string[],
): boolean => signal !== null && openDocIds.includes(signal.docId);

/** 从 `.protyle-wysiwyg` 根收集当前打开的文档 id（去重、忽略空值）。 */
export const collectOpenDocIds = (roots: readonly unknown[]): readonly string[] => {
  const ids = new Set<string>();
  for (const root of roots) {
    if (root === null || typeof root !== "object") continue;
    const block = (root as { block?: { rootID?: unknown } }).block;
    const rootId = block?.rootID;
    if (typeof rootId === "string" && rootId.length > 0) ids.add(rootId);
  }
  return [...ids];
};

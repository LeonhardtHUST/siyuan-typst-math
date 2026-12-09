/**
 * WP-C R3：刚创建的公式回退会话。
 *
 * 会话记录「哪个公式元素是刚由快捷建式 / 宿主 ￥￥ 建出来的」，并给出唯一的
 * 有效性判定。所有判定都 fail-closed：任一条件不满足即视为无效，按键交还宿主。
 *
 * 契约（PLAN-20261208 §2.3）：
 * - 元素仍连接；
 * - `data-content` 为空（inline 与 block 都看这个属性）；
 * - 用户还没有在数学编辑面板输入过内容；
 * - 距创建 < 15s；
 * - 所在文档仍是可编辑态（由 installer 注入 `isEditable`）。
 */
import { formulaSessionTtlMs, type ShortcutSymbols } from "./symbol-shortcut.ts";

export type FormulaSessionKind = "inline" | "block";
export type FormulaSessionOrigin = "shortcut" | "host";

export type FormulaSession = {
  /** 公式元素（inline-math span 或 NodeMathBlock）。 */
  element: Element;
  kind: FormulaSessionKind;
  /** 创建它时输入/恢复的原始符号，回退时原样写回。 */
  symbols: ShortcutSymbols;
  /** `shortcut` = 插件建的行内公式；`host` = 宿主由 ￥￥ 建出的空块公式。 */
  origin: FormulaSessionOrigin;
  createdAt: number;
  /** 用户是否已经在该公式的数学编辑面板里输入过（一旦输入即作废）。 */
  panelInputSeen: boolean;
  /** 面板容器（`.protyle-util`）与面板 textarea；由 open-noneditableblock 补齐。 */
  panel: Element | null;
  textarea: HTMLTextAreaElement | null;
  /** 所在 `.protyle-wysiwyg` 根。 */
  root: Element | null;
  /** 宿主 protyle 实例；用于宿主 undo。可能是 null（未注入 protyleOf 等）。 */
  protyle: unknown;
};

export type SessionValidityOptions = Readonly<{
  now?: () => number;
  ttlMs?: number;
  /** 文档可编辑态由 installer 注入（本模块不 import 设置/宿主模块）。 */
  isEditable?: (session: FormulaSession) => boolean;
}>;

export type RegisterSessionInput = Readonly<{
  element: Element;
  kind: FormulaSessionKind;
  symbols: ShortcutSymbols;
  origin: FormulaSessionOrigin;
  createdAt?: number;
  root?: Element | null;
  protyle?: unknown;
}>;

export type SessionRegistry = Readonly<{
  register: (input: RegisterSessionInput) => FormulaSession;
  byElement: (element: Element | null | undefined) => FormulaSession | null;
  byPanel: (node: unknown) => FormulaSession | null;
  associatePanel: (session: FormulaSession, panel: Element | null, textarea: HTMLTextAreaElement | null) => void;
  markPanelInput: (node: unknown) => FormulaSession | null;
  isValid: (session: FormulaSession | null | undefined) => boolean;
  invalidate: (session: FormulaSession | null | undefined) => boolean;
  consume: (session: FormulaSession | null | undefined) => boolean;
  all: () => FormulaSession[];
  size: () => number;
  clear: () => void;
}>;

export type { ShortcutSymbols };

const defaultNow = (): number => Date.now();

const attributeOf = (element: Element | null, name: string): string | null => {
  if (element === null || typeof element.getAttribute !== "function") {
    return null;
  }
  try {
    const value = element.getAttribute(name);
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
};

/** `data-content` 为空/缺失 → 还没有内容。 */
export const hasEmptyFormulaContent = (element: Element | null | undefined): boolean => {
  if (element === null || element === undefined) {
    return false;
  }
  const content = attributeOf(element as Element, "data-content");
  return content === null || content.trim() === "";
};

const isConnectedElement = (element: Element | null | undefined): boolean => {
  if (element === null || element === undefined) {
    return false;
  }
  const record = element as Element & { isConnected?: unknown; parentNode?: unknown; nodeType?: unknown };
  if (record.isConnected === true) {
    return true;
  }
  let current: unknown = element;
  for (let guard = 0; guard < 200; guard += 1) {
    if (current === null || current === undefined || typeof current !== "object") {
      return false;
    }
    const node = current as { nodeType?: unknown; parentNode?: unknown; isDocument?: unknown };
    if (node.nodeType === 9 || node.isDocument === true) {
      return true;
    }
    current = node.parentNode ?? null;
  }
  return false;
};

/**
 * 有效性判定（纯函数，便于单测覆盖矩阵）。
 * 顺序固定：元素连接 → 内容为空 → 面板未输入 → 未超时 → 文档可编辑。
 */
export const isFormulaSessionValid = (
  session: FormulaSession | null | undefined,
  options: SessionValidityOptions = {},
): boolean => {
  if (session === null || session === undefined) {
    return false;
  }
  if (!isConnectedElement(session.element)) {
    return false;
  }
  if (!hasEmptyFormulaContent(session.element)) {
    return false;
  }
  if (session.panelInputSeen === true) {
    return false;
  }
  const now = options.now ?? defaultNow;
  const ttlMs = options.ttlMs ?? formulaSessionTtlMs;
  const age = now() - session.createdAt;
  if (!(age >= 0 && age < ttlMs)) {
    return false;
  }
  if (options.isEditable !== undefined && options.isEditable(session) !== true) {
    return false;
  }
  return true;
};

const containsNode = (ancestor: unknown, node: unknown): boolean => {
  let current: unknown = node;
  for (let guard = 0; guard < 200; guard += 1) {
    if (current === ancestor) {
      return true;
    }
    if (current === null || current === undefined || typeof current !== "object") {
      return false;
    }
    const record = current as { parentNode?: unknown };
    current = record.parentNode ?? null;
  }
  return false;
};

/** 面板会话还要求 target 是 textarea 本身或面板内节点。 */
const panelMatches = (session: FormulaSession, node: unknown): boolean => {
  if (session.textarea !== null && session.textarea === node) {
    return true;
  }
  if (session.panel !== null && containsNode(session.panel, node)) {
    return true;
  }
  return false;
};

export const createSessionRegistry = (options: SessionValidityOptions = {}): SessionRegistry => {
  const sessions = new Set<FormulaSession>();

  const byElement = (element: Element | null | undefined): FormulaSession | null => {
    if (element === null || element === undefined) {
      return null;
    }
    for (const session of sessions) {
      if (session.element === element) {
        return session;
      }
    }
    return null;
  };

  const byPanel = (node: unknown): FormulaSession | null => {
    if (node === null || node === undefined) {
      return null;
    }
    for (const session of sessions) {
      if (panelMatches(session, node)) {
        return session;
      }
    }
    return null;
  };

  const register = (input: RegisterSessionInput): FormulaSession => {
    const existing = byElement(input.element);
    if (existing !== null) {
      return existing;
    }
    const session: FormulaSession = {
      element: input.element,
      kind: input.kind,
      symbols: input.symbols,
      origin: input.origin,
      createdAt: input.createdAt ?? (options.now ?? defaultNow)(),
      panelInputSeen: false,
      panel: null,
      textarea: null,
      root: input.root ?? null,
      protyle: input.protyle ?? null,
    };
    sessions.add(session);
    return session;
  };

  const associatePanel = (
    session: FormulaSession,
    panel: Element | null,
    textarea: HTMLTextAreaElement | null,
  ): void => {
    session.panel = panel;
    session.textarea = textarea;
  };

  const markPanelInput = (node: unknown): FormulaSession | null => {
    const session = byPanel(node);
    if (session !== null) {
      session.panelInputSeen = true;
    }
    return session;
  };

  const isValid = (session: FormulaSession | null | undefined): boolean =>
    isFormulaSessionValid(session, options);

  const invalidate = (session: FormulaSession | null | undefined): boolean => {
    if (session === null || session === undefined) {
      return false;
    }
    return sessions.delete(session);
  };

  return {
    register,
    byElement,
    byPanel,
    associatePanel,
    markPanelInput,
    isValid,
    invalidate,
    consume: invalidate,
    all: () => [...sessions],
    size: () => sessions.size,
    clear: () => {
      sessions.clear();
    },
  };
};

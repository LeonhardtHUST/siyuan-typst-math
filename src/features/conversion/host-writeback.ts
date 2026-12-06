/**
 * 宿主适配器：把内核 API 包成 writeback.ts 需要的 `readSource` / `writeSource`。
 *
 * 只做两件事：读写块级公式的**内容**（`$$` 包裹之间的部分）。解析失败、API 报错、
 * 内容不是块级公式，一律抛出——适配层会把异常映射成显式失败，不会静默成功。
 *
 * 重要边界（不要误读）：这是**读—改—写**，不是 CAS。stock 宿主没有原子条件写，
 * 所以真正的并发保护只有两层：
 *   1. `writeConversion` 在写前立刻重读，源变了就 `stale`（缩小窗口，不等于消除）；
 *   2. 写完读回验证，不一致就 `verify-failed`（能发现被覆盖，但覆盖已经发生）。
 * 要消除窗口，必须用打过补丁宿主的 `convertMath` 同步事务（见 MATH_CONVERSION_CONTRACT.md）。
 */

/** 与 `fetch` 兼容的最小签名，便于注入测试替身。 */
export type KernelPost = (
  path: string,
  body: Record<string, unknown>,
) => Promise<{ code?: number; msg?: string; data?: unknown }>;

export class HostKernelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HostKernelError";
  }
}

const mathBlockPattern = /^\s*\$\$\r?\n([\s\S]*?)\r?\n\$\$\s*$/;

/** 从 `$$\n<content>\n$$` 里取出公式内容；不是块级公式就抛错。 */
export const extractMathBlockContent = (kramdown: unknown): string => {
  if (typeof kramdown !== "string") {
    throw new HostKernelError("kramdown is not a string");
  }
  const withoutAttributes = kramdown.replace(/\r?\n\{:[^}]*\}\s*$/, "");
  const matched = mathBlockPattern.exec(withoutAttributes);
  if (matched === null) {
    throw new HostKernelError(`block is not a block math node: ${JSON.stringify(kramdown.slice(0, 40))}`);
  }
  return matched[1];
};

/** 生成块级公式的 markdown；内容按原样放在两行 `$$` 之间。 */
export const buildMathBlockMarkdown = (content: string): string => {
  if (typeof content !== "string" || content.length === 0) {
    throw new HostKernelError("math content must be a non-empty string");
  }
  if (content.includes("$$")) {
    throw new HostKernelError("math content must not contain $$");
  }
  return `$$\n${content}\n$$`;
};

export type HostWritebackDeps = {
  readonly readSource: (id: string) => Promise<string | null>;
  readonly writeSource: (id: string, source: string) => Promise<void>;
};

/**
 * 用内核 API 构造适配器依赖。`post` 由调用方注入（插件里注入宿主 fetch，测试里注入替身）。
 * 块不存在时 `readSource` 返回 null；其它异常原样抛出。
 */
export const createHostWritebackDeps = (post: KernelPost): HostWritebackDeps => ({
  async readSource(id: string): Promise<string | null> {
    const response = await post("/api/block/getBlockKramdown", { id });
    if (response.code !== 0) {
      // 内核用非 0 code 表达"块不存在/已删除"，与网络失败区分开。
      const message = typeof response.msg === "string" ? response.msg : "";
      if (message.includes("not found") || message.includes("不存在")) return null;
      throw new HostKernelError(`getBlockKramdown failed (${response.code}): ${message}`);
    }
    const kramdown = (response.data as { kramdown?: unknown } | undefined)?.kramdown;
    return extractMathBlockContent(kramdown);
  },

  async writeSource(id: string, source: string): Promise<void> {
    const response = await post("/api/block/updateBlock", {
      id,
      dataType: "markdown",
      data: buildMathBlockMarkdown(source),
    });
    if (response.code !== 0) {
      const message = typeof response.msg === "string" ? response.msg : "";
      throw new HostKernelError(`updateBlock failed (${response.code}): ${message}`);
    }
  },
});

/**
 * 父块整段 markdown 的读写（行内公式写回用）。
 *
 * 与上面的 `createHostWritebackDeps` 的区别：那边只处理"块级公式独占一个块"的情形
 * （读时剥 `$$`、写时包 `$$`）；这里原样读、原样写，由调用方做精确片段替换。
 */
export type HostMarkdownDeps = {
  readonly readMarkdown: (blockId: string) => Promise<string>;
  readonly writeMarkdown: (blockId: string, markdown: string) => Promise<void>;
};

export const createHostMarkdownDeps = (post: KernelPost): HostMarkdownDeps => ({
  async readMarkdown(blockId: string): Promise<string> {
    const response = await post("/api/block/getBlockKramdown", { id: blockId });
    if (response.code !== 0) {
      throw new HostKernelError(`getBlockKramdown failed (${response.code}): ${typeof response.msg === "string" ? response.msg : ""}`);
    }
    const kramdown = (response.data as { kramdown?: unknown } | undefined)?.kramdown;
    if (typeof kramdown !== "string") {
      throw new HostKernelError("getBlockKramdown returned no kramdown");
    }
    return kramdown;
  },

  async writeMarkdown(blockId: string, markdown: string): Promise<void> {
    const response = await post("/api/block/updateBlock", { id: blockId, dataType: "markdown", data: markdown });
    if (response.code !== 0) {
      throw new HostKernelError(`updateBlock failed (${response.code}): ${typeof response.msg === "string" ? response.msg : ""}`);
    }
  },
});

/**
 * E2-02 行内公式的写回：**只替换目标那一条 `$…$`**，不整块重写段落。
 *
 * 为什么不能复用块级写回：块级公式独占一个块，整块写 `$$\n…\n$$` 没问题；
 * 行内公式嵌在正文里（例如 `前面文字 $\t{a+b}$ 后面文字`），整块替换会把正文冲掉。
 *
 * 保存时需匹配打开编辑器时的完整父块快照。同一段落可能有多个相同源码的公式，
 * 只比较第 N 条的文本不足以判定仍是同一个公式。写前读回仍不是原子 CAS。
 */

export type InlineMathSpan = {
  readonly from: number;
  readonly to: number;
  /** `$` 之间的内容（不含定界符）。 */
  readonly content: string;
};

/** 扫描 markdown 里的行内公式；`\$` 视为转义，代码围栏内的 `$` 不计。 */
export const findInlineMathSpans = (markdown: string): readonly InlineMathSpan[] => {
  const spans: InlineMathSpan[] = [];
  let index = 0;
  let inCodeFence = false;
  while (index < markdown.length) {
    // 代码围栏：``` 开头/结尾之间不解析行内公式
    if (markdown.startsWith("```", index)) {
      inCodeFence = !inCodeFence;
      index += 3;
      continue;
    }
    if (inCodeFence) {
      index += 1;
      continue;
    }
    if (markdown[index] === "\\" && ["\\", "$", "`"].includes(markdown[index + 1])) {
      index += 2;
      continue;
    }
    if (markdown[index] === "`") {
      let end = index + 1;
      while (markdown[end] === "`") end++;
      let cursor = end;
      while ((cursor = markdown.indexOf("`", cursor)) !== -1) {
        let close = cursor + 1;
        while (markdown[close] === "`") close++;
        if (close - cursor === end - index) { end = close; break; }
        cursor = close;
      }
      index = end;
      continue;
    }
    if (markdown[index] !== "$") {
      index += 1;
      continue;
    }
    // 块级公式 $$ 不属于行内
    if (markdown[index + 1] === "$") {
      index += 2;
      continue;
    }
    const end = findClosingDollar(markdown, index + 1);
    if (end === -1) {
      index += 1;
      continue;
    }
    spans.push({ from: index, to: end + 1, content: markdown.slice(index + 1, end) });
    index = end + 1;
  }
  return spans;
};

const findClosingDollar = (markdown: string, start: number): number => {
  let index = start;
  while (index < markdown.length) {
    if (markdown[index] === "\\" && ["\\", "$"].includes(markdown[index + 1])) {
      index += 2;
      continue;
    }
    if (markdown[index] === "$") {
      return index;
    }
    if (markdown[index] === "\n") {
      // 行内公式不跨行：遇到换行就当没闭合，避免吞掉后续正文
      return -1;
    }
    index += 1;
  }
  return -1;
};

/** 读第 index 条行内公式的内容；越界返回 null。 */
export const readInlineMathSpan = (markdown: string, index: number): string | null => {
  const spans = findInlineMathSpans(markdown);
  const span = spans[index];
  return span === undefined ? null : span.content;
};

/**
 * 把第 index 条行内公式替换成 nextContent。
 * 当前内容与 expectedContent 不一致（含越界）时返回 null——调用方据此走 stale，不覆盖。
 */
export const replaceInlineMathSpan = (
  markdown: string,
  index: number,
  expectedContent: string,
  nextContent: string,
): string | null => {
  const spans = findInlineMathSpans(markdown);
  const span = spans[index];
  if (span === undefined || span.content !== expectedContent || !nextContent.trim() || /[\r\n\x00]/.test(nextContent)) {
    return null;
  }
  const next = `${markdown.slice(0, span.from)}$${nextContent}$${markdown.slice(span.to)}`;
  const nextSpans = findInlineMathSpans(next);
  const modified = nextSpans[index];
  if (nextSpans.length !== spans.length || modified?.from !== span.from || modified.content !== nextContent ||
    modified.to !== span.from + nextContent.length + 2) return null;
  return next;
};

export const inlineMarkdownMatchesView = (markdown: string, sources: readonly string[]): boolean => {
  const spans = findInlineMathSpans(markdown);
  return spans.length === sources.length && spans.every((span,index)=>span.content === sources[index]);
};

export type InlineMarkdownDeps = {
  readonly readMarkdown: (blockId: string) => Promise<string>;
  readonly writeMarkdown: (blockId: string, markdown: string) => Promise<void>;
};

export type InlineSaveOutcome =
  | { readonly status: "written" }
  | { readonly status: "stale"; readonly actual: string }
  | { readonly status: "failed"; readonly message: string };

/** 行内公式写回：读 → 比对 → 只替换该段 → 写 → 读回校验。 */
export const writeInlineFormula = async (
  request: {
    readonly blockId: string;
    readonly index: number;
    readonly expectedContent: string;
    readonly expectedMarkdown: string;
    readonly nextContent: string;
    readonly isCurrent?: () => boolean;
  },
  deps: InlineMarkdownDeps,
): Promise<InlineSaveOutcome> => {
  let markdown: string;
  try {
    markdown = await deps.readMarkdown(request.blockId);
  } catch (error) {
    return { status: "failed", message: `读取父块失败：${error instanceof Error ? error.message : String(error)}` };
  }
  const current = readInlineMathSpan(markdown, request.index);
  if (markdown !== request.expectedMarkdown) return { status: "stale", actual: current ?? "" };
  if (request.isCurrent?.() === false) return { status: "failed", message: "原公式的视图已关闭或切换，请重新打开。" };
  if (current === null) {
    return { status: "failed", message: "父块里找不到这条行内公式" };
  }
  if (current !== request.expectedContent) {
    return { status: "stale", actual: current };
  }
  const next = replaceInlineMathSpan(markdown, request.index, request.expectedContent, request.nextContent);
  if (next === null) {
    return { status: "failed", message: "无法定位要替换的行内公式" };
  }
  try {
    await deps.writeMarkdown(request.blockId, next);
  } catch (error) {
    return { status: "failed", message: `写入失败：${error instanceof Error ? error.message : String(error)}` };
  }
  let after: string;
  try {
    after = await deps.readMarkdown(request.blockId);
  } catch (error) {
    return { status: "failed", message: `读回失败：${error instanceof Error ? error.message : String(error)}` };
  }
  if (after !== next) {
    return { status: "failed", message: "写入后校验不一致：父块内容或属性与预期不符。" };
  }
  return { status: "written" };
};

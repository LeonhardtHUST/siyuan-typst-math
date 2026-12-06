/**
 * E2-02 的语法层校验（**不是编译**）。
 *
 * 为什么只做括号/引号平衡：工程上有钉死不变量——`compile_service.compileSvg` 只允许
 * 块级与行内两条调用路径（都经调度器）。编辑器若直接调编译服务会绕开调度与背压，
 * 因此这里先给"明显写坏"的输入即时反馈；真正的编译预览需要把编辑器请求接入调度器后再做。
 */
import type { ValidationIssue } from "./editor.ts";

const pairs: Readonly<Record<string, string>> = {
  "(": ")",
  "[": "]",
  "{": "}",
};

/** 返回 error 级问题；空数组表示没发现结构性错误。 */
export const checkDelimiterBalance = (source: string): readonly ValidationIssue[] => {
  const stack: { readonly char: string; readonly index: number }[] = [];
  const issues: ValidationIssue[] = [];
  let inString = false;
  let inLineComment = false;
  let blockDepth = 0;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];

    if (inLineComment) {
      if (char === "\n") inLineComment = false;
      continue;
    }
    if (blockDepth > 0) {
      if (char === "/" && next === "*") {
        blockDepth += 1;
        index += 1;
      } else if (char === "*" && next === "/") {
        blockDepth -= 1;
        index += 1;
      }
      continue;
    }
    if (inString) {
      if (char === "\\") {
        index += 1;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "/" && next === "/") {
      inLineComment = true;
      index += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      blockDepth = 1;
      index += 1;
      continue;
    }
    if (pairs[char] !== undefined) {
      stack.push({ char, index });
      continue;
    }
    if (char === ")" || char === "]" || char === "}") {
      const top = stack.pop();
      if (top === undefined) {
        issues.push({ severity: "error", message: `第 ${index + 1} 个字符处多出 ${char}` });
        continue;
      }
      if (pairs[top.char] !== char) {
        issues.push({
          severity: "error",
          message: `第 ${index + 1} 个字符处的 ${char} 与第 ${top.index + 1} 个字符处的 ${top.char} 不匹配`,
        });
      }
    }
  }

  if (inString) {
    issues.push({ severity: "error", message: "字符串没有闭合" });
  }
  if (blockDepth > 0) {
    issues.push({ severity: "error", message: "块注释没有闭合" });
  }
  for (const open of stack) {
    issues.push({ severity: "error", message: `第 ${open.index + 1} 个字符处的 ${open.char} 没有闭合` });
  }
  return issues;
};

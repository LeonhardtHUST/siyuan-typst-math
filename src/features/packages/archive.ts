/**
 * E3-04 包归档**解包前**的安全校验：路径、扩展名、体积。
 *
 * 为什么单独一层：包来自网络，解包是最容易出事的地方——`../../etc/passwd`、
 * 绝对路径、符号链接、以及"小归档解出 10 GB"的解压炸弹都必须在这一步挡住。
 * 这里只做判定与路径规范化，不真正写盘。
 */

import {packageFileLimit} from "./limits.ts";

export type ArchiveEntry = {
  /** 归档里的原始路径（可能是 `pkg/src/lib.typ` 这类带目录的）。 */
  readonly path: string;
  /** 解压后字节数。 */
  readonly uncompressedBytes: number;
  /** 是否为符号链接/硬链接（拒绝）。 */
  readonly isSymlink?: boolean;
};

export type ExtractionPlan =
  | {
      readonly ok: true;
      /** 规范化后的相对路径（保证不含 `..`、不以 `/` 开头）。 */
      readonly files: readonly { readonly path: string; readonly bytes: number }[];
      readonly totalBytes: number;
    }
  | { readonly ok: false; readonly reason: ArchiveRejection; readonly detail: string };

export type ArchiveRejection =
  | "traversal"
  | "absolute-path"
  | "symlink"
  | "duplicate-path"
  | "extension"
  | "too-many-files"
  | "too-large-file"
  | "too-large-total"
  | "empty-path";

/** Typst Universe 包里允许出现的扩展名（其余一律拒绝，避免顺带塞可执行文件）。 */
export const allowedExtensions: readonly string[] = [
  ".typ", ".toml", ".txt", ".md", ".csv", ".json", ".yaml", ".yml",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg",
  ".ttf", ".otf", ".woff", ".woff2",
];

export type ExtractionLimits = {
  readonly maxFiles: number;
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
};

export const defaultExtractionLimits: ExtractionLimits = {
  maxFiles: packageFileLimit,
  maxFileBytes: 32 * 1024 * 1024,
  maxTotalBytes: 128 * 1024 * 1024,
};

const normalize = (path: string): string[] | null => {
  const parts = path.replace(/\\/g, "/").split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (stack.length === 0) return null;
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack;
};

// Preserve conventional root-level attribution documents used by Universe.
// General extensionless files, nested look-alikes and executables stay denied.
const attributionDocuments=new Set(["LICENSE","LICENCE","COPYING","NOTICE","UNLICENSE"]);

const extensionOf = (path: string): string => {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
};

/**
 * 规划解包：逐条校验并返回规范路径。
 * 任何一条不合格**整体拒绝**——不做"跳过坏项继续解"，否则用户会以为包是完整的。
 */
export const planExtraction = (
  entries: readonly ArchiveEntry[],
  limits: ExtractionLimits = defaultExtractionLimits,
): ExtractionPlan => {
  if (entries.length === 0) return { ok: false, reason: "empty-path", detail: "归档里没有任何文件" };
  if (entries.length > limits.maxFiles) {
    return { ok: false, reason: "too-many-files", detail: `归档里有 ${entries.length} 个文件，超过上限 ${limits.maxFiles}` };
  }
  const files: { path: string; bytes: number }[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    const raw = typeof entry.path === "string" ? entry.path.trim() : "";
    if (raw.length === 0) return { ok: false, reason: "empty-path", detail: "存在空路径条目" };
    if (/[\u0000-\u001f]/.test(raw)) return { ok: false, reason: "empty-path", detail: `路径含控制字符：${JSON.stringify(raw)}` };
    if (entry.isSymlink === true) return { ok: false, reason: "symlink", detail: `拒绝符号链接：${raw}` };
    if (raw.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(raw)) {
      return { ok: false, reason: "absolute-path", detail: `拒绝绝对路径：${raw}` };
    }
    const parts = normalize(raw);
    if (parts === null || parts.length === 0) {
      return { ok: false, reason: "traversal", detail: `路径逃出包根目录：${raw}` };
    }
    const normalized = parts.join("/");
    if (seen.has(normalized)) return { ok: false, reason: "duplicate-path", detail: `重复路径：${normalized}` };
    seen.add(normalized);
    const extension = extensionOf(normalized);
    if (!allowedExtensions.includes(extension) && !attributionDocuments.has(normalized)) {
      return { ok: false, reason: "extension", detail: `不允许的文件类型 ${extension || "(无扩展名)"}：${normalized}` };
    }
    const bytes = Number.isFinite(entry.uncompressedBytes) ? entry.uncompressedBytes : 0;
    if (bytes < 0) return { ok: false, reason: "too-large-file", detail: `文件大小非法：${normalized}` };
    if (bytes > limits.maxFileBytes) {
      return { ok: false, reason: "too-large-file", detail: `${normalized} 有 ${(bytes / 1048576).toFixed(1)} MiB，超过单文件上限` };
    }
    total += bytes;
    if (total > limits.maxTotalBytes) {
      return { ok: false, reason: "too-large-total", detail: `解压后总量 ${(total / 1048576).toFixed(1)} MiB 超过上限 ${(limits.maxTotalBytes / 1048576).toFixed(0)} MiB` };
    }
    files.push({ path: normalized, bytes });
  }
  return { ok: true, files, totalBytes: total };
};

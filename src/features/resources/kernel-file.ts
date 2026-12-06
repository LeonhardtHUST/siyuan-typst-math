/**
 * E3-03：把"内核文件 API 的返回"翻译成"有内容 / 不存在"。
 *
 * 为什么单独一层：内核的 `/api/file/getFile` 在**文件不存在时仍返回 HTTP 200**，
 * body 是一个 JSON 错误对象。第一版用"首字符是 `{` 就当缺失"的启发式，
 * 结果把合法的 JSON 资源（如 `#json("data.json")`）也当成不存在——独立复核发现。
 *
 * 正确判据：只有**响应体本身能解析成带数字 `code` 与字符串 `msg` 的对象**才算错误；
 * 其它任何内容（包括合法 JSON、以 `{` 开头的文本）都是文件内容。
 */

export type KernelFileRead =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly reason: "empty" | "kernel-error"; readonly detail: string };

/** 内核错误响应形状：`{ code: 404, msg: "..." }`。 */
export const looksLikeKernelError = (bytes: Uint8Array): { isError: boolean; detail: string } => {
  if (bytes.byteLength === 0 || bytes.byteLength > 64 * 1024) return { isError: false, detail: "" };
  // 先做最便宜的排除：不是以 `{` 开头就不可能（也避免对大文件做解码）
  const head = new TextDecoder().decode(bytes.subarray(0, 1));
  if (head !== "{") return { isError: false, detail: "" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { isError: false, detail: "" }; // 以 `{` 开头但不是 JSON：正常文件内容
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { isError: false, detail: "" };
  const record = parsed as Record<string, unknown>;
  const hasNumericCode = typeof record.code === "number";
  const hasMessage = typeof record.msg === "string" || typeof record.message === "string";
  if (!hasNumericCode || !hasMessage) return { isError: false, detail: "" };
  const message = typeof record.msg === "string" ? record.msg : String(record.message);
  return { isError: true, detail: `内核返回 code=${record.code}：${message}` };
};

/** 判定一次读取结果。 */
export const classifyKernelFile = (bytes: Uint8Array): KernelFileRead => {
  if (bytes.byteLength === 0) return { ok: false, reason: "empty", detail: "文件内容为空" };
  const verdict = looksLikeKernelError(bytes);
  if (verdict.isError) return { ok: false, reason: "kernel-error", detail: verdict.detail };
  return { ok: true, bytes };
};

/**
 * 把公式里的引用映射成内核工作区路径。
 *
 * 语义（与 `resolveResourcePath` 的测试一致）：引用**相对于工作区根 `data/`**。
 *   - `assets/x.png`      → `data/assets/x.png`
 *   - `data/t.csv`        → `data/t.csv`（已带前缀，不重复拼）
 *   - `../x` / `/abs` / 远程 → 由 `resolveResourcePath` 先行拒绝，不会到这里
 */
export const toWorkspacePath = (relativePath: string): string | null => {
  if (typeof relativePath !== "string" || relativePath.length === 0) return null;
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) return null;
  if (normalized.split("/").some((part) => part === "..")) return null;
  return normalized.startsWith("data/") ? normalized : `data/${normalized}`;
};

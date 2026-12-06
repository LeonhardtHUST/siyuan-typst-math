/**
 * E3-03 的**文档相对解析**：引用先按"文档所在目录"解析，再退回工作区根。
 *
 * 背景（复核中危）：此前 baseDir 恒为空，语义固定为"相对 `data/`"，
 * 于是子目录里的文档引用同级文件（`./data.csv`）永远解析不到。
 *
 * SiYuan 的存储形态：`data/<笔记本id>/<子路径>/<文档id>.sy`（根文档为 `data/<笔记本id>/<文档id>.sy`）。
 * 因此"文档目录"= 该 `.sy` 文件在**工作区内**的相对目录，例如 `20240101-abcdefg/probe`。
 */

/**
 * 从内核 SQL 的 `path` + `box` 推出文档目录（**工作区相对**，如 `20240101-abcdefg/probe`）。
 *
 * 真机实测（重要）：SQL 返回的 `path` **不含笔记本 id**——
 *   - 根文档：`/20240101-no11w10.sy`
 *   - 子目录文档：`/probe/sub-doc.sy`
 * 笔记本 id 在 `box` 列。所以目录 = `box` + path 的目录部分。
 * 第一版误以为 path 自带笔记本段，导致根文档永远被判为"无法识别"。
 */
export const storageDirOf = (sqlPath: string | null | undefined, box: string | null | undefined): string | null => {
  if (typeof box !== "string" || box.trim().length === 0) return null;
  if (typeof sqlPath !== "string") return null;
  const normalized = sqlPath.replace(/\\/g, "/").trim();
  if (normalized.length === 0) return null;
  const withoutLeading = normalized.replace(/^\/+/, "");
  if (!withoutLeading.endsWith(".sy")) return null;
  const segments = withoutLeading.split("/").filter((part) => part.length > 0);
  if (segments.length === 0) return null;
  segments.pop(); // 去掉文档文件名
  if (segments.some((part) => part === ".." || part === ".")) return null;
  return [box.trim(), ...segments].join("/");
};

/**
 * 生成"按优先级尝试"的资源路径候选（都是**工作区相对**路径，不含 `data/` 前缀）。
 *
 * 顺序：文档目录优先（用户直觉：同级文件），其次工作区根（既有用法不破坏）。
 * 文档目录未知时只给根路径 —— 不会凭空造出错误候选。
 */
export const resourceCandidates = (reference: string, baseDir: string | null): readonly string[] => {
  if (typeof reference !== "string" || reference.length === 0) return [];
  const normalized = reference.replace(/\\/g, "/").replace(/^\.\//, "");
  // 已经是 `data/` 前缀或绝对路径：不加候选，交给后续层判定
  if (normalized.startsWith("data/") || normalized.startsWith("/")) return [normalized];
  const candidates: string[] = [];
  if (baseDir !== null && baseDir.length > 0) candidates.push(`${baseDir}/${normalized}`);
  if (!candidates.includes(normalized)) candidates.push(normalized);
  return candidates;
};

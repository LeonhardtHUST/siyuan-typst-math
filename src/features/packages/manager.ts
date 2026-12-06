/**
 * E3-04 Universe 包管理的判定层（纯逻辑）。
 *
 * 验收要求对应：
 *   - 「锁定版本和摘要」→ `verifyLockedPackages`：清单里的包必须**精确版本 + 摘要**，不接受版本范围；
 *   - 「首次下载明确提示，离线缺包可操作报错」→ `describeFetchPlan`：区分"已有缓存/需下载/离线且缺失"，
 *     后者给出**可操作**的提示（含包名与放置路径），而不是一句"失败了"；
 *   - 「损坏包、依赖循环/过深、超大输入受限」→ `detectDependencyCycle` / `exceedsDepth` / `validateArchive`；
 *   - 「不同文档版本互不污染」→ `packageScope`：缓存作用域含文档 id 与摘要，文档 A 的包不会命中文档 B。
 *
 * 本层不发起网络、不读磁盘：只做判定，便于单测覆盖全部拒绝路径。
 */

export type PackageSpec = {
  readonly namespace: string;
  readonly name: string;
  readonly version: string;
};

export type PackageLockEntry = {
  readonly spec: PackageSpec;
  /** 归档摘要（十六进制 SHA-256）。 */
  readonly sha256: string;
  readonly sizeBytes: number;
  /** 该包声明的依赖（同样需要在锁里）。 */
  readonly dependencies?: readonly PackageSpec[];
};

export type PackageLock = {
  readonly version: 1;
  readonly packages: readonly PackageLockEntry[];
};

export type LockVerification =
  | { readonly ok: true; readonly entries: readonly PackageLockEntry[] }
  | { readonly ok: false; readonly reason: "unpinned-version" | "missing-digest" | "missing-dependency"; readonly detail: string };

const versionRangePattern = /[\^~*]|\s|>=|<=|>|</;

export const packageId = (spec: PackageSpec): string => `${spec.namespace}/${spec.name}`;

export const packageKey = (spec: PackageSpec): string => `${spec.namespace}/${spec.name}@${spec.version}`;

/**
 * 校验锁文件：版本必须精确（不接受 `^1.2`、`>=1` 这类范围），必须有 64 位十六进制摘要，
 * 且每个依赖都要在锁里出现（否则等于把结果交给网络）。
 */
export const verifyLockedPackages = (
  required: readonly PackageSpec[],
  lock: PackageLock,
): LockVerification => {
  const byKey = new Map(lock.packages.map((entry) => [packageKey(entry.spec), entry]));
  const entries: PackageLockEntry[] = [];
  for (const spec of required) {
    if (typeof spec.version !== "string" || spec.version.trim().length === 0 || versionRangePattern.test(spec.version)) {
      return { ok: false, reason: "unpinned-version", detail: `${packageId(spec)} 的版本必须是精确版本，当前为 ${JSON.stringify(spec.version)}` };
    }
    const entry = byKey.get(packageKey(spec));
    if (entry === undefined) {
      return { ok: false, reason: "missing-dependency", detail: `${packageKey(spec)} 不在锁文件里` };
    }
    if (!/^[0-9a-f]{64}$/i.test(entry.sha256)) {
      return { ok: false, reason: "missing-digest", detail: `${packageKey(spec)} 缺少合法的 SHA-256 摘要` };
    }
    entries.push(entry);
    for (const dependency of entry.dependencies ?? []) {
      if (!byKey.has(packageKey(dependency))) {
        return { ok: false, reason: "missing-dependency", detail: `${packageKey(spec)} 依赖 ${packageKey(dependency)} 但锁里没有` };
      }
    }
  }
  return { ok: true, entries };
};

export type FetchPlanItem = {
  readonly key: string;
  readonly action: "cached" | "download" | "offline-missing";
  /** 离线且缺失时给用户的可操作提示。 */
  readonly hint?: string;
};

/**
 * 生成取包计划。`available` 是本地缓存里已有摘要的键集合；`online` 为 false 时缺失项一律
 * 变成 `offline-missing` 并带上"把包放到哪里"的可操作提示。
 */
export const describeFetchPlan = (
  entries: readonly PackageLockEntry[],
  options: { readonly available: ReadonlySet<string>; readonly online: boolean; readonly cacheDir: string },
): readonly FetchPlanItem[] =>
  entries.map((entry) => {
    const key = packageKey(entry.spec);
    if (options.available.has(key)) return { key, action: "cached" };
    if (options.online) return { key, action: "download" };
    return {
      key,
      action: "offline-missing",
      hint: `离线且本地没有 ${key}：请把该包的归档放到 ${options.cacheDir}/${packageId(entry.spec)}/${entry.spec.version}/，文件名保持 <sha256>.tar.gz`,
    };
  });

/** 依赖图循环检测：返回首个环的键序列；无环返回 null。 */
export const detectDependencyCycle = (lock: PackageLock): readonly string[] | null => {
  const graph = new Map<string, string[]>();
  for (const entry of lock.packages) {
    graph.set(packageKey(entry.spec), (entry.dependencies ?? []).map(packageKey));
  }
  const visiting = new Set<string>();
  const done = new Set<string>();
  const stack: string[] = [];

  const visit = (node: string): readonly string[] | null => {
    if (done.has(node)) return null;
    if (visiting.has(node)) {
      const start = stack.indexOf(node);
      return [...stack.slice(start === -1 ? 0 : start), node];
    }
    visiting.add(node);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const found = visit(next);
      if (found !== null) return found;
    }
    stack.pop();
    visiting.delete(node);
    done.add(node);
    return null;
  };

  for (const node of graph.keys()) {
    const found = visit(node);
    if (found !== null) return found;
  }
  return null;
};

/** 依赖深度：从根出发的最长链；超过上限返回该链（用于"过深"限制）。 */
export const exceedsDepth = (lock: PackageLock, root: PackageSpec, maxDepth: number): readonly string[] | null => {
  const byKey = new Map(lock.packages.map((entry) => [packageKey(entry.spec), entry]));
  const walk = (key: string, depth: number, path: string[]): string[] | null => {
    const nextPath = [...path, key];
    if (depth > maxDepth) return nextPath;
    const entry = byKey.get(key);
    if (entry === undefined) return null;
    for (const dependency of entry.dependencies ?? []) {
      const found = walk(packageKey(dependency), depth + 1, nextPath);
      if (found !== null) return found;
    }
    return null;
  };
  return walk(packageKey(root), 1, []);
};

export type ArchiveValidation =
  | { readonly ok: true; readonly bytes: number }
  | { readonly ok: false; readonly reason: "empty" | "too-large" | "too-many-files" | "digest-mismatch"; readonly detail: string };

/** 归档校验：空、超限、文件数超限、摘要不符都拒绝（"损坏包受限"）。 */
export const validateArchive = (input: {
  readonly bytes: number;
  readonly fileCount: number;
  readonly sha256: string;
  readonly expectedSha256: string;
  readonly maxBytes: number;
  readonly maxFiles: number;
}): ArchiveValidation => {
  if (input.bytes <= 0) return { ok: false, reason: "empty", detail: "包归档为空" };
  if (input.bytes > input.maxBytes) {
    return { ok: false, reason: "too-large", detail: `包归档 ${(input.bytes / 1048576).toFixed(1)} MiB 超过上限 ${(input.maxBytes / 1048576).toFixed(0)} MiB` };
  }
  if (input.fileCount > input.maxFiles) {
    return { ok: false, reason: "too-many-files", detail: `包内文件数 ${input.fileCount} 超过上限 ${input.maxFiles}` };
  }
  if (input.sha256.toLowerCase() !== input.expectedSha256.toLowerCase()) {
    return { ok: false, reason: "digest-mismatch", detail: "包归档摘要与锁文件不一致（可能已损坏或被替换）" };
  }
  return { ok: true, bytes: input.bytes };
};

/**
 * 缓存作用域：文档 + 包 + 摘要三者共同决定。**不同文档互不污染**——
 * 文档 A 命中不了文档 B 的缓存，即使包名相同。
 */
export const packageScope = (docId: string, spec: PackageSpec, sha256: string): string =>
  `docs/${docId}/packages/${packageId(spec)}/${spec.version}/${sha256.slice(0, 16)}`;

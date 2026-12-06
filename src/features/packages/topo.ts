/**
 * E3-04 的依赖拓扑：把"要装的根包"展开成**安装顺序**（依赖先装）。
 *
 * 三条约束来自验收：
 *   - 依赖必须在锁里（否则等于把结果交给网络）；
 *   - 不允许循环（`detectDependencyCycle` 同口径）；
 *   - 不允许过深（默认 32 层，防止恶意/畸形锁把内存撑爆）。
 *
 * 顺序稳定性：同层按锁文件出现顺序输出，保证同样的锁每次得到同样的安装顺序（可复现）。
 */

import { detectDependencyCycle, exceedsDepth, packageKey, type PackageLock, type PackageLockEntry, type PackageSpec } from "./manager.ts";

export type InstallOrderResult =
  | { readonly ok: true; readonly order: readonly PackageLockEntry[] }
  | {
      readonly ok: false;
      readonly reason: "missing-dependency" | "cycle" | "too-deep" | "no-roots";
      readonly detail: string;
    };

export const resolveInstallOrder = (
  lock: PackageLock,
  roots: readonly PackageSpec[],
  maxDepth = 32,
): InstallOrderResult => {
  if (roots.length === 0) return { ok: false, reason: "no-roots", detail: "没有指定要安装的包" };
  const byKey = new Map(lock.packages.map((entry) => [packageKey(entry.spec), entry]));
  for (const root of roots) {
    if (!byKey.has(packageKey(root))) {
      return { ok: false, reason: "missing-dependency", detail: `${packageKey(root)} 不在锁文件里` };
    }
  }
  // 先查循环再查深度：循环图会让深度遍历一直递归到上限，从而误报成 too-deep（踩过）。
  const cycle = detectDependencyCycle(lock);
  if (cycle !== null) {
    return { ok: false, reason: "cycle", detail: `依赖循环：${cycle.join(" → ")}` };
  }
  for (const root of roots) {
    const deep = exceedsDepth(lock, root, maxDepth);
    if (deep !== null) {
      return { ok: false, reason: "too-deep", detail: `依赖链超过 ${maxDepth} 层：${deep.join(" → ")}` };
    }
  }

  const order: PackageLockEntry[] = [];
  const done = new Set<string>();
  const visit = (spec: PackageSpec): void => {
    const key = packageKey(spec);
    if (done.has(key)) return;
    const entry = byKey.get(key);
    if (entry === undefined) return; // 已在上面的循环里检查过，这里只是防御
    for (const dependency of entry.dependencies ?? []) visit(dependency);
    if (!done.has(key)) {
      done.add(key);
      order.push(entry);
    }
  };
  for (const root of roots) visit(root);
  return { ok: true, order };
};

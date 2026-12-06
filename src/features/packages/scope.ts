/**
 * E3-04『不同文档版本互不污染』的**判定层**。
 *
 * 现状（必须说清）：worker 的包是**初始化时**一次性注入的（`InitializeMessage.extraPackages`），
 * 协议没有"按编译请求携带包"的字段。因此**同一时刻**的编译只能看到同一套包。
 *
 * 这一层因此做两件能立刻兑现的事：
 *   1. 给"某个文档应该看到哪些包"一个确定答案（全局包 + 该文档的包，同名由文档级覆盖）；
 *   2. 发现同名不同版本的冲突并报告（这本来就是"互不污染"要防的事故）。
 *
 * 真正的"编译期按文档隔离"需要协议加"每次编译的包集合"，属于 ADR 级改动，见 evidence。
 */

export type ScopedPackageRecord = {
  readonly name: string;
  readonly version: string;
  /** 缺省 = 全局可见（所有文档）；给了 docId 就只对那个文档可见。 */
  readonly documentId?: string;
};

export type PackageSelection =
  | { readonly ok: true; readonly visible: readonly ScopedPackageRecord[]; readonly shadowed: readonly ScopedPackageRecord[] }
  | { readonly ok: false; readonly reason: "conflict"; readonly detail: string; readonly conflicting: readonly string[] };

/**
 * 选出某文档可见的包：全局包在前，该文档的包在后；同名时**文档级覆盖全局**。
 * `shadowed` 是被覆盖掉的记录（用于提示"这个文档用的是哪个版本"）。
 */
export const selectPackagesForDocument = (
  records: readonly ScopedPackageRecord[],
  documentId: string | null,
): PackageSelection => {
  const byName = new Map<string, { chosen: ScopedPackageRecord; shadowed: ScopedPackageRecord[] }>();
  for (const record of records) {
    const scopedToThisDoc = record.documentId === undefined || (documentId !== null && record.documentId === documentId);
    if (!scopedToThisDoc) continue;
    const existing = byName.get(record.name);
    if (existing === undefined) {
      byName.set(record.name, { chosen: record, shadowed: [] });
      continue;
    }
    // 文档级优先于全局；同级出现两个不同版本视为冲突（不能猜）
    const existingIsGlobal = existing.chosen.documentId === undefined;
    const nextIsGlobal = record.documentId === undefined;
    if (existingIsGlobal && !nextIsGlobal) {
      byName.set(record.name, { chosen: record, shadowed: [...existing.shadowed, existing.chosen] });
      continue;
    }
    if (!existingIsGlobal && nextIsGlobal) {
      existing.shadowed.push(record);
      continue;
    }
    if (existing.chosen.version === record.version && existing.chosen.documentId === record.documentId) {
      existing.shadowed.push(record); // 完全重复：后写并入 shadowed，不算冲突
      continue;
    }
    const conflicting = [`${record.name}@${existing.chosen.version}`, `${record.name}@${record.version}`];
    return {
      ok: false,
      reason: "conflict",
      detail: `${record.name} 在${documentId === null ? "全局" : `文档 ${documentId}`}作用域里出现两个版本：${existing.chosen.version} 与 ${record.version}`,
      conflicting,
    };
  }
  const visible: ScopedPackageRecord[] = [];
  const shadowed: ScopedPackageRecord[] = [];
  for (const { chosen, shadowed: hidden } of byName.values()) {
    visible.push(chosen);
    shadowed.push(...hidden);
  }
  const byNameOrder = [...visible].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  return { ok: true, visible: byNameOrder, shadowed };
};

/** 给用户看的一句话：某文档实际会用哪些包的哪些版本。 */
export const describeVisiblePackages = (selection: PackageSelection, documentId: string | null): string => {
  if (selection.ok !== true) return `包配置有冲突：${selection.detail}`;
  if (selection.visible.length === 0) return `${documentId === null ? "全局" : "该文档"}没有可见的包`;
  const list = selection.visible.map((record) => `${record.name}@${record.version}`).join("、");
  const shadowed = selection.shadowed.length === 0
    ? ""
    : `（被覆盖：${selection.shadowed.map((record) => `${record.name}@${record.version}`).join("、")}）`;
  return `可见包：${list}${shadowed}`;
};

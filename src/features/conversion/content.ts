/**
 * **仅用于比较**的窄化函数：判定"源是否变化"与"写入是否生效"时，忽略宿主可能加上的外层引号。
 *
 * ⚠️ 不要用它改写用户内容。`"abc"` 是合法的 Typst 字符串公式，若拿本函数的结果去写回，
 * 就会把引号删掉、静默写坏用户数据（复核发现的 N1）。转换入口取源一律用原始 `data-content`。
 *
 * 从宿主读到的公式内容做**窄化规范化**。
 *
 * 背景（真机实测，2026-11-26）：某些宿主写入路径会把块级公式的 `data-content` 渲染成
 * **带一对双引号**的形式（`"\frac{1}{2}"`），而同一块的 `getBlockKramdown` 返回无引号形式。
 * 干净序列下未能稳定复现（见 evidence/E2-07/host-rerun-current-artifact.json 的 hostQuirkFound），
 * 因此这里只做最保守的处理：**成对的外层双引号才剥离**，其余原样返回。
 *
 * 为什么必须极其保守：公式内容可以合法地以引号开头（Typst 字符串 `"abc"`），
 * 粗暴 strip('"') 会把合法内容改坏。
 */
export const normalizeMathContent = (raw: string | null | undefined): string => {
  if (typeof raw !== "string" || raw.length < 2) return raw ?? "";
  const trimmed = raw.trimEnd();
  if (!(trimmed.startsWith('"') && trimmed.endsWith('"'))) return raw;
  const inner = trimmed.slice(1, -1);
  // 只有内层不含未转义的双引号时才认为是"被整体加引号"，否则是用户真的写了字符串。
  // 内层为空（`""`）时视为用户真的写了空字符串，不动。
  if (inner.trim().length === 0) return raw;
  if (inner.includes('"') || inner.includes('\\"')) return raw;
  return inner;
};

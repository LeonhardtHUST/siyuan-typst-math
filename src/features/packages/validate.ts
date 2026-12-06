/**
 * E3-04：安装记录的**落盘前**校验。
 *
 * 为什么必须有：协议侧对包名与版本是硬拒绝（`name` 需匹配 `^[a-zA-Z0-9][a-zA-Z0-9._-]*$`、
 * 版本需 semver），而 `packages.json` 会被每次初始化读取。一旦把非法值写进去，
 * 之后**每一次** worker 初始化都会失败——全插件所有公式一起报错，用户只能手改文件。
 * 独立复核把这个列为高危，因此校验必须在持久化之前、且在用户输入侧。
 */

import {packageFileLimit,packageNameLimit,packageVersionLimit} from "./limits.ts";

export type PackageSpecLikeInput = {
  readonly namespace?: string;
  readonly name: string;
  readonly version: string;
};

export type PackageFileLike = { readonly path: string; readonly base64: string };

const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const semverPattern = /^[0-9]+\.[0-9]+\.[0-9]+$/;

/** 返回 null 表示通过；否则返回人类可读的原因。 */
export const validatePackageSpec = (spec: PackageSpecLikeInput): string | null => {
  const namespace = spec.namespace ?? "preview";
  if (namespace !== "preview") return `包命名空间只支持 preview，当前是 ${JSON.stringify(namespace)}`;
  if (spec.name.length>packageNameLimit || !namePattern.test(spec.name)) {
    return `包名不合法：${JSON.stringify(spec.name)}（只能包含字母数字与 . _ -，且不能以符号开头）`;
  }
  if (spec.version.length>packageVersionLimit || !semverPattern.test(spec.version)) {
    return `版本必须是 x.y.z 形式：${JSON.stringify(spec.version)}`;
  }
  return null;
};

export const validate_installed_package = (spec:PackageSpecLikeInput,files:readonly PackageFileLike[]):string|null => {
  const problem=validatePackageSpec(spec);
  if(problem!==null)return problem;
  if (files.length === 0) return "包里没有任何文件";
  if (files.length > packageFileLimit) return `包内文件数超过 ${packageFileLimit}`;
  const seen = new Set<string>();
  for (const file of files) {
    const path = file.path;
    if (path.length === 0) return "存在空路径文件";
    if (path.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(path)) return `包内路径必须是相对路径：${path}`;
    // 包内路径出现 `..` 一律拒绝：规范化成 `out.typ` 会让"越界"看起来像"合法"（踩过）。
    const segments = path.replace(/\\/g, "/").split("/");
    if (segments.some((part) => part === "..")) return `包内路径不能包含 ..：${path}`;
    const parts: string[] = [];
    for (const part of segments) {
      if (part === "" || part === ".") continue;
      parts.push(part);
    }
    const normalized = parts.join("/");
    if (normalized.length === 0) return `包内路径非法：${path}`;
    if (seen.has(normalized)) return `包内路径重复：${normalized}`;
    seen.add(normalized);
    if (typeof file.base64 !== "string" || file.base64.length === 0) return `文件内容为空：${normalized}`;
  }
  return null;
};

/** 与 host 侧解析（base64 → 字节 → 下发）使用同一口径的"能否安全下发"判定。 */
export const isPersistablePackage = (spec: PackageSpecLikeInput, files: readonly PackageFileLike[]): boolean =>
  validate_installed_package(spec, files) === null;

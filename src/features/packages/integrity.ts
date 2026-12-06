/**
 * E3-04『锁定版本和摘要』的落地点：包的摘要要**持久化**，并在**加载时复核**。
 *
 * 此前只有"下载那一刻"校验过一次摘要，安装记录里既不存、加载时也不比——
 * 也就是说手改 `packages.json` 或磁盘损坏都不会被发现（复核把它列为未达成项）。
 *
 * 这里的摘要覆盖"包名 + 版本 + 按路径排序的每个文件的路径与内容"，因此：
 *   - 换内容、加/删文件、改版本都会改变摘要；
 *   - 装错包（同名不同内容）能被发现。
 */

export type PackageFileLike = { readonly path: string; readonly base64: string };

const hex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer)).map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** 计算包摘要（十六进制 SHA-256）；`digest` 由调用方提供（浏览器 SubtleCrypto / Node crypto）。 */
export const computePackageDigest = async (
  spec: { readonly name: string; readonly version: string },
  files: readonly PackageFileLike[],
  digest: (bytes: Uint8Array) => Promise<string>,
): Promise<string> => {
  const canonical = [...files]
    .map((file) => ({ path: file.path.replace(/\\/g, "/"), base64: file.base64 }))
    .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  const parts: string[] = [`name:${spec.name}`, `version:${spec.version}`];
  for (const file of canonical) parts.push(`file:${file.path}:${file.base64}`);
  const bytes = new TextEncoder().encode(parts.join("\n"));
  return digest(bytes);
};

export type PackageIntegrityResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "missing-digest" | "digest-mismatch"; readonly detail: string };

/**
 * 复核一条安装记录是否与它自己声明的摘要一致。
 * 没有摘要的旧记录判为 `missing-digest`（调用方决定补写还是丢弃，不静默放行）。
 */
export const verifyPackageIntegrity = async (
  record: {
    readonly name: string;
    readonly version: string;
    readonly files: readonly PackageFileLike[];
    readonly sha256?: string;
  },
  digest: (bytes: Uint8Array) => Promise<string>,
): Promise<PackageIntegrityResult> => {
  if (typeof record.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(record.sha256)) {
    return { ok: false, reason: "missing-digest", detail: `${record.name}@${record.version} 没有合法摘要` };
  }
  const actual = await computePackageDigest({ name: record.name, version: record.version }, record.files, digest);
  if (actual.toLowerCase() !== record.sha256.toLowerCase()) {
    return {
      ok: false,
      reason: "digest-mismatch",
      detail: `${record.name}@${record.version} 内容与记录的摘要不一致（可能被修改或损坏）`,
    };
  }
  return { ok: true };
};

export type PackageOwnerBinding=Readonly<{
  namespace:string;name:string;version:string;archiveSha256:string;documentId?:string;
}>;

const digestPattern=/^[0-9a-f]{64}$/i;
export const isPackageDocumentId=(value:unknown):value is string=>
  typeof value==="string" && /^[0-9]{14}-[a-z0-9]{7}$/.test(value);

/** Integrity, not authentication: the selected archive pin still has to come from a trusted source. */
export function computeBoundPackageDigest(spec:PackageOwnerBinding,files:readonly PackageFileLike[],
  digest:(bytes:Uint8Array)=>Promise<string>):Promise<string> {
  const canonical=files.map(({path,base64})=>[path.replace(/\\/g,"/"),base64] as const)
    .sort(([a],[b])=>a<b?-1:a>b?1:0);
  const scope=spec.documentId===undefined?["global"]:["document",spec.documentId];
  const frame=JSON.stringify(["typst-package-registry/v2",spec.namespace,spec.name,spec.version,spec.archiveSha256.toLowerCase(),scope,canonical]);
  return digest(new TextEncoder().encode(frame));
}

export type StoredPackageIntegrityResult = PackageIntegrityResult |
  {readonly ok:false;readonly reason:"invalid-binding"|"unbound-lock";readonly detail:string};

/** Old global records predate both the archive hash and document scope. Never infer ownership for an unbound lock. */
export async function verifyStoredPackageIntegrity(record:Readonly<{name:string;version:string;files:readonly PackageFileLike[];
  sha256?:unknown;namespace?:unknown;archiveSha256?:unknown;documentId?:unknown;digestVersion?:unknown}>,
  digest:(bytes:Uint8Array)=>Promise<string>):Promise<StoredPackageIntegrityResult> {
  const own=(key:string)=>Object.prototype.hasOwnProperty.call(record,key);
  if(!own("digestVersion")){
    if(own("documentId")||own("archiveSha256"))return {ok:false,reason:"unbound-lock",detail:"旧归档锁未绑定所有权，保留但不载入 · Unbound archive lock; preserved but not loaded"};
    return verifyPackageIntegrity({name:record.name,version:record.version,files:record.files,
      ...(typeof record.sha256==="string"?{sha256:record.sha256}:{})},digest);
  }
  if(record.digestVersion!==2||record.namespace!=="preview"||typeof record.archiveSha256!=="string"||
    !digestPattern.test(record.archiveSha256)||typeof record.sha256!=="string"||!digestPattern.test(record.sha256)||
    (own("documentId")&&!isPackageDocumentId(record.documentId))) {
    return {ok:false,reason:"invalid-binding",detail:"归档锁格式或所有权无效 · Invalid package lock binding"};
  }
  const candidate:PackageOwnerBinding={namespace:record.namespace,name:record.name,version:record.version,
    archiveSha256:record.archiveSha256,...(isPackageDocumentId(record.documentId)?{documentId:record.documentId}:{})};
  const actual=await computeBoundPackageDigest(candidate,record.files,digest);
  return actual.toLowerCase()===record.sha256.toLowerCase()?{ok:true}:
    {ok:false,reason:"digest-mismatch",detail:"归档锁、所有权或内容摘要不一致 · Package binding or content digest mismatch"};
}

/** 供调用方复用的 hex 编码（Node 与浏览器都能用）。 */
export const toHex = hex;

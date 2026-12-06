/**
 * E3-04 的安装管线：下载 → 解包 → entrypoint 校验 → 产出可持久化的包记录。
 *
 * 设计要点：
 *   - **任一步失败整体失败**，不产生"半个包"（避免 packages.json 里出现装不全的条目）；
 *   - 摘要校验发生在解包**之前**（下载层做），entrypoint 校验发生在**持久化之前**；
 *   - 产出的 `InstalledPackage` 就是宿主写 `packages.json` 的形状（fileName/base64），
 *     这样"安装"与"宿主下发"用的是同一份数据，不会出现两套表示。
 */

import {PackageByteLimit,readPackageStream} from "./bounded-stream.ts";
import {validatePackageSpec} from "./validate.ts";
import {findPackageDependencies} from "./dependencies.ts";
import type {PackageSpec} from "./manager.ts";
import { checkEntrypoint } from "./manifest.ts";
import { downloadPackage, type DownloadDeps } from "./download.ts";
import { extractPackageWithContents } from "./extract.ts";
import type { ExtractionLimits } from "./archive.ts";

export type PackageArchiveIdentity = {
  readonly namespace: string;
  readonly name: string;
  readonly version: string;
  readonly expectedSha256: string;
  readonly maxBytes: number;
};

export type InstallRequest = PackageArchiveIdentity & {
  readonly url:string;
  readonly timeoutMs?: number;
  /** 仅测试夹具：允许 http。 */
  readonly allowInsecure?: boolean;
};

export type InstalledPackage = {
  readonly spec: { readonly namespace: string; readonly name: string; readonly version: string };
  readonly entrypoint: string;
  readonly files: readonly { readonly path: string; readonly base64: string }[];
  readonly bytes: number;
  readonly dependencies: readonly PackageSpec[];
};

export type InstallResult =
  | { readonly ok: true; readonly package: InstalledPackage }
  | {
      readonly ok: false;
      readonly stage: "download" | "extract" | "entrypoint";
      readonly reason: string;
      readonly detail: string;
    };

const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let index = 0; index < bytes.byteLength; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
};

export const installPackage = async (
  request: InstallRequest,
  deps: DownloadDeps,
  limits?: ExtractionLimits,
): Promise<InstallResult> => {
  const invalid=validatePackageSpec(request);
  if(invalid!==null)return {ok:false,stage:"entrypoint",reason:"invalid-package",detail:invalid};
  const downloaded = await downloadPackage(
    {
      url: request.url,
      expectedSha256: request.expectedSha256,
      maxBytes: request.maxBytes,
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
      ...(request.allowInsecure === true ? { allowInsecure: true } : {}),
    },
    deps,
  );
  if (downloaded.ok !== true) {
    return { ok: false, stage: "download", reason: downloaded.reason, detail: downloaded.detail };
  }

  return inspectLockedArchive(request,downloaded.bytes,limits);
};

/** Explicit no-network path: only the caller's selected File stream. */
export async function installLocalPackage(request:PackageArchiveIdentity,
  file:Readonly<{size:number;stream:()=>ReadableStream<Uint8Array>}>,sha256:DownloadDeps["sha256"],limits?:ExtractionLimits):Promise<InstallResult> {
  const invalid=validatePackageSpec(request);
  if(invalid!==null)return {ok:false,stage:"entrypoint",reason:"invalid-package",detail:invalid};
  if(!/^[a-f0-9]{64}$/i.test(request.expectedSha256))return {ok:false,stage:"download",reason:"invalid-digest",detail:"请输入锁定的 64 位 SHA-256"};
  if(!Number.isSafeInteger(request.maxBytes)||request.maxBytes<1||request.maxBytes>32*1024*1024||
     !Number.isSafeInteger(file.size)||file.size<1||file.size>request.maxBytes){
    return {ok:false,stage:"download",reason:"too-large",detail:"本地归档为空或超过压缩预算"};
  }
  let bytes:Uint8Array;
  try {
    bytes=await readPackageStream(file.stream(),request.maxBytes);
    if(bytes.byteLength!==file.size)return {ok:false,stage:"download",reason:"file-changed",detail:"文件长度与选择时不符"};
    if((await sha256(bytes)).toLowerCase()!==request.expectedSha256.toLowerCase())return {ok:false,stage:"download",reason:"digest-mismatch",detail:"本地归档摘要不符"};
  }catch(error){return {ok:false,stage:"download",reason:error instanceof PackageByteLimit?"too-large":"local-read",detail:"无法读取所选归档"};}
  return inspectLockedArchive(request,bytes,limits);
}

async function inspectLockedArchive(request:PackageArchiveIdentity, bytes:Uint8Array, limits?:ExtractionLimits):Promise<InstallResult> {
  let archive;
  try {archive=await extractPackageWithContents(bytes,limits);}
  catch(error){return {ok:false,stage:"extract",reason:"archive-invalid",detail:error instanceof Error?error.message:String(error)};}
  const {plan,contents}=archive;
  if(plan.ok===false)return {ok:false,stage:"extract",reason:plan.reason,detail:plan.detail};
  const paths=plan.files.map(file=>file.path);

  const toml = contents.get("typst.toml");
  let manifest:string|null=null;
  try {
    if(toml && toml.byteLength>64*1024)throw Error("manifest budget");
    manifest=toml===undefined?null:new TextDecoder("utf-8",{fatal:true}).decode(toml);
  } catch {return {ok:false,stage:"entrypoint",reason:"missing-manifest",detail:"typst.toml 不是可用的小型 UTF-8 清单"};}
  const entrypointCheck=checkEntrypoint(paths,manifest,request);
  if (entrypointCheck.ok !== true) {
    return { ok: false, stage: "entrypoint", reason: entrypointCheck.reason, detail: entrypointCheck.detail };
  }

  let dependencies:readonly PackageSpec[];
  try {dependencies=findPackageDependencies(contents);}
  catch(error){return {ok:false,stage:"entrypoint",reason:"invalid-dependencies",detail:error instanceof Error?error.message:String(error)};}
  const files = paths.map((path) => ({ path, base64: toBase64(contents.get(path) as Uint8Array) }));
  return {
    ok: true,
    package: {
      spec: { namespace: request.namespace, name: request.name, version: request.version },
      entrypoint: entrypointCheck.entrypoint,
      files,
      bytes: bytes.byteLength,
      dependencies,
    },
  };
}

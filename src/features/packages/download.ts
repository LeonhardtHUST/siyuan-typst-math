import { throwIfAborted } from "../../libs/abort-compat.ts";
/**
 * E3-04 的下载层：拉取包归档并**在写入任何东西之前**完成三项校验。
 *
 *   1. 协议：默认只允许 https（`allowInsecure` 仅供本地测试夹具，生产必须关）；
 *   2. 体积：读取过程中累计，超过上限立刻中止（不把 1 GB 读进内存再判断）；
 *   3. 摘要：算完 SHA-256 与锁文件比对，不符即拒绝（"损坏包"）。
 *
 * 另外拒绝重定向：包地址被重定向意味着实际来源与锁文件记录的不一致。
 *
 * fetch 通过依赖注入传入，因此单测不需要真实网络。
 */

import {PackageByteLimit,readPackageStream} from "./bounded-stream.ts";

export type DownloadDeps = {
  readonly fetch: (url: string, init: { signal: AbortSignal; redirect: "error" }) => Promise<{
    readonly ok: boolean;
    readonly status: number;
    readonly redirected?: boolean;
    readonly url?: string;
    readonly headers?: { get: (name: string) => string | null };
    readonly body: ReadableStream<Uint8Array> | null;
  }>;
  readonly sha256: (bytes: Uint8Array) => Promise<string>;
  /** 用 AbortController 实现超时；测试可注入。 */
  readonly createAbort?: () => { readonly signal: AbortSignal; abort: () => void };
  readonly setTimeout?: (fn: () => void, ms: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
};

export type DownloadRequest = {
  readonly url: string;
  readonly expectedSha256: string;
  readonly maxBytes: number;
  readonly timeoutMs?: number;
  /**
   * 允许 http 的场景：**仅限同源**（宿主/插件自己的静态资产）。
   * 判断由调用方给出（浏览器里有 `location`，本模块不假定运行环境）；生产上传的远程包必须 https。
   */
  readonly allowInsecure?: boolean;
};

export type DownloadResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | {
      readonly ok: false;
      readonly reason: "insecure-url" | "redirected" | "http-error" | "too-large" | "digest-mismatch" | "invalid-digest" | "network" | "timeout";
      readonly detail: string;
    };

const defaultTimeoutMs = 30_000;

export const downloadPackage = async (
  request: DownloadRequest,
  deps: DownloadDeps,
): Promise<DownloadResult> => {
  const url = typeof request.url === "string" ? request.url : "";
  let parsed:URL;
  try {parsed=new URL(url);} catch {return {ok:false,reason:"insecure-url",detail:"包地址无效"};}
  if (parsed.username || parsed.password || (parsed.protocol!=="https:" && !(request.allowInsecure===true&&parsed.protocol==="http:"))) {
    return {ok:false,reason:"insecure-url",detail:"仅允许授权的包地址，不接受 URL 凭据"};
  }
  if (!/^[a-f0-9]{64}$/i.test(request.expectedSha256)) return {ok:false,reason:"invalid-digest",detail:"请输入锁定的 64 位 SHA-256"};
  if (!Number.isSafeInteger(request.maxBytes) || request.maxBytes<1 || request.maxBytes>32*1024*1024) {
    return {ok:false,reason:"too-large",detail:"压缩归档预算必须为正数，且不超过 32 MiB"};
  }
  const controller = deps.createAbort?.() ?? new AbortController();
  const timeoutMs = Number.isFinite(request.timeoutMs) && (request.timeoutMs ?? 0) > 0 ? request.timeoutMs as number : defaultTimeoutMs;
  const setTimer = deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimeout ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const timer = setTimer(() => (controller as { abort: () => void }).abort(), timeoutMs);

  try {
    const response = await deps.fetch(url, { signal: controller.signal, redirect: "error" });
    const discard=()=>{void response.body?.cancel().catch(()=>{});};
    if (controller.signal.aborted) {discard();throwIfAborted(controller.signal);}
    if (response.redirected === true) {
      discard();
      return { ok: false, reason: "redirected", detail: `包地址发生了重定向（实际 ${response.url ?? "未知"}），拒绝使用` };
    }
    if (!response.ok) {
      discard();
      return { ok: false, reason: "http-error", detail: `下载失败：HTTP ${response.status}` };
    }
    const declared = Number(response.headers?.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > request.maxBytes) {
      discard();
      return { ok: false, reason: "too-large", detail: `包声明大小 ${(declared / 1048576).toFixed(1)} MiB 超过上限 ${(request.maxBytes / 1048576).toFixed(0)} MiB` };
    }
    if (!response.body) return {ok:false,reason:"network",detail:"下载未提供可限制的响应流"};
    const bytes = await readPackageStream(response.body,request.maxBytes,controller.signal);
    const digest = await deps.sha256(bytes);
    throwIfAborted(controller.signal);
    if (digest.toLowerCase() !== request.expectedSha256.toLowerCase()) {
      return { ok: false, reason: "digest-mismatch", detail: "下载内容摘要与锁文件不一致（可能已损坏或被替换）" };
    }
    return { ok: true, bytes };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (error instanceof PackageByteLimit) return {ok:false,reason:"too-large",detail:"包的响应字节超出上限"};
    if (name === "AbortError" || controller.signal.aborted) {
      return { ok: false, reason: "timeout", detail: `下载超时（${timeoutMs} ms）` };
    }
    return { ok: false, reason: "network", detail: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimer(timer);
  }
};

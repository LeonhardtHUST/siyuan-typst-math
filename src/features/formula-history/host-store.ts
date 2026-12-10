/**
 * 公式历史的宿主 IO 适配（§9.1）：
 * - 读：内核 `/api/file/getFile`，**不信任宿主缓存**（redirect/超大/非 200 都拒绝）；
 * - 写：宿主 `saveData`（与其它插件私有文件同一通道），成功后由 store 自己回读校验；
 * - 删：内核 `/api/file/removeFile`（清除历史时使用）。
 *
 * 文件名不带子目录：宿主 putFile 对子路径的行为未在本插件验证过，扁平命名最稳妥；
 * `pathPrefix` 由 store 传空串。
 */

import { withAbortScope } from "../../libs/abort-compat.ts";
import type { HistoryIo, HistoryReadResult } from "./store.ts";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type SaveDataLike = (name: string, data: unknown) => Promise<unknown>;

export type HostHistoryIoOptions = Readonly<{
  fetch: FetchLike;
  saveData: SaveDataLike;
  pluginName: string;
  /** 读取上限（UTF-8 字节）；默认 2 MiB，单分片应远小于它。 */
  maxReadBytes?: number;
  timeoutMs?: number;
  onWriteFailure?: (name: string, reason: string) => void;
}>;

const privatePath = (pluginName: string, name: string): string =>
  `/data/storage/petal/${pluginName}/${name}`;

const validName = (name: string): boolean =>
  typeof name === "string" && name.length > 0 && name.length <= 128 && /^[A-Za-z0-9._-]+$/.test(name);

export function createHostHistoryIo(options: HostHistoryIoOptions): HistoryIo {
  const maxReadBytes = options.maxReadBytes ?? 2 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 6000;
  const pluginName = options.pluginName;

  const read = async (name: string): Promise<HistoryReadResult> => {
    if (!validName(name)) return { missing: true, data: null };
    return withAbortScope({ timeoutMs }, async signal => {
    let response: Response;
    try {
      response = await options.fetch("/api/file/getFile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal,
        body: JSON.stringify({ path: privatePath(pluginName, name) }),
      });
    } catch {
      // 读取失败不能被当成"没有历史"，否则下一次写会把旧分片当作空文档覆盖。
      throw new Error("history read request failed");
    }
    if (response.status === 202 || response.status === 404) return { missing: true, data: null };
    if (!response.ok) throw new Error(`history read failed: ${response.status}`);
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > maxReadBytes) {
      throw new Error("history file too large");
    }
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxReadBytes) throw new Error("history file too large");
    return { missing: false, data: text };
    });
  };

  const write = async (name: string, text: string): Promise<boolean> => {
    if (!validName(name)) return false;
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      options.onWriteFailure?.(name, "invalid-json");
      return false;
    }
    try {
      const receipt: unknown = await options.saveData(name, payload);
      const code = typeof receipt === "object" && receipt !== null ? (receipt as { code?: unknown }).code : undefined;
      if (code !== 0) {
        options.onWriteFailure?.(name, `receipt code ${String(code)}`);
        return false;
      }
      return true;
    } catch (error) {
      options.onWriteFailure?.(name, error instanceof Error ? error.message : String(error));
      return false;
    }
  };

  const remove = async (name: string): Promise<boolean> => {
    if (!validName(name)) return false;
    return withAbortScope({ timeoutMs }, async signal => {
    try {
      const response = await options.fetch("/api/file/removeFile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal,
        body: JSON.stringify({ path: privatePath(pluginName, name) }),
      });
      // 文件本来就不存在也算删除成功（幂等）。
      return response.ok || response.status === 404 || response.status === 202;
    } catch {
      return false;
    }
    });
  };

  return { read, write, remove };
}

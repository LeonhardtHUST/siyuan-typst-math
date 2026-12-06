/**
 * 把宿主提供的回调式 `fetchPost` 适配成 `host-writeback.ts` 需要的 `KernelPost`。
 *
 * 为什么不直接用 `window.fetch`：SiYuan 插件使用 `siyuan` 模块导出的 `fetchPost`，
 * 由宿主负责注入鉴权头与错误约定。直接 fetch 会绕过宿主的鉴权与兼容层。
 *
 * 宿主签名（3.8.10）：`fetchPost(url, data, callback, headers?)`，callback 收到响应对象，
 * 网络层失败时会带 `status`/`msg` 或抛出。本适配器把三种情况统一成 Promise：
 *   - 正常返回 → resolve 响应对象；
 *   - 回调里带 `msg` 且没有 `code`（部分版本用它表达失败）→ reject；
 *   - 同步抛错 → reject。
 */

export type FetchPost = (
  url: string,
  data: Record<string, unknown>,
  callback: (response: unknown) => void,
  headers?: Record<string, string>,
) => void;

export class KernelPostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KernelPostError";
  }
}

export type KernelPostResponse = { code?: number; msg?: string; data?: unknown };

export const createKernelPost = (fetchPost: FetchPost) => async (
  path: string,
  body: Record<string, unknown>,
): Promise<KernelPostResponse> => {
  if (typeof fetchPost !== "function") {
    throw new KernelPostError("host fetchPost is not available");
  }
  return new Promise<KernelPostResponse>((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      fn();
    };
    try {
      fetchPost(path, body, (response: unknown) => {
        settle(() => {
          if (response === null || typeof response !== "object") {
            reject(new KernelPostError(`empty response from ${path}`));
            return;
          }
          const typed = response as KernelPostResponse;
          if (typeof typed.code !== "number" && typeof typed.msg === "string" && typed.msg.length > 0) {
            reject(new KernelPostError(`${path}: ${typed.msg}`));
            return;
          }
          resolve(typed);
        });
      });
    } catch (error) {
      settle(() => reject(error instanceof Error ? error : new KernelPostError(String(error))));
    }
  });
};

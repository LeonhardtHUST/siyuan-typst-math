import { abortReason, throwIfAborted, withAbortScope } from "../../libs/abort-compat.ts";

export type PluginPrivateJsonRead = { readonly missing: true } | { readonly missing: false; readonly data: unknown };
export const privatePackageRegistryMaxBytes = 64*1024*1024;
export const privateFontRegistryMaxBytes = 48*1024*1024;
export const privateSettingsMaxBytes = 64*1024;
type PrivateJsonFilename = "structure-tags.json" | "settings.json" | "snippet-preferences.json" | "presets.json" | "packages.json" | "fonts.json";
const privateJsonLimits: Readonly<Record<PrivateJsonFilename,number>> = {
  "structure-tags.json":512*1024,"settings.json":privateSettingsMaxBytes,"snippet-preferences.json":8192,"presets.json":1024*1024,
  "packages.json":privatePackageRegistryMaxBytes,"fonts.json":privateFontRegistryMaxBytes,
};
// These files carry raw content, so a 200 response is the file even when it
// happens to resemble the kernel's own error envelope.
const contentIsFile: ReadonlySet<PrivateJsonFilename> = new Set(["settings.json","packages.json","fonts.json"]);

/** Fresh file read, never the host's cached value on failure. Only fixed plugin filenames are allowed. */
export async function readPluginPrivateJson(request: typeof fetch, pluginName: string,
  file: PrivateJsonFilename): Promise<PluginPrivateJsonRead> {
  if (!/^[a-zA-Z0-9_-]+$/.test(pluginName) || !Object.prototype.hasOwnProperty.call(privateJsonLimits,file)) {
    throw Error("Unknown plugin storage path");
  }
  return withAbortScope({ timeoutMs: file === "packages.json" || file === "fonts.json" ? 12_000 : 5_000 }, async signal => {
    throwIfAborted(signal);
    const response = await request("/api/file/getFile", {
      method: "POST", headers: {"Content-Type":"application/json"}, credentials: "same-origin",
      redirect: "error", cache: "no-store", signal,
      body: JSON.stringify({path:`/data/storage/petal/${pluginName}/${file}`}),
    });
    const cancelBestEffort = (cancel: () => Promise<void> | undefined) => {
      // Cancellation may stall or fail; neither should replace the primary error.
      try { void cancel()?.catch(() => {}); } catch { /* Best effort. */ }
    };
    if (signal.aborted) {
      cancelBestEffort(() => response.body?.cancel(abortReason(signal)));
      throwIfAborted(signal);
    }
    const limit = privateJsonLimits[file];
    if (Number(response.headers.get("content-length"))>limit) {
      cancelBestEffort(() => response.body?.cancel());
      throw Error("Private file is too large");
    }
    const reader = response.body?.getReader();
    if (reader === undefined) throw Error("Missing private file response");
    let cancelled = false;
    const cancelReader = (reason: unknown) => {
      if (cancelled) return;
      cancelled = true;
      cancelBestEffort(() => reader.cancel(reason));
    };
    const abortRead = () => cancelReader(abortReason(signal));
    signal.addEventListener("abort", abortRead, {once:true});
    let size = 0, text = "", failed = false;
    try {
      const decoder = new TextDecoder("utf-8", {fatal:true});
      while (true) {
        throwIfAborted(signal);
        const {done,value} = await reader.read();
        // Cancellation can resolve a pending read as done, not reject it.
        throwIfAborted(signal);
        if (done) break;
        size += value.byteLength;
        if (size > limit) throw Error("Private file is too large");
        text += decoder.decode(value,{stream:true});
      }
      text += decoder.decode();
    } catch (error) {
      failed = true;
      cancelReader(error);
      throw error;
    } finally {
      signal.removeEventListener("abort", abortRead);
      try { reader.releaseLock(); } catch (error) { if (!failed) throw error; }
    }
    const body: unknown = JSON.parse(text);
    const error = typeof body === "object" && body !== null && !Array.isArray(body) ? body as Record<string,unknown> : null;
    const missingStatus=response.status===202||response.status===404||(response.status===200&&!contentIsFile.has(file));
    if (missingStatus && error?.code === 404 && typeof error.msg === "string") return {missing:true};
    if (response.status !== 200) throw Error("Private file read not confirmed");
    return {missing:false,data:body};
  });
}

import type { ExportReferences } from "../formula-export/document-export-references.ts";
import { throwIfAborted, withAbortScope } from "../../libs/abort-compat.ts";
import type { NavEntry } from "../structure-tags/navigation.ts";
import { markdownNavigation, markdownReferences } from "./markdown-toc.ts";
import { patchMarkdownZip } from "./markdown-zip.ts";

type Navigation = (docId: string, signal: AbortSignal) => Promise<readonly NavEntry[]>;
type Payload = Record<string, unknown>;
type Target = { fetch: typeof fetch; location: {origin: string} };
const pattern = /^\d{14}-[a-z0-9]{7}$/;
const valid = (id: unknown): id is string => typeof id === "string" && pattern.test(id);
const paths = /^\/api\/export\/export(MdContent|Mds?|Notebooks?Md)$/;

function ids(value: unknown) {
  return Array.isArray(value) ? value.filter(valid) : valid(value) ? [value] : [];
}

async function transform(
  data: Payload, request: Payload, content: boolean, original: typeof fetch,
  navigation: Navigation, english: boolean, signal: AbortSignal, references?: ExportReferences,
) {
  const documents = ids(request.id ?? request.ids);
  const notebooks = ids(request.notebook ?? request.notebooks);
  if (!documents.length && !notebooks.length) return false;
  const post = async (url: string, body: Payload | FormData) => {
    const response = await original(url, {
      method: "POST", signal, redirect: "error",
      ...(body instanceof FormData ? {body} : {headers: {"content-type":"application/json"}, body: JSON.stringify(body)}),
    });
    if (!response.ok) throw Error("Markdown export request failed");
    const json = await response.json();
    if (json?.code !== 0) throw Error("Markdown export unavailable");
    return json.data;
  };
  const render = async (id: string, text: string) => {
    const entries = await navigation(id, signal);
    throwIfAborted(signal);
    if (!entries.length && !references) return text;
    const { kramdown } = await post("/api/block/getBlockKramdown", {id});
    const linked = references ? await markdownReferences(id, text, kramdown, references, signal) : text;
    return markdownNavigation(linked, kramdown, entries, english);
  };
  if (content) {
    if (!documents.length || typeof data.content !== "string") return false;
    // The same endpoint also powers “Copy Markdown” on a single block.
    // Do not add document-wide navigation to a fragment on the clipboard.
    const info = await post("/api/block/getBlockInfo", {id: documents[0]});
    if (info?.rootID !== documents[0]) return false;
    const updated = await render(documents[0], data.content);
    if (updated === data.content) return false;
    data.content = updated;
    return true;
  }

  // Managed encrypted exports use a dedicated, lock-aware download route.
  // Never move them into a regular temporary directory.
  if (typeof data.zip !== "string" || !/^\/export\/[^/?#\\]+\.zip$/.test(data.zip)) return false;
  const filename = decodeURIComponent(data.zip.slice("/export/".length));
  if (/[\x00-\x1f/\\%]/.test(filename)) return false;
  const archive = await original(data.zip, { signal, redirect: "error", cache: "no-store" });
  if (!archive.ok) return false;
  const boxes = new Map<string, string>();
  let ready = false;
  // Multi-document exports mirror the notebook's human-readable paths.
  // Never guess between duplicate titles or map an attachment as a note.
  const identify = async (path: string, count: number) => {
    if (count === 1 && documents.length === 1 && request.includeSubDocs !== true &&
        request.includeRelatedDocs !== true) return documents[0];
    if (!ready) {
      ready = true;
      for (const id of documents) {
        const info = await post("/api/block/getBlockInfo", {id});
        if (valid(info?.box)) boxes.set(info.box, "");
      }
      if (notebooks.length === 1 && request.notebook) boxes.set(notebooks[0], "");
      if (request.notebooks) {
        const list = await post("/api/notebook/lsNotebooks", {});
        for (const box of list.notebooks) {
          if (notebooks.includes(box.id)) boxes.set(box.id, box.name + "/");
        }
      }
    }
    const candidates: string[] = [];
    for (const [notebook, prefix] of boxes) {
      if (!path.startsWith(prefix)) continue;
      const lookup = await post("/api/filetree/getIDsByHPath", { notebook, path: "/" + path.slice(prefix.length, -3) });
      candidates.push(...ids(lookup));
    }
    return candidates.length === 1 ? candidates[0] : undefined;
  };
  const result = await patchMarkdownZip(await archive.blob(), async (path, text, count) => {
    try {
      const id = await identify(path, count);
      return id ? await render(id, text) : text;
    } catch {
      throwIfAborted(signal);
      return text;
    }
  }, signal);
  if (!result) return false;
  // Keep the original archive intact for a clean fallback on any failure.
  // A separate directory avoids collisions between simultaneous exports.
  const random = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  const prefix = "/export/temp/typst-" + random + "/";
  const form = new FormData();
  form.append("path", "/temp" + prefix + filename);
  form.append("file", result, filename);
  await post("/api/file/putFile", form);
  data.zip = prefix + encodeURIComponent(filename);
  return true;
}

export function installMarkdownNavigation(target: Target, navigation: Navigation, english: boolean, references?: ExportReferences) {
  const original = target.fetch;
  const lifetime = new AbortController();
  const wrapped: typeof fetch = async (input, init) => {
    const response = await original(input, init);
    if (!response.ok || lifetime.signal.aborted || init?.method?.toUpperCase() !== "POST" ||
        (typeof input === "string" && !input.includes("/api/export/export")) ||
        typeof init.body !== "string") return response;
    try {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, target.location.origin);
      if (url.origin !== target.location.origin || !paths.test(url.pathname)) return response;
      const request = JSON.parse(init.body);
      const json = await response.clone().json();
      if (!request || json?.code !== 0 || !json.data) return response;
      const parents = init.signal ? [lifetime.signal, init.signal] : [lifetime.signal];
      const changed = await withAbortScope({parents, timeoutMs: 45000}, signal =>
        transform(json.data, request, url.pathname.endsWith("MdContent"), original, navigation, english, signal, references));
      if (!changed || lifetime.signal.aborted) return response;
      const headers = new Headers(response.headers);
      headers.delete("content-length");
      headers.delete("content-encoding");
      const result = new Response(JSON.stringify(json), {status: response.status, statusText: response.statusText, headers});
      void response.body?.cancel().catch(() => {});
      return result;
    } catch {
      return response;
    }
  };
  target.fetch = wrapped;
  return { dispose() {
    lifetime.abort();
    if (target.fetch === wrapped) target.fetch = original;
  } };
}

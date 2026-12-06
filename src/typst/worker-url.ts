import workerArtifactUrl from "./worker-entry.ts?worker&url";

export const typstWorkerFileName = "typst-worker.mjs";

const pluginBasePathPattern = /\/plugins\/[A-Za-z0-9][A-Za-z0-9._-]*\/$/;
const workerArtifactPathPattern = /(?:^|\/)typst-worker\.mjs$/;
const maximumAssetBaseLength = 2048;

function workerArtifactFileName(artifactUrl: string): string {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(artifactUrl, "http://worker-artifact.invalid/");
  } catch {
    throw new Error("Typst worker artifact URL is not a valid URL");
  }
  if (!workerArtifactPathPattern.test(parsedUrl.pathname)) {
    throw new Error(`Typst worker artifact URL must name ${typstWorkerFileName}`);
  }
  return typstWorkerFileName;
}

function validatedAssetBase(assetBaseUrl: string): string {
  if (typeof assetBaseUrl !== "string") {
    throw new TypeError("assetBaseUrl must be a string");
  }
  if (assetBaseUrl.length === 0 || assetBaseUrl.length > maximumAssetBaseLength) {
    throw new Error(`assetBaseUrl must contain 1..${maximumAssetBaseLength} characters`);
  }
  if (/[\s\\\x00-\x1f\x7f]/.test(assetBaseUrl)) {
    throw new Error("assetBaseUrl must not contain whitespace, separators, or controls");
  }
  if (assetBaseUrl.startsWith("//")) {
    throw new Error("assetBaseUrl must not be a protocol-relative URL");
  }
  // WHATWG URL 对空 query/fragment 给出 search === "" / hash === ""，但 href 仍保留 "?"/"#"，
  // 因此必须在解析前对原文统一拒绝，绝对与站点相对两支都适用。
  if (/[?#]/.test(assetBaseUrl)) {
    throw new Error("assetBaseUrl must not contain a query or fragment");
  }
  let pathname: string;
  if (assetBaseUrl.startsWith("/")) {
    const normalized = new URL(assetBaseUrl, "http://worker-base.invalid/");
    if (normalized.pathname !== assetBaseUrl) {
      throw new Error("assetBaseUrl must use a canonical site-relative path");
    }
    pathname = normalized.pathname;
  } else {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(assetBaseUrl);
    } catch {
      throw new Error("assetBaseUrl must be an absolute http(s) URL or a site-relative path");
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error("assetBaseUrl must use http or https");
    }
    if (parsedUrl.username !== "" || parsedUrl.password !== "") {
      throw new Error("assetBaseUrl must not contain credentials");
    }
    if (parsedUrl.search !== "" || parsedUrl.hash !== "") {
      throw new Error("assetBaseUrl must not contain a query or fragment");
    }
    if (parsedUrl.href !== assetBaseUrl) {
      throw new Error("assetBaseUrl must use a canonical absolute URL");
    }
    pathname = parsedUrl.pathname;
  }
  if (pathname.includes("%") || pathname.includes("//") || pathname.split("/").some((part) => part === "." || part === "..")) {
    throw new Error("assetBaseUrl must not contain encoded, repeated or dot path segments");
  }
  if (!pluginBasePathPattern.test(pathname)) {
    throw new Error("assetBaseUrl must end with /plugins/<plugin-name>/");
  }
  return assetBaseUrl;
}

export function getTypstWorkerUrl(assetBaseUrl: string): string {
  const assetBase = validatedAssetBase(assetBaseUrl);
  return `${assetBase}${workerArtifactFileName(workerArtifactUrl)}`;
}

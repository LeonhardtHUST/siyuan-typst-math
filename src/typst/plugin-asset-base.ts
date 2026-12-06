export const typstAssetPrefixMetaName = "siyuan-typst-plugin-asset-prefix";

/** A trusted host template may provide a site-relative asset namespace, never a URL. */
export function resolveTypstPluginAssetBase(pluginName: string, prefixes: readonly (string | null)[]): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pluginName) || /[^A-Za-z0-9._-]/.test(pluginName)) {
    throw new TypeError("Invalid Typst plugin name for asset routing");
  }
  if (prefixes.length === 0) return `/plugins/${pluginName}/`;
  if (prefixes.length !== 1) throw new TypeError(`Duplicate ${typstAssetPrefixMetaName} metadata`);
  const prefix = prefixes[0];
  if (typeof prefix !== "string" || prefix.length > 512 || !prefix.startsWith("/") || /[^/A-Za-z0-9._~-]/.test(prefix) ||
      prefix.slice(1).split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new TypeError(`Invalid ${typstAssetPrefixMetaName}; expected a canonical site-relative path such as /tenant/notes`);
  }
  return `${prefix}/plugins/${pluginName}/`;
}

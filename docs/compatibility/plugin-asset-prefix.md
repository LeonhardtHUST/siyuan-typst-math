# Typst Math: reverse-proxy asset prefix

This is an optional setting for deployments that expose Typst's static runtime files under a same-origin prefix. It does not configure SiYuan itself. Existing stock installations need no change.

Add exactly one tag to the trusted HTML `<head>` served by your host or reverse proxy, before SiYuan loads plugins:

```html
<meta name="siyuan-typst-plugin-asset-prefix" content="/tenant/notes">
```

For this configuration, the plugin resolves its asset base to `/tenant/notes/plugins/siyuan-typst-math/`. Route that directory to the usual static plugin asset directory on the same origin. This covers the ESM Worker, bundled WASM, fonts and the two font metadata JSON files. The plugin anchors these URLs to the actual page origin, not an HTML `<base>` tag. It will not retry the root plugin asset URLs if a prefix is configured. Serve direct responses for the runtime files rather than redirects.

- Omit the tag to keep the normal `/plugins/siyuan-typst-math/` path.
- A prefix is a canonical site-relative path of at most 512 characters. Segments use ASCII letters, digits, `.`, `_`, `~` or `-`, and must not be empty, `.` or `..`. Do not add a trailing slash. Absolute URLs, repeated separators, percent encoding, whitespace, query and fragment are rejected before any plugin asset read.
- Duplicate tags, missing `content`, or an invalid prefix produce a plugin configuration error and leave native math rendering alone. Reload the page after fixing the host document. Metadata inside note content (the document body) is ignored.
- Keep SiYuan's native API/WebSocket and CJS plugin-loader routes configured independently. This setting does not move them, rewrite `/stage/build/...`, or add full-site subpath support. It does not support cross-origin asset hosting or alter HTTP/CSP enforcement.

For response policies and historical limitations, see [Worker CSP notes](legacy-sdk-csp.md). The asset-prefix gate must use a proxy that denies the unprefixed runtime routes, so an accidental root request cannot appear to pass.

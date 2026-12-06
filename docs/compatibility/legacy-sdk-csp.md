# Legacy Typst SDK and strict CSP: local fixture observation

## Historical scope: legacy SDK path

This section records a local experiment with an earlier worktree candidate, not a production SiYuan deployment. The remote workspace and user notes were not modified. The local test server was bound to `127.0.0.1` and was stopped after the experiment.

- SDK packages: `@myriaddreamin/typst.ts`, `typst-ts-web-compiler`, `typst-ts-renderer` and `typst-all-in-one.ts`, all `0.6.1-rc3`.
- Candidate: `dist/index.js`, SHA-256 `241e3d9338927d21a8f7bed13d1c28218c10e2b07eecd60c4000562bb1865d40`.
- Harness: [plugin-fixture-server.mjs](../../scripts/test/plugin-fixture-server.mjs), a mock host that loads the real CJS candidate; it is explicitly not SiYuan.
- Browser: connected Chrome, local origin `http://127.0.0.1:16927/` during the run. That server is no longer listening.

## Observed sequence

1. The candidate loaded and completed `onload()` with an empty synthetic editor. The fixture reported `ready: true`, one registered math renderer, settings and the owned style/mode API present.
2. Initial browser requests were `/`, `/bundle.js` and a harmless missing `/favicon.ico`; there were **no WASM or font requests**. This establishes lazy initialization for this empty mock-host scenario only.
3. The fixture added seven fixed cases (eight math nodes): ordinary block, screenshot-source block including its comma, inline, matrix, raw, invalid source and a duplicate block.
4. The browser fetched the two local WASM binaries. No fonts loaded because compiler-builder initialization failed first.
5. All eight nodes showed bounded infrastructure diagnostics rather than formulas. No SVG rendering, block-height success or original-screenshot repair is claimed for this run.
6. Calling the fixture's `unload()` removed the owned style and mode API and unregistered the renderer. The mock event bus still retained its four stopped handlers; this is not a full memory-leak measurement.
7. The managed local-server job was cancelled and confirmed stopped; no server remains from this experiment.

## CSP failure

The fixture sent this policy without `unsafe-eval`:

```text
default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';
style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:;
font-src 'self'; object-src 'none'; base-uri 'none'
```

Chrome reported `EvalError: Evaluating a string as JavaScript violates the following Content Security Policy directive because 'unsafe-eval' is not an allowed source of script`.

The captured stack identified:

```text
imports.wbg.__wbg_newnoargs_105ed471475aaf50
  → typstcompilerbuilder_new
  → compiler.init
  → SerialContextExecutor.ensureContext
```

Local installed-package source confirms dynamic function construction:

- [compiler glue](../../node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler.mjs#L1035): `new Function(getStringFromWasm0(...))`.
- [renderer glue](../../node_modules/@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer.mjs#L2014): equivalent dynamic construction.
- Both `wasm-pack-shim.mjs` files also contain a dynamic function used for import escape. The observed exception was at the compiler-builder binding, not proof that every such code path was exercised.

`wasm-unsafe-eval` is not permission for JavaScript `new Function`. This experiment demonstrates a compatibility limitation of the legacy SDK under this particular strict policy; it does not establish the CSP of a stock or patched SiYuan host.

## Decisions and remaining checks

- The test policy was **not weakened or disabled** to obtain a green result.
- No browser-security bypass, remote CSS injection or production configuration change was performed.
- Successful Node smoke tests use a different runtime security environment; they do not contradict the browser CSP failure.
- Worker/backend selection must explicitly test CSP and initialization requirements. Do not promise strict-CSP browser compilation with this legacy binding until a verified compatible backend or audited implementation is available.
- A future SDK/glue change must preserve the JS/WASM ABI test, static formula golden set, font coverage and offline behavior. Do not substitute a vendor-source edit or new dependency without its own review.
- Formula geometry and vertical CSS fixtures are separate evidence. Their earlier passing arithmetic/geometry results do not make this real-candidate browser run pass.
- The reported user screenshot still needs a compatible, authorized full-host test; no claim of end-to-end repair is made here.

## User authorization and scoped opt-in (2026-11-16)

The user explicitly authorized a local-only compatibility experiment on 2026-11-16: allow `'unsafe-eval'` only for this synthetic `127.0.0.1` fixture, with strict mode remaining the default. No exact time was recorded. The original default-strict failure above is retained as the observed result for that earlier SDK path and candidate.

- Default remains strict: `createFixtureServer()` and `node scripts/test/plugin-fixture-server.mjs --serve --port 0` send the policy quoted above and do not add `'unsafe-eval'`.
- Opt-in: `node scripts/test/plugin-fixture-server.mjs --serve --port 0 --legacy-sdk-eval`, or programmatically `createFixtureServer({ legacySdkEval: true })`. Only the `script-src` directive gains the `'unsafe-eval'` token. All other CSP directives, the `127.0.0.1` binding, the Host check, GET/HEAD-only routes, the locked asset allowlist and the mock-host boundaries are unchanged.
- The page banner, `/metrics`, `window.__pluginFixture.api.summary()` and the CLI startup JSON expose `cspMode` (`strict` or `legacy-sdk`) and the warning text, so a run cannot be mistaken for the strict policy.
- This opt-in does not modify any browser or global CSP setting, any remote or production configuration, real notes or non-whitelisted resources. It is not a recommendation to weaken CSP in a host.

This opt-in exists because the legacy SDK's dynamic function construction requires `'unsafe-eval'`. It does not mean that SDK path was fixed. Node unit tests for the opt-in only assert the emitted policy and unchanged routes; the current run below did not use the opt-in.

## 2026-11-29 (Asia/Shanghai): current Worker candidate passes the strict fixture

A fresh private profile in Windows Chrome `158.0.8127.37` rendered the real CJS entry and module Worker on the repository's loopback mock host. This run used the fixture's default **`legacy` host mode** (the shape of the mock host API, not the historical legacy SDK renderer above), default **`strict` CSP**, and `legacySdkEval: false`. There were no browser security bypass flags or fixture policy changes. The hashed candidate was:

| Artifact | SHA-256 |
| --- | --- |
| CJS entry | `7fda2531f253b8e3a9aee19709b67f401811101905bac822e36d189cc44dbdea` |
| Module Worker | `f62a9bf00ebe79797ce00d2e638746bee0e7b57fb181f2447be774abe25e6d0e` |
| Release ZIP | `ae27b055ccc6c5c1538e26c2af1b2b99acb8b1f0d2339e2e8d5561adaf077bdf` |

The browser's document response contained this exact enforced header (not report-only):

```text
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; worker-src 'self'
```

- Before adding formulas, no Worker, WASM or font binary loaded. After adding seven cases (eight nodes), seven SVGs had positive measured geometry and invalid source produced a `compile-error` diagnostic with no SVG. After edits, all eight nodes had SVGs and no diagnostics. The Riemann block SVG width changed from 305.45 px to 173.08 px. The shadow scan found no scripts, `foreignObject`, images or event-handler attributes in either state.
- The document, entry, Worker and 25 locked assets (23 fonts and two WASM binaries) each returned HTTP 200 once; edits did not repeat those requests. The actual served bytes matched the locked hashes and ZIP members. The fixture also returned 404 for the favicon and for `font-manifest.json` / `font-coverage.json`, which it does not serve. Chrome logged two Worker initialization deprecation warnings, but no page runtime exceptions or security errors.
- Chrome exited with code 0, the fixture stopped listening, and the private profile was removed. The reproducible local run and raw evidence are under [tmp/e1-04-csp-r154](<../../tmp/e1-04-csp-r154/>): [runner](<../../tmp/e1-04-csp-r154/run.sh>), [command log](<../../tmp/e1-04-csp-r154/run.log>), [result](<../../tmp/e1-04-csp-r154/result.json>), [served response hashes and headers](<../../tmp/e1-04-csp-r154/responses.json>) and [ZIP comparison](<../../tmp/e1-04-csp-r154/zip-parity.txt>). These are local worktree artifacts, not release files.

This verifies rendering from a page served under the fixture CSP without JavaScript `'unsafe-eval'`. The default fixture's same-origin Worker response carried **no** CSP header, so this success is not evidence of enforcement inside the Worker. It does not cover stock SiYuan's CSP or API, stock/registry mock modes, Electron/mobile, or plugin unload/disposal. It does not overturn the earlier main-thread legacy SDK failure.

**Worker-response follow-up (same date and candidate): failed.** A second fresh-profile run added the identical CSP above to only the exact Worker response in a temporary loopback wrapper; no script or asset bytes changed. With CSP present on both responses, the real Worker loaded, but no SVG or expected compile-error diagnostic appeared within the 75-second test window. Chrome logged a Worker initialization deprecation warning but no captured exception explaining the failure in that run. The browser, server and profile were again cleaned up. See [follow-up result](<../../tmp/e1-04-csp-r154/worker-policy/uninstrumented/result.json>), [response headers and hashes](<../../tmp/e1-04-csp-r154/worker-policy/uninstrumented/responses.json>) and [command log](<../../tmp/e1-04-csp-r154/worker-policy/uninstrumented/run.log>). Do not treat the default fixture pass as a Worker-level strict CSP pass.

## 2026-11-29 (Asia/Shanghai): packaged browser Worker under its own strict CSP

The previous Worker-policy failure was reproduced with the actual `EvalError` at the pinned compiler binding for `new Function("return 0")`, followed in a separate probe by the browser font path's unused Node importer construction. The browser Worker build now maps only five observed wasm-bindgen descriptors to ordinary static callables, rejecting other descriptors, and drops the three Node-only fallback blocks. It preserves the configured browser fetcher, raw-font registration and both locked WASM byte inputs. It does not modify installed dependencies or allow string evaluation. Minified callable names are not a compatibility promise.

The unchanged packaged ZIP `cc8e09c82624ce4b07bc61953a8dd4552d4b80ae4db7f6b4462bba02b0bd80a8` with module Worker `c269828793ec171aa0c3d7f93d8d4c33e7f5684b8516b36ca49302263dc34ae3` passed in Windows Chrome. Both document and the actual Worker response carried the enforced policy above, including `worker-src 'self'` and no `'unsafe-eval'`. A separate Worker canary failed with `EvalError` as intended. The plugin rendered 7 initial SVGs and 8 after correcting invalid input with positive ink and native geometry; all 25 locked assets matched. No product-path runtime/CSP errors or external requests. The same ZIP passed native stock Linux Electron Worker lifecycle and patched Web registry/preset gates at root paths.

See [packaged CSP and native-host evidence](<../engineering/evidence/E1-04/worker-strict-csp-packaged.json>) and [original exact Worker exception](<../../tmp/e1-04-strict-worker-diagnostic/run-instrumented-v2/dynamic.json#L63-L80>). This is evidence for the plugin Worker under that tested policy, not for stock SiYuan's whole-app strict policy (the native host has its own CJS loader), and not for reverse-proxy prefix support.

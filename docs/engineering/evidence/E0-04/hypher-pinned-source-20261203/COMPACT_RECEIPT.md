# OBL-15 / task-47 — hypher Slovak pattern source receipt

Status: **SUCCESS** (exact upstream source bytes obtained and verified)

- Source input (passive data, never interpreted/executed): `hyph-sk.tex` (UTF-8 text)
- Upstream URL (exact, single HTTPS read):
  `https://raw.githubusercontent.com/typst/hypher/6b40344866f2d7b2e156db93e91cf105cb75f7a2/patterns/hyph-sk.tex`
- Repository / commit pinned: `https://github.com/typst/hypher` @ `6b40344866f2d7b2e156db93e91cf105cb75f7a2`
- Provenance record: `docs/licenses/CORRESPONDING_SOURCE.md:48`
- Fetched at: 2026-12-03T16:35:38+08:00 (HTTP `date: Thu, 03 Dec 2026 08:35:38 GMT`)

## Verification (both required checks exact)

| Check | Required | Observed | Result |
|---|---|---|---|
| Size | 20919 bytes | 20919 bytes | MATCH |
| SHA-256 | `a3d18dada329f0893c55d56b456877472234304ce9c63480325dfe9ce211e257` | `a3d18dada329f0893c55d56b456877472234304ce9c63480325dfe9ce211e257` | MATCH |

## Transfer evidence

- HTTP: `HTTP/2 200`, `content-length: 20919`, `content-type: text/plain; charset=utf-8`
- `num_redirects=0`; effective URL identical to requested URL
- TLS enforced (`--proto '=https'`, `--tlsv1.2`); no mirrors, no TLS bypass, no retry
- `curl_exit=0`

## License head (verbatim excerpt of upstream file header)

```
% title: Hyphenation patterns for Slovak
% copyright: Copyright (C) 1992 Jana Chlebíková
% notice: This file is part of the hyph-utf8 package.
%     See http://www.hyphenation.org/tex for more information.
% version: 2.0 1992-04-24
% language:
%     name: Slovak
%     tag: sk
% authors:
%   -
%     name: Jana Chlebíková
%     affiliation: Department of Informatics Education, Comenius University, 842 15 Bratislava, Slovakia 
%     contact: chlebikj (at) dcs.fmph.uniba.sk
% licence:
%     name: GPL
%     version: 2
%     or_later: true
%     url: http://www.gnu.org/licenses/gpl.html
% hyphenmins:
%     typesetting:
%         left: 2
%         right: 3
```

Full 30-line header saved as `hyph-sk.license-head.txt`.

## Files in this scratch dir only

- `hyph-sk.tex` — 20919 bytes, exact upstream bytes
- `hyph-sk.headers.txt` — raw response headers
- `hyph-sk.license-head.txt` — first 30 lines (license/copyright head)
- `hyph-sk.sha256.txt` — `sha256sum` output
- `COMPACT_RECEIPT.md` — this receipt

## Scope notes

No writes outside `tmp/obl15-hypher-source-20261203/`. No changes to `public/licenses/`,
provenance, or release artifacts. No extraction, assembly, publishing, tooling installs,
credential access, actual notes, old migration, frozen trees, `.workbuddy/`, or children.
This receipt does not claim restored historical supplement or legal closure.

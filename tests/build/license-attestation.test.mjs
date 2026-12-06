import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const repositoryFile = (path) => new URL(`../../${path}`, import.meta.url);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("seahash upstream MIT text matches its recorded provenance", async () => {
  const bytes = await readFile(repositoryFile("public/licenses/wasm-third-party/supplemental/seahash-4.1.0-LICENSE"));
  const source = JSON.parse(await readFile(repositoryFile("public/licenses/wasm-third-party/supplemental/SOURCE.json"), "utf8"));
  const entry = source.unresolved.find((item) => item.crate === "seahash");
  assert.ok(entry, "seahash entry is recorded");
  assert.equal(bytes.length, entry.upstreamText.bytes);
  assert.equal(sha256(bytes), entry.upstreamText.sha256);
  assert.equal(entry.upstreamText.originCommit.id, "3088c5c912b70b586d27bf553fbe964e025a2c89");
  assert.equal(entry.upstreamText.originCommit.parent, "94b632aeac099031c373599313d5b5f0acbbaec0");
  const text = bytes.toString("utf8");
  assert.equal(text.includes("\r"), false);
  assert.match(text, /^Permission is hereby granted, free of charge/);
  assert.doesNotMatch(text, /^Copyright/m, "no copyright line is invented");
});

test("release candidate points to version-locked upstream sources for all bundled MPL crates", async () => {
  const notices = await readFile(repositoryFile("public/licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt"), "utf8");
  const notes = await readFile(repositoryFile("RELEASE_NOTES.md"), "utf8");
  const locked = [...notices.matchAll(/^==== ([a-z0-9_-]+) ([^ ]+) \(MPL-2\.0\) ====$/gm)]
    .map(([, name, version]) => [name, version]);
  const advertised = [...notes.matchAll(/^\| `([a-z0-9_-]+)` ([^ |]+) \| \[Crates\.io source\]\(([^)]+)\) \|$/gm)]
    .map(([, name, version, url]) => {
      assert.equal(url, `https://crates.io/api/v1/crates/${name}/${version}/download`);
      return [name, version];
    });
  assert.equal(locked.length, 5);
  assert.deepEqual(advertised.sort(), locked.sort());
  assert.match(notes, /verified public download for that bundle is required before publishing/);
});

test("CSL attribution covers every embedded style and locale", async () => {
  const source = JSON.parse(await readFile(repositoryFile("public/licenses/wasm-third-party/csl-attribution/SOURCE.json"), "utf8"));
  const attribution = await readFile(repositoryFile("public/licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md"), "utf8");
  const text = JSON.stringify(source);
  assert.match(text, /hayagriva/);
  const styles = source.entries;
  const locales = source.locales;
  assert.ok(Array.isArray(styles) && Array.isArray(locales), "styles and locales are listed");
  assert.equal(styles.length, 81);
  assert.equal(locales.length, 56);
  assert.deepEqual([source.counts.styles, source.counts.locales, source.counts.total], [81, 56, 137]);
  for (const style of styles) {
    assert.equal(typeof style.title, "string");
    assert.ok(attribution.includes(style.title), `attribution lists ${style.title}`);
  }
  for (const locale of locales) {
    assert.ok(attribution.includes(locale.lang), `attribution lists ${locale.lang}`);
  }
});

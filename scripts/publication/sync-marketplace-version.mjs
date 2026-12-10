#!/usr/bin/env node
// Keep the human-facing bazaar preparation declaration in sync with package.json.
// The bazaar itself has no version list entry: Stage reads plugin.json from the
// Latest Release. MARKETPLACE.md is our checked-in declaration of which version
// is being prepared for the bazaar, so it must not drift behind a release.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const packagePath = new URL("package.json", root);
const marketplacePath = new URL("MARKETPLACE.md", root);
const version = JSON.parse(readFileSync(packagePath, "utf8")).version;
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`invalid package version: ${version}`);
  process.exit(2);
}
const before = readFileSync(marketplacePath, "utf8");
const candidateRow = /^(\| 候选版本 \| `)([^`\r\n]+)(`)/gm;
const tagRow = /^(\| 发布 tag \| `v)([^`\r\n]+)(`)/gm;
const candidates = [...before.matchAll(candidateRow)];
const tags = [...before.matchAll(tagRow)];
if (candidates.length !== 1 || tags.length !== 1) {
  console.error("MARKETPLACE.md must have exactly one candidate version and one release tag row");
  process.exit(2);
}
const previous = candidates[0][2];
// Historical references and links are not declarations of the current candidate.
const replaceVersion = (_match, prefix, _oldVersion, suffix) => `${prefix}${version}${suffix}`;
const next = before.replace(candidateRow, replaceVersion).replace(tagRow, replaceVersion);
const check = process.argv.includes("--check");
if (next === before) {
  console.log(`MARKETPLACE.md already declares ${version}`);
  process.exit(0);
}
if (check) {
  console.error(`MARKETPLACE.md declares ${previous}, expected ${version}; run node scripts/publication/sync-marketplace-version.mjs`);
  process.exit(1);
}
writeFileSync(marketplacePath, next);
console.log(`MARKETPLACE.md: ${previous} -> ${version}`);

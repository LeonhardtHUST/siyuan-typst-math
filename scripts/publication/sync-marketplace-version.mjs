#!/usr/bin/env node
// Keep the human-facing bazaar preparation declaration in sync with package.json.
// The bazaar itself has no version list entry: Stage reads plugin.json from the
// Latest Release. MARKETPLACE.md is our checked-in declaration of which version
// is being prepared for the bazaar, so it must not drift behind a release.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../", import.meta.url);
const packagePath = new URL("package.json", root);
const marketplacePath = new URL("MARKETPLACE.md", root);
const version = JSON.parse(readFileSync(packagePath, "utf8")).version;
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`invalid package version: ${version}`);
  process.exit(2);
}
const before = readFileSync(marketplacePath, "utf8");
const candidate = /候选版本\s*\|\s*`([^`]+)`/.exec(before);
if (candidate === null) {
  console.error("MARKETPLACE.md is missing the candidate version row");
  process.exit(2);
}
const previous = candidate[1];
let next = before;
if (previous !== version) {
  next = next.split(`v${previous}`).join(`v${version}`).split(previous).join(version);
  next = next.replace(/## GitHub Release 与 npm 发布（[^）]+）/g, `## GitHub Release 与 npm 发布（${version}）`);
}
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

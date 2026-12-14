import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("engineering notes and receipts omit remote login coordinates", () => {
  const root = fileURLToPath(new URL("../../docs/engineering/", import.meta.url));
  const login = /\b(?:ssh\s+(?:-p\s+\d+\s+)?[\w.-]+@[\w.-]+|[\w.-]+@[\w.-]+:\d{1,5})\b/i;
  const privateEndpoint = /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}:\d{1,5}\b/;
  const matches = [];
  for (const file of readdirSync(root, { recursive: true })) {
    if (!/\.(?:json|md|txt|log|ya?ml)$/i.test(file)) continue;
    const text = readFileSync(join(root, file), "utf8");
    if (login.test(text) || privateEndpoint.test(text)) matches.push(file);
  }
  // CI should identify files without repeating the sensitive values.
  assert.deepEqual(matches, []);
});

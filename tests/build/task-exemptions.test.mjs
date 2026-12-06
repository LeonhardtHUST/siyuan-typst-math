import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Exemptions are decisions, not completions. The policy must keep arithmetic that
// closes the required set, and every exemption must carry a category, a reason and
// the condition that would unblock it. The document and the policy must agree.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const policy = JSON.parse(readFileSync(join(repositoryRoot, 'docs', 'engineering', 'PUBLICATION_POLICY.json'), 'utf8'));
const doc = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'TASK-EXEMPTIONS.md'), 'utf8');

test('signed plus exempted covers the required set, and the counts agree', () => {
  assert.equal(policy.acceptedTasks + policy.exemptedTasks, policy.requiredTasks);
  assert.equal(policy.exemptedTasks, Object.keys(policy.taskExemptions).length);
});

test('every exemption is categorised, reasoned and unblockable', () => {
  for (const [id, entry] of Object.entries(policy.taskExemptions)) {
    assert.ok(policy.exemptionCategories[entry.category], `${id} has an unknown category`);
    assert.ok(entry.reason.length > 10, `${id} needs a real reason`);
    assert.ok(entry.unblockedBy.length > 3, `${id} needs an unlock condition`);
  }
});

test('the document lists every exemption the policy records', () => {
  for (const id of Object.keys(policy.taskExemptions)) {
    assert.equal(doc.includes(`| ${id} |`), true, `TASK-EXEMPTIONS.md is missing ${id}`);
  }
  assert.match(doc, /豁免\*\*不是完成\*\*/);
});

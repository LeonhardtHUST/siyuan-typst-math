import test from 'node:test';
import assert from 'node:assert/strict';
import { codeLines, hasCode, indexOfCode } from './source-assertions.mjs';

test('a commented-out line does not satisfy a code assertion', () => {
  const source = 'const live = 1;\n// const gone = 2;\n/* const alsoGone = 3; */\n * const blockComment = 4;';
  assert.equal(hasCode(source, 'const live = 1;'), true);
  assert.equal(hasCode(source, 'const gone = 2;'), false);
  assert.equal(hasCode(source, 'const alsoGone = 3;'), false);
  assert.equal(hasCode(source, 'const blockComment = 4;'), false);
  assert.equal(indexOfCode(source, 'const gone = 2;'), -1);
});

test('yaml comments are ignored but content lines are kept', () => {
  const yaml = 'name: release\n# run: echo hi\njobs:\n  publish:\n    steps:\n      - run: echo ok';
  assert.equal(hasCode(yaml, 'run: echo hi', 'yaml'), false);
  assert.equal(hasCode(yaml, 'name: release', 'yaml'), true);
});

test('comment lines are dropped while the relative order of real code is kept', () => {
  const source = 'first\n// second\nthird';
  assert.deepEqual(codeLines(source), ['first', 'third']);
  // Ordering comparisons still work: the live snippet after a commented twin wins.
  const mixed = '// doThing()\nconst x = 1;\ndoThing()';
  assert.equal(indexOfCode(mixed, 'doThing()') > indexOfCode(mixed, 'const x = 1;'), true);
});

test('an inline trailing comment does not satisfy an assertion', () => {
  // Found by mutation testing: the first version only dropped whole-line comments.
  assert.equal(hasCode('svg = numbered.svg; // width = numbered.viewBox.width;', 'width = numbered.viewBox.width'), false);
  assert.equal(hasCode('a(); /* b() */ c();', 'b()'), false);
  assert.equal(hasCode('width = numbered.viewBox.width;', 'width = numbered.viewBox.width'), true);
});

test('comment markers inside string literals are not treated as comments', () => {
  const source = 'const url = "https://example.test//path"; const kept = 1;';
  assert.equal(hasCode(source, 'const kept = 1;'), true);
  assert.equal(hasCode(source, 'https://example.test//path'), true);
});

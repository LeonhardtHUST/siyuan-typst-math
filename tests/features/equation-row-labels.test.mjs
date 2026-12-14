import assert from 'node:assert/strict';
import test from 'node:test';
import { parseEquationRows, equationRowCount, equationRowRanges } from '../../src/features/equation-reference/row-labels.ts';

test('top-level Typst breaks identify logical rows independently of physical line breaks', () => {
  const source = 'x &= 1 /* <eq:first> */  \\\r\n y &= 2 \\ /* <eq:second> */\n z &=\n 3 /*\n <eq:last-3>\n*/';
  assert.equal(equationRowCount(source), 3);
  assert.deepEqual(parseEquationRows(source), [
    {line:0,label:'eq:first'}, {line:1,label:'eq:second'}, {line:2,label:'eq:last-3'},
  ]);
  const ranges = equationRowRanges(source);
  assert.deepEqual(ranges.map(r => source.slice(r.start, r.end).trim()), ['x &= 1', 'y &= 2', 'z &=\n 3']);
  assert.deepEqual(ranges.map(r => source.slice(r.markerStart, r.markerEnd)),
    ['/* <eq:first> */', '/* <eq:second> */', '/*\n <eq:last-3>\n*/']);
});

test('ignore quoted, escaped, nested, malformed and nonterminal markers', () => {
  const source = String.raw`a "x \" \\ /* <eq:quoted> */" + mat(x \ y /* <eq:inner> */)
    /* /* <eq:nested> */ \ */ + b /* <eq:middle> */ + c \\ // text <eq:comment>
    \ d /* <eq:BIG> */ \ e /* <eq:ok> */ \ f /* <eq:broken>`;
  assert.equal(equationRowCount(source), 4);
  assert.deepEqual(parseEquationRows(source), [{line:2,label:'eq:ok'}]);
  assert.deepEqual(parseEquationRows('/* <eq:empty> */'), []);
  assert.deepEqual(parseEquationRows('`x \\ /* <eq:raw> */`'), []);
  assert.deepEqual(parseEquationRows('x // <eq:long' + 'x'.repeat(65) + '>'), []);
});

test('insertion offsets preserve wrappers, trailing whitespace and existing comments', () => {
  const source = '\\t{ 𝑥 + y  // unrelated\n \\ z /* <eq:end> */ }';
  const [first, second] = equationRowRanges(source);
  assert.equal(source.slice(first.start, first.end), ' 𝑥 + y');
  assert.equal(source.slice(second.start, second.end), ' z');
  assert.equal(source.slice(second.markerStart, second.markerEnd), '/* <eq:end> */');
  assert.deepEqual(parseEquationRows(source), [{line:1,label:'eq:end'}]);
  const added = source.slice(0, first.end) + ' /* <eq:new> */' + source.slice(first.end);
  assert.deepEqual(parseEquationRows(added), [{line:0,label:'eq:new'}, {line:1,label:'eq:end'}]);
  assert.deepEqual(equationRowRanges('x   \\ y'), [{start:0,end:1}, {start:5,end:7}]);
});

test('styles are optional, validated tokens scoped to one marker', () => {
  const source = 'x /* <eq:x> roman */ \\ y /* <eq:y> */ \\ z /* <eq:z> roman-upper */';
  assert.deepEqual(parseEquationRows(source), [
    {line:0,label:'eq:x',style:'roman'}, {line:1,label:'eq:y'}, {line:2,label:'eq:z',style:'roman-upper'},
  ]);
  for (const invalid of ['other', 'roman decimal', 'Roman']) {
    assert.deepEqual(parseEquationRows('x /* <eq:x> ' + invalid + ' */'), []);
  }
});

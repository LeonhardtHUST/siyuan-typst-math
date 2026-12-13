import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEquationOutline } from '../../src/features/equation-reference/outline.ts';
import { affectsDocumentNumbers, reconcileEquationView } from '../../src/features/equation-reference/session.ts';

const id = n => '20261213010101-' + String(n).padStart(7, '0');
const doc = id(99);
const heading = n => ({ kind:'heading', blockId:id(n), level:1 });
const formula = n => ({ kind:'equation', blockId:id(n), label:'eq:f'+n, style:'section' });
const index = (...events) => buildEquationOutline(events, doc);
const reference = n => ({kind:'reference', blockId:id(8), label:'eq:f'+n});

test('visible events are only a window, never a basis for numbering', () => {
  const saved = index(heading(1),formula(2),heading(3),formula(4),formula(5),reference(4));
  for (const view of [index(formula(5)), index(heading(3),formula(5)), index(heading(1),formula(5))]) {
    const result = reconcileEquationView(saved, view, doc);
    assert.equal(result.targets.at(-1).number, '2.2');
  }
  const changed = reconcileEquationView(saved,index(reference(2)),doc);
  assert.equal(changed.references[0].target.number,'1.1');
  assert.equal(saved.references[0].target.number,'2.1');
  const duplicate = index(formula(2),{...formula(3),label:'eq:f2'});
  assert.equal(reconcileEquationView(duplicate,index(formula(2),reference(2)),doc).references[0].resolution,'conflict');
});

test('unconfirmed structure, label changes or ambiguous identities suppress numbers', () => {
  const saved = index(heading(1),formula(2),formula(3));
  for (const live of [
    index(formula(3),formula(2)), index(formula(4)), index({...formula(2),style:'roman'}),
    index({...heading(1),level:2}), index({...formula(2),label:'eq:renamed'}),
    index(formula(2),formula(2)),
  ]) assert.equal(reconcileEquationView(saved,live,doc),null);
});

test('a transaction without a numbering change does not invalidate the document', () => {
  const saved = index(heading(1),formula(2));
  const changes = (action, data, n=2) => affectsDocumentNumbers([{doOperations:[{action,id:id(n),data}]}],saved);
  assert.equal(changes('foldHeading'),false);
  assert.equal(changes('unfoldHeading'),false);
  assert.equal(changes('updateAttrs',{old:{fold:'1'},new:{}}),false);
  assert.equal(changes('updateAttrs',{old:{},new:{'custom-typst-equation-style':'decimal'}}),true);
  assert.equal(changes('update','<div data-type="NodeParagraph">text</div>',5),false);
  assert.equal(changes('update','<div data-type="NodeHeading" data-subtype="h1" data-node-id="'+id(1)+'">new heading text</div>',1),false);
  assert.equal(changes('update','<div data-type="NodeMathBlock" data-node-id="'+id(2)+'" custom-typst-equation-label="eq:f2" data-content="new"></div>'),false);
  assert.equal(changes('update','<div data-type="NodeParagraph">text</div>',1),true);
  assert.equal(changes('insert','<div data-type="NodeHeading"></div>',5),true);
  assert.equal(changes('delete'),true);
  assert.equal(changes('move'),true);
});

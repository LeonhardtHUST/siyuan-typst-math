import assert from 'node:assert/strict';
import test from 'node:test';
import {expandSnippet} from '../../src/features/snippets/snippets.ts';
import {activeDraftSlot,draftSlotContains,insertDraftSnippet,moveDraftSnippet,rebaseDraftSnippet} from '../../src/features/snippets/draft-session.ts';

const selected = ({from,to}, text) => text.slice(from,to);

test('tracks UTF-16 offsets including CJK/emoji edits with unchanged outside context', () => {
  const original = '🧪 +  + z';
  const inserted = insertDraftSnippet(original,5,5,expandSnippet('mat','typst',{rows:3,cols:3}),null);
  assert.equal(inserted.text,'🧪 + mat(11, 12, 13; 21, 22, 23; 31, 32, 33) + z');
  const {session,from,to} = inserted.selection;
  assert.equal(selected(inserted.selection,inserted.text),'11');
  assert.ok(draftSlotContains(session,inserted.text,from,to));
  const edited = inserted.text.slice(0,from)+'"漢🧪"'+inserted.text.slice(to);
  const rebased = rebaseDraftSnippet(session,edited);
  assert.equal(selected(activeDraftSlot(rebased),edited),'"漢🧪"');
  assert.equal(selected(moveDraftSnippet(rebased,1),edited),'12');
  assert.equal(rebaseDraftSnippet(rebased,edited.replace(' + z',' + w')),null);
});

test('nested placeholders rebase parent and leave both frames without wrapping', () => {
  const initial = insertDraftSnippet('',0,0,expandSnippet('mat','typst',{rows:1,cols:2}),null);
  const outer = initial.selection;
  const nested = insertDraftSnippet(initial.text,outer.from,outer.to,expandSnippet('vector','typst'),outer.session);
  const t = nested.text;
  assert.equal(t,'mat(vec(x, y, z), 12)');
  let step = nested.selection;
  assert.equal(selected(step,t),'x');
  for (const s of ['y','z','12']) { step=moveDraftSnippet(step.session,1); assert.equal(selected(step,t),s); }
  assert.deepEqual(moveDraftSnippet(step.session,1),{session:null,from:t.length,to:t.length});
  assert.equal(moveDraftSnippet(outer.session,-1),null);
});

test('malformed or unbounded nesting does not alter the previous range state', () => {
  assert.equal(insertDraftSnippet('',0,2,expandSnippet('vector','typst'),null),null);
  assert.equal(insertDraftSnippet('',0,0,{text:'xy',placeholders:[{from:0,to:2,label:'x'},{from:1,to:2,label:'y'}]},null),null);
  const expansion=expandSnippet('vector','typst');
  let text='',from=0,to=0,session=null;
  for (let i=0;i<8;i++) ({text,selection:{from,to,session}}=insertDraftSnippet(text,from,to,expansion,session));
  assert.equal(session.frames.length,8);
  assert.equal(insertDraftSnippet(text,from,to,expansion,session),null);
  assert.equal(selected({from,to},text),'x');
});

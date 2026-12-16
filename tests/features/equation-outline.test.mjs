import test from 'node:test';
import assert from 'node:assert/strict';
import {equationBlockEvents,parseInlineEquationAnchor,formatEquationNumber,buildEquationOutline,readLoadedEquationOutline,equationLabelAttribute,equationRefAttribute,parseEquationReference} from '../../src/features/equation-reference/outline.ts';
import {resolveRelatedEquations} from '../../src/features/equation-reference/related.ts';
const id=n=>`20261202200000-${String(n).padStart(7,'0')}`;
const h=(i,level)=>({blockId:id(i),kind:'heading',level});
const e=(i,label)=>({blockId:id(i),kind:'equation',label});
const r=(i,label)=>({blockId:id(i),kind:'reference',label});

test('chapter reorder renumbers while exact label and stable block backlinks persist',()=>{
  const alpha=[h(1,1),e(2,'eq:dft'),h(3,3),e(4,'eq:detail')];
  const beta=[h(5,1),e(6,'eq:sample'),r(7,'eq:dft'),r(8,'eq:detail')];
  const first=buildEquationOutline([...alpha,...beta]);
  assert.equal(first.ok,true);
  assert.deepEqual(first.targets.map(x=>x.number),['1.1','1.1.1','2.1']);
  assert.equal(first.references[0].target.number,'1.1');
  assert.equal(first.backlinks.get(id(2))[0].blockId,id(7));
  const reorder=buildEquationOutline([...beta,...alpha]);
  assert.equal(reorder.ok,true);
  assert.deepEqual(reorder.targets.map(x=>x.number),['1.1','2.1','2.1.1']);
  assert.equal(reorder.references[0].target.blockId,id(2));
  assert.equal(reorder.references[0].target.number,'2.1');
});

test('duplicates, missing labels and invalid labels cannot produce backlinks',()=>{
  const actual=buildEquationOutline([e(1,'eq:dft'),e(2,'eq:dft'),e(3,'eq:UPPER'),r(4,'eq:dft'),r(5,'eq:missing'),r(6,'https://example.test')]);
  assert.equal(actual.ok,true);
  assert.deepEqual(actual.targets.map(x=>x.state),['conflict','conflict']);
  assert.deepEqual(actual.references.map(x=>x.resolution),['conflict','missing']);
  assert.ok(actual.references.every(x=>x.target===undefined));
  assert.deepEqual(actual.invalid.map(x=>x.blockId),[id(3),id(6)]);
  assert.equal(actual.backlinks.size,0);
  assert.deepEqual(buildEquationOutline([e(1,'eq:a'),e(1,'eq:b')]),{ok:false,reason:'ambiguous-block'});
  assert.deepEqual(buildEquationOutline([h(1,0)]),{ok:false,reason:'invalid-heading'});
  assert.deepEqual(buildEquationOutline(Array.from({length:4097},(_,i)=>r(i,'eq:a'))),{ok:false,reason:'over-budget'});
});

test('explicit cross-document checks resolve exact labels, observe reciprocal links, and never walk transitive targets', async()=>{
  const a=id(80),b=id(81),c=id(82),d=id(83);
  assert.deepEqual(parseEquationReference(`${b}#eq:dft`),{documentId:b,label:'eq:dft'});
  for(const x of [`${b}#eq:dft#more`,'../x#eq:dft','https://example.test#eq:dft',`${b}#EQ:dft`])assert.equal(parseEquationReference(x),null);
  const local=buildEquationOutline([h(1,1),e(2,'eq:local'),e(3,'eq:dft'),r(4,`${b}#eq:dft`),r(5,`${b}#eq:dup`),r(6,`${b}#eq:absent`),r(7,`${c}#eq:local`),r(8,`${a}#eq:local`)],a);
  assert.equal(local.references[4].target.blockId,id(2),'explicit self reference is not a remote read');
  assert.equal(local.references[0].target,undefined,'same-named local label is never a fallback');
  const remote=buildEquationOutline([h(11,1),e(12,'eq:dft'),e(13,'eq:dup'),e(14,'eq:dup'),r(15,`${a}#eq:local`),r(16,`${d}#eq:transitive`)],b);
  const checked=[];
  const read=async doc=>{checked.push(doc);if(doc===b)return remote;if(doc===c)throw Error('unavailable');assert.fail('read outside scope');};
  const result=await resolveRelatedEquations(a,local,read,new AbortController().signal);
  assert.deepEqual(checked,[b,c]);assert.equal(result.unavailable,1);assert.deepEqual([...result.outgoing.keys()],[id(4),id(5),id(6),id(7)]);
  assert.equal(result.outgoing.get(id(4)).target.blockId,id(12));assert.equal(result.outgoing.get(id(4)).target.number,'1.1');
  assert.equal(result.outgoing.get(id(5)).state,'conflict');assert.equal(result.outgoing.get(id(6)).state,'missing');assert.equal(result.outgoing.get(id(7)).state,'unavailable');
  assert.deepEqual(result.incoming.get(id(2)).map(x=>[x.documentId,x.source.blockId]),[[b,id(15)]]);
});

test('more than eight direct documents are read once and cancellation prevents reads',async()=>{
  const a=id(80),signal=new AbortController();
  const rows=Array.from({length:9},(_,i)=>r(i+1,`${id(90+i)}#eq:target`));
  const read=()=>assert.fail('must not read related content');
  const result=await resolveRelatedEquations(a,buildEquationOutline(rows,a),async()=>null,signal.signal);
  assert.equal(result.documents,9);
  assert.equal(result.unavailable,9);
  signal.abort();await assert.rejects(resolveRelatedEquations(a,buildEquationOutline(rows.slice(0,1),a),read,signal.signal),{name:'AbortError'});
});

test('loaded outline excludes non-formula labels and projected views; native block refs are only host content',()=>{
  const root={},foreign={};
  const node=(attrs,scope=root)=>({getAttribute:k=>attrs[k]??null,closest:()=>scope});
  const included=[node({'data-type':'NodeHeading','data-node-id':id(1),'data-subtype':'h2'}),
    node({'data-type':'NodeMathBlock','data-node-id':id(2),[equationLabelAttribute]:'eq:dft'}),
    node({'data-type':'NodeParagraph','data-node-id':id(3),[equationRefAttribute]:'eq:dft','data-id':id(99)}),
    node({'data-type':'NodeParagraph','data-node-id':id(4),[equationLabelAttribute]:'eq:dft'})];
  const hidden=node({'data-type':'NodeMathBlock','data-node-id':id(5),[equationLabelAttribute]:'eq:dft'});
  const other=node({'data-type':'NodeMathBlock','data-node-id':id(6),[equationLabelAttribute]:'eq:dft'},foreign);
  root.querySelectorAll=()=>[...included,hidden,other];
  const actual=readLoadedEquationOutline(root,n=>n!==hidden);
  assert.equal(actual.ok,true);
  assert.deepEqual(actual.targets.map(x=>[x.blockId,x.state]),[[id(2),'unique']]);
  assert.equal(actual.references[0].target.blockId,id(2));
  assert.equal(included[2].getAttribute('data-id'),id(99));
});

test('mixed series count independently and cannot collide with native or sibling numbers', () => {
  const styled = (i, style) => ({...e(i, 'eq:f' + i), style});
  const events = [styled(1,'chapter'), styled(2,'section'), h(3,1), styled(4,'chapter'), styled(5,'section'),
    styled(6,'decimal'), h(7,2), styled(8,'section'), styled(9,'chapter'), h(10,1), styled(11,'chapter'),
    styled(12,'decimal'), r(13,'eq:f11')];
  for (let i=0;i<27;i++) events.push(styled(14+i,'alphabetic'),styled(41+i,'roman'));
  const outline = buildEquationOutline(events);
  const numbers = outline.targets.map(row => formatEquationNumber(row.number));
  assert.deepEqual(numbers.slice(0,11), ['(0-1)','(0.1)','(1-1)','(1.1)','(1)','(1.1.1)',
    '(1-2)','(2-1)','(2)','(A)','(ⅰ)']);
  assert.equal(numbers.at(-2), '(AA)');
  assert.equal(numbers.at(-1), '(ⅹⅹⅴⅰⅰ)');
  assert.equal(new Set(numbers).size,numbers.length);
  assert.equal(outline.references[0].target.blockId,id(11));
  assert.equal(outline.references[0].target.number,'C2.1');
});

test('Unicode numeral series count independently and remain distinct at range boundaries', () => {
  const numbers = style => buildEquationOutline(Array.from({length: 51}, (_, i) =>
    ({...e(i, 'eq:n' + i), style}))).targets.map(row => formatEquationNumber(row.number));
  const lower = numbers('roman'), upper = numbers('roman-upper'), circles = numbers('circled');
  assert.deepEqual(lower.slice(0, 4), ['(ⅰ)', '(ⅱ)', '(ⅲ)', '(ⅳ)']);
  assert.deepEqual(upper.slice(0, 4), ['(Ⅰ)', '(Ⅱ)', '(Ⅲ)', '(Ⅳ)']);
  assert.deepEqual(upper.slice(11, 14), ['(Ⅻ)', '(ⅩⅠⅠⅠ)', '(ⅩⅣ)']);
  assert.equal(lower[48], '(ⅹⅼⅸ)');
  assert.deepEqual([1, 2, 3, 20, 21, 35, 36, 50, 51].map(n => circles[n - 1]),
    ['①', '②', '③', '⑳', '㉑', '㉟', '㊱', '㊿', '〔51〕']);
  assert.equal(new Set([...lower, ...upper, ...circles]).size, 153);
  assert.ok([...upper, ...lower].every(text => !/[a-z]/i.test(text)));
});

test('continuous numbering ignores headings and section numbers follow the full hierarchy', () => {
  const styled = (n, style) => ({...e(n,'eq:n'+n), style});
  const result = buildEquationOutline([h(1,1), styled(2,'decimal'), styled(3,'section'), styled(4,'section'),
    h(5,2), h(6,2), styled(7,'section'), styled(8,'section'), styled(9,'section'), styled(10,'decimal')]);
  assert.deepEqual(result.targets.map(row=>formatEquationNumber(row.number)),
    ['(1)', '(1.1)', '(1.2)', '(1.2.1)', '(1.2.2)', '(1.2.3)', '(2)']);
});

test('uppercase Roman and letter I remain visually distinct in a mixed outline', () => {
  const result = buildEquationOutline([{...e(0,'eq:first'), style:'roman-upper'},
    ...Array.from({length:9}, (_,i)=>({...e(i+1,'eq:l'+i),style:'alphabetic'}))]);
  assert.equal(formatEquationNumber(result.targets[0].number), '(Ⅰ)');
  assert.equal(formatEquationNumber(result.targets[9].number), '〔I〕');
});

test('rows replace a block label, preserve logical gaps and resolve by label across blocks', () => {
  const root = {};
  const node = attrs => ({getAttribute:key=>attrs[key]??null,closest:()=>root});
  root.querySelectorAll = () => [
    node({'data-type':'NodeMathBlock','data-node-id':id(1),[equationLabelAttribute]:'eq:old',
      'data-content':'x /* &lt;eq:x&gt; */ \\ y \\ z /* <eq:z> */'}),
    node({'data-type':'NodeMathBlock','data-node-id':id(2),'data-content':'w /* <eq:w> */',
      'custom-typst-equation-style':'roman'}),
    node({'data-type':'NodeParagraph','data-node-id':id(3),[equationRefAttribute]:'eq:z'}),
  ];
  const result = readLoadedEquationOutline(root,()=>true);
  assert.deepEqual(result.targets.map(t=>[t.line,t.label,t.number]),[[0,'eq:x','N1'],[2,'eq:z','N2'],[0,'eq:w','ⅰ']]);
  assert.equal(result.references[0].target.line,2);
  assert.equal(result.backlinks.get(id(1))[0].target.label,'eq:z');
});

test('duplicate labels conflict across rows and block targets while ambiguous block identities fail closed', () => {
  const row = line => ({...e(1,'eq:x'),line});
  const duplicate = buildEquationOutline([row(0),row(2),e(2,'eq:x'),r(3,'eq:x')]);
  assert.deepEqual(duplicate.targets.map(t=>t.state),['conflict','conflict','conflict']);
  assert.equal(duplicate.references[0].resolution,'conflict');
  for (const events of [[row(0),row(0)],[row(2),row(1)],[row(-1)],[row(1.5)],[row(0),e(1,'eq:y')],
      [row(0),h(3,1),row(1)],[e(1,'eq:y'),row(0)]]) {
    assert.deepEqual(buildEquationOutline(events),{ok:false,reason:'ambiguous-block'});
  }
});

test('explicit row styles override the block series only on that row', () => {
  const source = 'x /* <eq:x> roman */ \\ y /* <eq:y> */ \\ z /* <eq:z> roman */';
  const result = buildEquationOutline(equationBlockEvents(id(1),source,'eq:ignored','alphabetic'));
  assert.deepEqual(result.targets.map(t=>t.number),['ⅰ','A','ⅱ']);
  assert.deepEqual(parseInlineEquationAnchor('eq:x'),{label:'eq:x',template:''});
  assert.deepEqual(parseInlineEquationAnchor('eq:y | 参见式 {number}'),{label:'eq:y',template:'参见式 {number}'});
  assert.deepEqual(parseInlineEquationAnchor('式'),{template:''});
  assert.deepEqual(parseInlineEquationAnchor('Eq. {value}'),{template:'Eq. {value}'});
  assert.equal(parseInlineEquationAnchor('eq:y | invalid'),null);
});

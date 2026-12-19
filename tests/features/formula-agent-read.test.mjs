import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormulaReadSession} from '../../src/features/agent-api/session.ts';
import {matchFormulaDiagnostics,summarizeFormulaCompileError} from '../../src/features/agent-api/diagnostics.ts';
import {indexFormulaSnapshot} from '../../src/features/formula-index/index.ts';
import {buildEquationOutline} from '../../src/features/equation-reference/outline.ts';
const k=n=>`20261202000000-${String(n).padStart(7,'0')}`;
const a=k(100),b=k(101),empty=buildEquationOutline([]);
const row=(i,kind,source)=>({node:null,blockId:k(i),kind,source});
const request=(op,fields={},documentId=a)=>({version:1,documentId,op,...fields});

test('versioned Agent query is exact-scope, paginated and revocable',async()=>{
  const index=indexFormulaSnapshot(a,[row(1,'block','\\t{x+1}'),row(2,'inline','z'),row(2,'inline','w')]);
  const outline=buildEquationOutline([{blockId:k(1),kind:'equation',label:'eq:dft'},{blockId:k(2),kind:'reference',label:'eq:dft'}]);
  let active=true;
  const first=await createFormulaReadSession(index,outline,()=>active);
  const second=await createFormulaReadSession(index,outline,()=>true);
  const caps=first.request(request('capabilities'));assert.equal(caps.readOnly,true);assert.deepEqual(caps.operations,['capabilities','search','inspect','suggest-conversion']);
  for(const bad of [request('write'),request('search',{query:'' ,path:'/data/secret'}),{...request('capabilities'),version:2},request('search',{query:'',limit:0})])assert.equal(first.request(bad).error,'invalid-request');
  let getterCalls=0;
  const accessor={version:1,documentId:a,op:'search',get query(){getterCalls++;return '';}};
  const rejected=first.request(accessor);
  assert.equal(getterCalls,0,'request validation must not execute accessors');
  assert.equal(rejected.error,'invalid-request');
  assert.equal(first.request(request('search',{query:''},b)).error,'scope-denied');
  const page1=first.request(request('search',{query:'',limit:1}));
  assert.equal(page1.rows[0].syntax.status,'clean');
  assert.ok(Object.isFrozen(page1.rows[0].syntax.issues));
  assert.ok(page1.nextCursor);assert.equal(page1.rows[0].engine,'typst-explicit');assert.deepEqual(page1.rows[0].diagnostics,{status:'not-captured'});assert.equal(page1.rows[0].inlineLocator,null);
  assert.equal(second.request(request('search',{query:'',cursor:page1.nextCursor})).error,'cursor-expired');
  assert.equal(first.request(request('search',{query:'w',cursor:page1.nextCursor})).error,'cursor-expired');
  const page2=first.request(request('search',{query:'',cursor:page1.nextCursor}));
  assert.deepEqual(page2.rows.map(x=>x.inlineLocator?.slot),[0,1]);assert.equal(page2.nextCursor,null);
  assert.deepEqual(page2.rows[0].referencedBlocks,[{documentId:a,blockId:k(1),kind:'equation-reference'}]);
  const inspect=request('inspect',{blockId:k(2),slot:1,revision:page2.rows[1].revision});
  assert.equal(first.request(inspect).row.source,'w');
  assert.equal(first.request(inspect).row.syntax.reason,'unverified-engine');
  const stale=await createFormulaReadSession(indexFormulaSnapshot(a,[row(2,'inline','changed'),row(2,'inline','w')]),empty,()=>true);
  assert.equal(stale.request(inspect).error,'revision-mismatch');
  active=false;assert.equal(first.request(inspect).error,'revoked');
  second.close();assert.equal(second.request(request('capabilities')).error,'revoked');
});

const observeAdmission=(value,observe)=>new Proxy(value,{
  getOwnPropertyDescriptor(target,key){
    if(key==='op')observe();
    return Reflect.getOwnPropertyDescriptor(target,key);
  },
});
const revoked={version:1,ok:false,error:'revoked'};

test('closing or switching owner during admission revokes the request and its cursor lease',async()=>{
  const index=indexFormulaSnapshot(a,[row(1,'block','first'),row(2,'block','second')]);
  const start=request('search',{query:'',limit:1});
  for(const [retirement,admission] of [
    ['close',start],
    ['owner switch',start],
    ['owner switch before scope check',{...start,documentId:b}],
  ]){
    let active=true;
    const lease=await createFormulaReadSession(index,empty,()=>active);
    const page=lease.request(start);
    assert.equal(page.ok,true);
    assert.deepEqual(page.rows.map(({source})=>source),['first']);
    assert.ok(page.nextCursor);
    const resume={...start,cursor:page.nextCursor};
    assert.deepEqual(lease.request(resume).rows.map(({source})=>source),['second']);

    const observed=observeAdmission(admission,()=>{
      if(retirement==='close')lease.close();else active=false;
    });
    assert.deepEqual(lease.request(observed),revoked,retirement);
    active=true;
    assert.deepEqual(lease.request(resume),revoked,'restoring owner lifetime cannot revive a retired lease');
    const fresh=await createFormulaReadSession(index,empty,()=>true);
    assert.deepEqual(fresh.request(resume),{version:1,ok:false,error:'cursor-expired'});
  }
});

test('a close inside either authority check overrides its true result',async()=>{
  const index=indexFormulaSnapshot(a,[]);
  for(const closeOn of [1,2]){
    let checks=0,observations=0;
    const lease=await createFormulaReadSession(index,empty,()=>{
      if(++checks===closeOn)lease.close();
      return true;
    });
    const observed=observeAdmission(request('capabilities'),()=>{observations++;});
    assert.deepEqual(lease.request(observed),revoked);
    assert.equal(observations,closeOn-1,'initial revocation must skip parsing');
    assert.deepEqual(lease.request(null),revoked);
    assert.equal(checks,closeOn,'a closed lease does not consult its owner again');
  }
});

test('a parse error is invalid unless the lease has already closed',async()=>{
  const index=indexFormulaSnapshot(a,[]);
  const lease=await createFormulaReadSession(index,empty,()=>true);
  const malformed=observe=>observeAdmission(request('capabilities'),()=>{
    observe();
    throw new Error('synthetic descriptor observation failure');
  });
  assert.deepEqual(lease.request(malformed(()=>{})),{version:1,ok:false,error:'invalid-request'});
  assert.equal(lease.request(request('capabilities')).ok,true);
  assert.deepEqual(lease.request(malformed(()=>lease.close())),revoked);
});

test('conversion proposal uses captured source, exact revision and explicit direction, never grants write authority',async()=>{
  const source=' \\frac{1}{2} ',raw='\\traw{#let value = 1}',typst='\\t{frac(1, 2)}';
  const make=rows=>createFormulaReadSession(indexFormulaSnapshot(a,rows),empty,()=>true);
  const rows=[row(1,'block',source),row(2,'block',raw),row(3,'inline',typst),row(4,'inline','x'),row(4,'inline','x')];
  const lease=await make(rows);
  const saved=lease.request(request('search',{query:''})).rows;
  const req=(i,direction='latex-to-typst')=>request('suggest-conversion',{direction,blockId:saved[i].blockId,slot:saved[i].inlineLocator?.slot??0,revision:saved[i].revision});
  const converted=lease.request(req(0));assert.equal(converted.ok,true);assert.equal(converted.proposal.source,source);
  assert.equal(converted.proposal.target,typst);assert.equal(converted.proposal.status,'converted');assert.ok(converted.proposal.subsetIds.length);
  assert.equal(converted.proposal.writeAuthority,'none');assert.equal(converted.proposal.semanticEquivalence,'unverified');
  const refused=lease.request(req(1));assert.equal(refused.proposal.status,'refused');assert.equal(refused.proposal.target,raw);
  const reverse=lease.request(req(2,'typst-to-latex'));assert.equal(reverse.proposal.status,'converted');assert.equal(reverse.proposal.target,source.trim());
  assert.equal(lease.request(req(3)).error,'ambiguous');
  assert.equal(lease.request({...req(0),documentId:b}).error,'scope-denied');
  for(const bad of [{...req(0),source:'tamper'},{...req(0),direction:'implicit'},{...req(0),op:'confirm-conversion'}])assert.equal(lease.request(bad).error,'invalid-request');
  const updated=await make([row(1,'block','x+1')]);assert.equal(updated.request(req(0)).error,'revision-mismatch');
  lease.close();assert.equal(lease.request(req(0)).error,'revoked');
});

test('conversion proposal requires a refreshed inline address after saved slots swap',async()=>{
  const blockId=k(5),direction='latex-to-typst';
  const half={source:' \\frac{1}{2} ',target:'\\t{frac(1, 2)}'};
  const root={source:'\\sqrt{x}',target:'\\t{sqrt(x)}'};
  const original=[half,root],reordered=[root,half];
  const snapshot=(order,current=()=>true)=>{
    const owner={};
    const index=indexFormulaSnapshot(a,order.map(({source})=>({node:null,blockId,kind:'inline',source,owner})));
    assert.equal(index.ok,true);
    return createFormulaReadSession(index,empty,current);
  };
  const addresses=(session,order)=>{
    const result=session.request(request('search',{query:''}));
    assert.equal(result.ok,true);
    assert.deepEqual(result.rows.map(({source,inlineLocator})=>[source,inlineLocator?.slot]),
      order.map(({source},slot)=>[source,slot]));
    return result.rows.map(({documentId,blockId,inlineLocator,revision})=>
      request('suggest-conversion',{direction,blockId,slot:inlineLocator.slot,revision},documentId));
  };
  const assertProposal=(session,address,{source,target})=>{
    assert.partialDeepStrictEqual(session.request(address),{
      version:1,ok:true,op:'suggest-conversion',proposal:{
        documentId:a,blockId,display:'inline',inlineLocator:{slot:address.slot,ambiguous:false},revision:address.revision,
        direction,status:'converted',source,target,writeAuthority:'none',semanticEquivalence:'unverified',
      },
    });
  };

  let active=true;
  const before=await snapshot(original,()=>active);
  const oldAddresses=addresses(before,original);
  const recreated=await snapshot(original);
  const after=await snapshot(reordered);
  const newAddresses=addresses(after,reordered);
  const mismatch={version:1,ok:false,error:'revision-mismatch'};
  for(const [slot,formula] of original.entries()){
    const old=oldAddresses[slot],moved=newAddresses[1-slot];
    assert.deepEqual(after.request(old),mismatch,'old slot now selects the other formula');
    assert.deepEqual(after.request({...old,slot:moved.slot}),mismatch,'moving only the slot does not refresh the revision');
    assertProposal(after,moved,formula);
    assertProposal(recreated,old,formula); // Same content and order, independently recreated.
    assertProposal(before,old,formula); // Another snapshot does not change what this session captured.
    assert.deepEqual(before.request(moved),mismatch);
  }
  active=false;
  for(const address of oldAddresses) assert.deepEqual(before.request(address),{version:1,ok:false,error:'revoked'});
});

test('saved rows expose only bounded relative diagnostics for an exact loaded match',async()=>{
  const error={severity:'error',origin:'user',userRange:'1:1-1:5',message:'never emit /some/path or arbitrary compiler text'};
  const diagnostic=summarizeFormulaCompileError({status:'compile-error',errorCount:3,diagnostics:[error,error,
    {...error,userRange:'https://untrusted.example'}, {...error,origin:'template',userRange:'3:5-3:8'}]});
  assert.deepEqual(diagnostic,{status:'observed-compile-error',origin:'matching-loaded-formula',errorCount:3,userRanges:['1:1-1:5']});
  assert.equal(summarizeFormulaCompileError({status:'infrastructure-error',errorCount:1,diagnostics:[error]}),undefined);
  const makeRows=(tail)=>[row(1,'inline','bad'),row(1,'inline',tail),row(2,'inline','same'),row(2,'inline','same')];
  const saved=indexFormulaSnapshot(a,makeRows('untouched'));
  const stale=matchFormulaDiagnostics(saved,indexFormulaSnapshot(a,makeRows('different neighbor')),()=>assert.fail('cannot inspect changed owner or ambiguous formula'));
  assert.equal(stale.size,0);
  assert.equal(matchFormulaDiagnostics(saved,indexFormulaSnapshot(b,makeRows('untouched')),()=>diagnostic).size,0);
  const matched=matchFormulaDiagnostics(saved,indexFormulaSnapshot(a,makeRows('untouched')),(node,locator)=>node===null&&locator.source==='bad'?diagnostic:undefined);
  const lease=await createFormulaReadSession(saved,empty,()=>true,matched);
  const result=lease.request(request('search',{query:''}));
  assert.deepEqual(result.rows.map(x=>x.diagnostics),[diagnostic,...Array(3).fill({status:'not-captured'})]);
  assert.throws(()=>result.rows[0].diagnostics.userRanges.push('1:2-1:4'));
});

test('ambiguous and oversized rows cannot be inspected or silently skipped',async()=>{
  const index=indexFormulaSnapshot(a,[row(1,'inline','a'),row(1,'inline','a'),row(2,'block','x'.repeat(150_000))]);
  const lease=await createFormulaReadSession(index,empty,()=>true);
  const first=lease.request(request('search',{query:'a',limit:2}));assert.ok(first.rows[0].ambiguous);
  assert.equal(lease.request(request('inspect',{blockId:k(1),slot:0,revision:first.rows[0].revision})).error,'ambiguous');
  const big=lease.request(request('search',{query:'xxx'}));assert.equal(big.error,'response-budget');
});

test('search evicts the oldest cursor on issuance 129 even for identical queries',async()=>{
  const index=indexFormulaSnapshot(a,[row(1,'block','pair-first'),row(2,'block','pair-second')]);
  const lease=await createFormulaReadSession(index,empty,()=>true);
  const start=request('search',{query:'pair',limit:1});
  const issue=()=>{
    const page=lease.request(start);
    assert.equal(page.ok,true);
    assert.deepEqual(page.rows.map(x=>x.blockId),[k(1)]);
    assert.ok(page.nextCursor);
    return page.nextCursor;
  };
  const resume=cursor=>lease.request({...start,cursor});
  const assertLastPage=page=>{
    assert.equal(page.ok,true);
    assert.deepEqual(page.rows.map(x=>x.blockId),[k(2)]);
    assert.equal(page.nextCursor,null); // Resuming here issues no cursor.
  };
  const issued=Array.from({length:128},issue);
  assertLastPage(resume(issued[0]));
  const newest=issue();
  assert.equal(new Set([...issued,newest]).size,129);
  assert.deepEqual(resume(issued[0]),{version:1,ok:false,error:'cursor-expired'});
  assertLastPage(resume(issued[1]));
  assertLastPage(resume(newest));
});

test('a UTF-8 oversized search row blocks repeated resumes without skipping',async()=>{
  const source='界'.repeat(44_000);
  assert.ok(source.length<128*1024 && Buffer.byteLength(source,'utf8')>128*1024);
  const index=indexFormulaSnapshot(a,[row(1,'block','small-first'),row(2,'block',source),row(3,'block','small-tail')]);
  const lease=await createFormulaReadSession(index,empty,()=>true);
  const start=request('search',{query:'',limit:3});
  const first=lease.request(start);
  assert.equal(first.ok,true);
  assert.deepEqual(first.rows.map(x=>x.blockId),[k(1)]);
  assert.ok(first.nextCursor);
  const resume={...start,cursor:first.nextCursor};
  for(let i=0;i<2;i++)assert.deepEqual(lease.request(resume),{version:1,ok:false,error:'response-budget'});
  const tail=lease.request(request('search',{query:'small-tail'}));
  assert.equal(tail.ok,true);
  assert.deepEqual(tail.rows.map(x=>x.blockId),[k(3)]);
  assert.equal(tail.nextCursor,null);
});

test('diagnostic projection keeps the first eight distinct relative user error ranges',()=>{
  const ranges=['8:2-8:4','2:7','6:1-6:5','1:2','9:2','4:3-4:8','3:1','5:6-5:9'];
  const message='synthetic compiler message';
  const item=(userRange,overrides={})=>({severity:'error',origin:'user',userRange,message,
    messageLength:message.length,messageTruncated:false,package:'synthetic-package',path:'synthetic.typ',range:'99:1-99:2',...overrides});
  const diagnostics=[item(ranges[0]),item(ranges[0]),item('80:1',{origin:'template'}),item(ranges[1]),
    item('81:1',{origin:'unknown'}),item('82:1',{severity:'warning'}),item('not a relative range'),
    ...ranges.slice(2,-1).map(range=>item(range)),item(ranges[2]),item(ranges[7]),item('7:1'),item('10:1-10:2')];
  const errorCount=diagnostics.length-1;
  assert.deepEqual(summarizeFormulaCompileError({status:'compile-error',errorCount,diagnostics}),{
    status:'observed-compile-error',origin:'matching-loaded-formula',errorCount,userRanges:ranges,
  });
});

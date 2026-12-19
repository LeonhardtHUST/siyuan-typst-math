import assert from "node:assert/strict";
import test from "node:test";
import { createDebugBridge } from "../../src/features/copilot/debug-bridge.ts";
import { createDebugCache, installFormulaDebugClient, katexDebug, typstDebug } from "../../src/features/copilot/debug-client.ts";

const job = {documentId:"20250101000000-abcdefg",source:"unknown",display:"block",engine:"typst"};
const passed = {status:"passed",issues:[]};

test("debug RPC broadcasts no source, allows one claimant and returns only validated categories", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const methods = {}, calls = [];
  const bridge = createDebugBridge({
    async bind(key, fn){methods[key]=fn;},
    async broadcast(...args){calls.push(args);},
  });
  await bridge.bind();
  const pending = bridge.request(job);
  const id = calls[0][1][0];
  assert.deepEqual(calls,[["formulaDebug",[id]]]);
  assert.notEqual(id,job.source);
  assert.equal(methods.completeFormulaDebug(id,undefined,passed),false);
  const claim = methods.claimFormulaDebug(id);
  assert.deepEqual(claim.job,job);
  assert.equal(methods.claimFormulaDebug(id),null);
  assert.equal(methods.completeFormulaDebug(id,"bad",passed),false);
  assert.equal(methods.completeFormulaDebug(id,claim.token,{
    status:"error",cached:true,issues:[{code:"unknown",severity:"error",message:"private",path:"private",userRange:"1:1-1:8"}],
  }),true);
  const result = await pending;
  assert.equal(result.cached,true);
  assert.equal(result.issues[0].userRange,"1:1-1:8");
  assert.doesNotMatch(JSON.stringify(result),/private/);
  const unclaimed = bridge.request(job);
  t.mock.timers.tick(3000);
  assert.equal((await unclaimed).status,"unavailable");
  const stalled = bridge.request(job);
  methods.claimFormulaDebug(calls.at(-1)[1][0]);
  t.mock.timers.tick(45_000);
  assert.equal((await stalled).reason,"timeout");
  assert.equal((await createDebugBridge().request(job)).status,"unavailable");
});

test("only engine categories and user positions leave the frontend", () => {
  const diagnostic = {origin:"user",severity:"error",userRange:"1:1-1:8",message:"unknown variable: private"};
  const result = typstDebug(true,[diagnostic,{...diagnostic,origin:"template",path:"private"}]);
  assert.deepEqual(result.issues,[{code:"unknown",severity:"error",userRange:"1:1-1:8"}]);
  assert.equal(typstDebug(true,[]).issues[0].code,"compile");
  assert.equal(typstDebug(false,Array(50).fill({...diagnostic,severity:"warning"})).issues.length,12);
  assert.deepEqual(katexDebug(()=>{}),passed);
  assert.throws(()=>katexDebug(()=>{throw new Error("not a parse error");}));
  const parse = Object.assign(new Error("Undefined control sequence: private"),{name:"ParseError",position:2,length:3});
  assert.deepEqual(katexDebug(()=>{throw parse;}),{
    status:"error",issues:[{code:"command",severity:"error",start:2,end:5}],
  });
});

test("debug cache merges concurrent work, validates every snapshot, evicts and skips unavailable results", async () => {
  const check = createDebugCache(), signal = new AbortController().signal;
  let runs=0, validations=0;
  const plan={key:"context-1",async debug(){runs++;return passed;},async assertCurrent(){validations++;}};
  const results=await Promise.all([check(plan,signal),check(plan,signal)]);
  assert.deepEqual(results.map(r=>r.cached),[false,true]);
  assert.equal((await check(plan,signal)).cached,true);
  assert.equal(runs,1);
  assert.equal(validations,3);
  await assert.rejects(check({...plan,async assertCurrent(){throw new Error("stale");}},signal),/stale/);
  for(let i=0;i<128;i++)await check({...plan,key:"other-"+i},signal);
  assert.equal((await check(plan,signal)).cached,false);
  const failed={...plan,key:"failed",async debug(){return {status:"unavailable"};}};
  await check(failed,signal);
  assert.equal((await check(failed,signal)).cached,false);
});

test("read-only client runs a prepared plan, suppresses host errors and detaches on unload",async()=>{
  let handle,reply,fail=false;
  const rpc={
    bind(name,fn){assert.equal(name,"formulaDebug");handle=fn;},
    unbind(name,fn){assert.equal(fn,handle);},
    call:{
      async claimFormulaDebug(){return {job,token:"claim"};},
      async completeFormulaDebug(id,token,result){assert.equal(token,"claim");reply=result;},
    },
  };
  const stop=installFormulaDebugClient({kernel:{rpc}},async()=>{
    if(fail)throw new Error("private");
    return {key:"same",async debug(){return passed;},async assertCurrent(){}};
  });
  await handle("a");
  assert.equal(reply.cached,false);
  await handle("b");
  assert.equal(reply.cached,true);
  fail=true;
  await handle("c");
  assert.deepEqual(reply,{status:"unavailable",reason:"compiler-unavailable"});
  stop();
  reply=null;
  await handle("d");
  assert.equal(reply,null);
});

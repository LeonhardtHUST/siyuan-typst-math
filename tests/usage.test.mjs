import assert from "node:assert/strict";
import test from "node:test";
import { pairs, learn, preferred, preferences, rewrite } from "../src/features/usage/aliases.ts";
import { customBindings, writeChecked } from "../src/features/usage/workspace.ts";

test("all choices round-trip without confusing calligraphic and double-struck letters", () => {
  for (const [a,b] of pairs) {
    assert.equal(preferred(a,{[a]:b}),b);
    assert.equal(preferred(b,{}),b);
    assert.equal(rewrite(a,true,{[a]:b},{}),b);
    assert.equal(rewrite(b,true,{[a]:a},{}),a);
  }
  assert.equal(rewrite("cal(F) + FF",true,{FF:"bb(F)"},{}),"cal(F) + bb(F)");
  assert.deepEqual(preferences({FF:"cal(F)",infinity:"oo",x:"y"}),{infinity:"oo"});
});

test("preserves literals, nested comments, code scopes and non-Typst formulas", () => {
  const counts = {}, opts = {infinity:"oo"};
  const text = '"infinity" /* infinity /* oo */ oo */ infinity // infinity';
  assert.equal(rewrite(text,true,opts,counts),text.replace("*/ infinity //","*/ oo //"));
  for (const value of ['#let infinity = 0; infinity','infinity + `infinity`','infinity /* oo','infinity "oo','\\infty + infinity']) {
    assert.equal(rewrite(value,true,opts,counts),null);
  }
  assert.equal(rewrite("infinity",false,opts,counts),null);
  assert.equal(rewrite("\\t{infinity} ",false,opts,counts),"\\t{oo} ");
  assert.equal(rewrite("\\traw{$infinity$}",false,opts,counts),"\\traw{$oo$}");
  assert.equal(rewrite("\\traw{infinity}",true,opts,counts),null);
  assert.deepEqual(counts,{infinity:3});
});

test("operator scripts are tokens, member access, longer names and calls are not", () => {
  const source = "x_infinity^oo + infinity.bar + sym.infinity + food + infinity(x)";
  const counts = {};
  assert.equal(rewrite(source,true,{infinity:"oo"},counts),source.replace("_infinity","_oo"));
  assert.deepEqual(counts,{infinity:1,oo:1});
});

test("requires sufficient observations and clear majority, respects explicit preferences", () => {
  assert.deepEqual(learn({infinity:19},{}),{});
  assert.deepEqual(learn({infinity:14,oo:6},{}),{});
  assert.deepEqual(learn({infinity:15,oo:5},{}),{infinity:"infinity"});
  assert.deepEqual(learn({infinity:15,oo:5},{infinity:"oo"}),{infinity:"oo"});
});

test("batch and undo both check current source, verify writes and are idempotent", async () => {
  let value = "original", writes = 0;
  const io = {read:async()=>value,write:async(_,s)=>{writes++;value=s;},normalize:(_,s)=>s};
  const edit = {id:"x",before:"original",after:"modified"};
  const apply = (undo=false,active=true) => writeChecked(edit,undo,()=>active,io);
  await assert.rejects(apply(false,false),/Stopped/);
  assert.equal(await apply(),"written");
  assert.equal(await apply(),"unchanged");
  assert.equal(await apply(true),"written");
  assert.equal(await apply(true),"unchanged");
  value = "concurrent";
  assert.equal(await apply(),"stale");
  assert.equal(await apply(true),"stale");
  assert.equal(writes,2);
  value = "original";
  io.write = async()=>{};
  await assert.rejects(apply(),/Readback/);
});

test("skip formulas affected by a macro, preset binding, import or custom processor", () => {
  const common = {preamble:"",macros:{}};
  assert.equal(customBindings({...common,macros:{oo:"0"}}),true);
  assert.equal(customBindings({...common,preamble:"#let bb = x => x"}),true);
  assert.equal(customBindings({...common,preamble:'#import "x.typ": *'}),true);
  assert.equal(customBindings({...common,processor:"rewrite"}),true);
  assert.equal(customBindings({...common,preamble:"#let mymath = 0"}),false);
});

test("usage analysis skips text content and does not count it", () => {
  const counts = {};
  for (const value of ["text[oo]", "text(oo)", "#text[oo]", '#text(fill: red)[infinity]']) {
    assert.equal(rewrite(value,true,{infinity:"oo"},counts),null);
  }
  assert.deepEqual(counts, {});
});

import test from "node:test";
import assert from "node:assert/strict";
import { rowEditor } from "../../src/features/equation-reference/row-editor.ts";
import { affectsEquationDisplay } from "../../src/features/equation-reference/display.ts";

function draft(value,selectionEnd=0) {
  return {
    value,selectionEnd, ownerDocument:{}, isConnected:true, edits:0,
    focus(){this.ownerDocument.activeElement=this;},
    setSelectionRange(){},
    setRangeText(text,from,to){this.value=this.value.slice(0,from)+text+this.value.slice(to);},
    dispatchEvent(event){assert.equal(event.type,"input");this.edits++;}
  };
}

test("edit an individual row in the draft without touching surrounding source", () => {
  const original=String.raw`\t{ x &= 1 /* <eq:a> */ \
  y &= 2 // explanation
  \ z &= 3 }`;
  const box=draft(original,original.indexOf("y &"));
  const open=()=>rowEditor(box,"eq:base","decimal");
  assert.equal(open().selected,1);
  assert.ok(open().apply(1,"eq:b","roman"));
  assert.equal(box.value,original.replace("2 //","2 /* <eq:b> roman */ //"));
  assert.deepEqual(open().initial(1),{label:"eq:b",style:"roman"});
  assert.ok(open().apply(1,"eq:new","decimal"));
  assert.equal(box.value,original.replace("2 //","2 /* <eq:new> */ //"));
  assert.ok(open().apply(1,null,"decimal"));
  assert.equal(box.value,original);
  assert.equal(box.edits,3);
});

test("do not overwrite a changed draft or allocate a label already in this block", () => {
  const box=draft(String.raw`x \ y /* <eq:base-r1> */`);
  const editor=rowEditor(box,"eq:base","decimal");
  assert.notEqual(editor.initial(0).label,"eq:base-r1");
  box.value="more recent draft";
  assert.equal(editor.apply(0,"eq:f","decimal"),false);
  assert.equal(box.edits,0);
  assert.equal(rowEditor(box,"eq:base","decimal"),null);
});

test("mounting the SVG host after the outline arrives must trigger row placement",()=>{
  const target={hasAttribute:key=>key==="data-typst-equation-number"};
  const preview={nodeType:1,hasAttribute:key=>key==="data-typst-preview"};
  assert.equal(affectsEquationDisplay({type:"childList",target,addedNodes:[preview]}),true);
});

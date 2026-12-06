import test from 'node:test';import assert from 'node:assert/strict';
import {matchesDocumentSvgGeometry as matches} from '../../src/features/typst-document/document-svg.ts';
const ns='http://www.w3.org/2000/svg';
const node=(localName,attrs={},children=[])=>({localName,namespaceURI:ns,getAttribute:k=>attrs[k]??null,children});
const page=(width,height,y,x=0)=>node('g',{class:'typst-page','data-page-width':String(width),'data-page-height':String(height),transform:`translate(${x}, ${y})`});
const pages=[{width:128,height:72},{width:180,height:96}];
const root=(groups,attrs={})=>node('svg',{viewBox:'0 0 180 168.000',width:'180',height:'168',...attrs},[node('defs'),...groups]);
const valid=[page(128,72,0),page(180,96,72)];
test('document SVG page sequence and dimensions must match independent SDK session sizes',()=>{
  assert.equal(matches(root(valid),pages),true);
  for(const svg of [root([valid[0]]),root([...valid].reverse()),root([valid[0],page(180,96,0)]),root([valid[0],page(180,96,72,30)]),
    root([valid[0],page(128,96,72)]),root(valid,{viewBox:'0 0 128 72'}),root(valid,{height:'72'}),root([...valid,node('text')])])assert.equal(matches(svg,pages),false);
  assert.equal(matches(root(valid),[]),false);
});

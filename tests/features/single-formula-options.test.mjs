import assert from 'node:assert/strict';
import test from 'node:test';
import {copyFormulaPng,readFormulaPngOptions,uploadedFormulaPngPath} from '../../src/features/formula-export/single-formula-options.ts';
import {rasterizePng} from '../../src/features/formula-export/export-actions.ts';

test('single-formula export accepts only named colors and bounded scale selectors', () => {
  assert.deepEqual(readFormulaPngOptions('4','theme'),{scale:4,background:'theme'});
  assert.deepEqual(readFormulaPngOptions('1','transparent'),{scale:1,background:'transparent'});
  for(const [scale,color] of [['5','white'],['01','transparent'],['Infinity','transparent'],['2','"><script/>']]) assert.equal(readFormulaPngOptions(scale,color),null);
});

test('PNG clipboard starts on the user event stack before asynchronous render', async () => {
  const order=[],png=new Blob(['test'],{type:'image/png'});
  const result=copyFormulaPng(async pending=>{order.push('write');assert.equal(await pending,png);},async()=>{order.push('render');return png;});
  assert.deepEqual(order,['write']);
  assert.equal(await result,'copied');
  assert.deepEqual(order,['write','render']);
  assert.equal(await copyFormulaPng(null,async()=>{assert.fail('no clipboard: no rasterization needed');}),'clipboard-unavailable');
  assert.equal(await copyFormulaPng(async pending=>{await pending;},async()=>null),'png-unavailable');
  assert.equal(await copyFormulaPng(()=>{throw Error('denied');},async()=>null),'clipboard-unavailable');
});

test('raster budget rejects surfaces before allocation',async()=>{
  const deps={createCanvas(){assert.fail('unsafe allocation');}};
  for(const [width,height] of [[8193,1],[5000,5000],[100,1e6]]) assert.equal(await rasterizePng('<svg/>',{width,height},deps),null);
});

test('assets result must be acknowledged for the exact PNG and a local assets path',()=>{
  const name='typst-formula-1234abcd.png';
  assert.equal(uploadedFormulaPngPath({code:0,data:{succMap:{other:'assets/other.png',[name]:'assets/typst-formula-1234abcd-copy.png'}}},name),'assets/typst-formula-1234abcd-copy.png');
  for(const path of ['assets/../private.png','/assets/a.png','https://host/a.png','assets/a).png','assets/a.svg']) assert.equal(uploadedFormulaPngPath({code:0,data:{succMap:{[name]:path}}},name),null);
  assert.equal(uploadedFormulaPngPath({code:-1,data:{succMap:{[name]:'assets/a.png'}}},name),null);
  assert.equal(uploadedFormulaPngPath({code:0,data:{succMap:{other:'assets/a.png'}}},name),null);
});

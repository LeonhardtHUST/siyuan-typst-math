import assert from 'node:assert/strict';
import test from 'node:test';
import {createPackageSnapshot} from '../../src/features/packages/snapshot.ts';
const record=(name,version,hex,documentId)=>({spec:{namespace:'preview',name,version},contentSha256:hex.repeat(64),
  ...(documentId===undefined?{}:{documentId}),files:[{path:'lib.typ',bytes:new Uint8Array([hex.charCodeAt(0)]).buffer}]});

test('exact overlay keeps only owned private packages and preserves other explicit global versions',()=>{
 const globalV1=record('shared','1.0.0','1'),globalV2=record('shared','2.0.0','2');
 const privateA=record('shared','1.0.0','a','docA'),privateB=record('shared','1.0.0','b','docB');
 const first=[privateB,globalV2,globalV1,privateA,record('unique','3.0.0','3','docA')];
 const a=createPackageSnapshot(first,'docA'),b=createPackageSnapshot(first,'docB'),global=createPackageSnapshot(first,null);
 const summarize=value=>value.snapshot.packages.map(p=>`${p.name}@${p.version}:${String.fromCharCode(new Uint8Array(p.files[0].bytes)[0])}`);
 assert.deepEqual(summarize(a),['shared@1.0.0:a','shared@2.0.0:2','unique@3.0.0:3']);
 assert.deepEqual(summarize(b),['shared@1.0.0:b','shared@2.0.0:2']);
 assert.deepEqual(summarize(global),['shared@1.0.0:1','shared@2.0.0:2']);
 assert.equal(global.scoped,false);assert.equal(a.scoped,true);
 assert.equal(createPackageSnapshot(first,'anonymous').snapshot.key,global.snapshot.key);
 assert.equal(createPackageSnapshot(first.reverse(),'docA').snapshot.key,a.snapshot.key);
 assert.notEqual(a.snapshot.key,b.snapshot.key);
 assert.notEqual(a.snapshot.key,createPackageSnapshot(first.map(r=>r===privateA?record('shared','1.0.0','c','docA'):r),'docA').snapshot.key);
});

test('pool keys remain owner-specific even with equal digest, and duplicate effective specs fail closed',()=>{
 const global=record('shared','1.0.0','1');
 const ownA=record('shared','1.0.0','1','docA');const ownB=record('shared','1.0.0','1','docB');
 const records=[global,ownA,ownB];
 assert.notEqual(createPackageSnapshot(records,'docA').snapshot.key,createPackageSnapshot(records,'docB').snapshot.key);
 assert.deepEqual(createPackageSnapshot([...records,ownA],'docA'),{ok:false,conflict:'preview/shared@1.0.0'});
 assert.equal(createPackageSnapshot([...records,ownA],'docB').ok,true);
 assert.deepEqual(createPackageSnapshot([{...ownA,documentId:undefined}],null).snapshot.packages,[]);
});

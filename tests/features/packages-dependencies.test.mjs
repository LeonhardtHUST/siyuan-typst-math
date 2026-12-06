import assert from 'node:assert/strict';
import test from 'node:test';
import {findPackageDependencies,verifyInstallDependencies} from '../../src/features/packages/dependencies.ts';
const spec=(name,version='1.0.0')=>({namespace:'preview',name,version});
const lock=(name,dependencies=[],version)=>({spec:spec(name,version),archiveSha256:'0'.repeat(64),dependencies});
const read=source=>findPackageDependencies(new Map([['lib.typ',new TextEncoder().encode(source)]]));

test('scan exact Typst dependencies but ignore examples and quoted non-modules',()=>{
 const dependencies=read(['// #import "@preview/ignore:1.0.0": item','`#include "@preview/raw:1.0.0"`',
   '#read("@preview/ordinary:1.0.0")','#import "@preview/one:2.3.4": a','#include "@preview/two:1.0.0"',
   '#include "@preview/one:2.3.4"'].join('\n'));
 assert.deepEqual(dependencies,[spec('one','2.3.4'),spec('two')]);
 assert.throws(()=>read('#import "@preview/one:1.*": a'),/not an exact/);
 assert.throws(()=>read('#import "@local/one:1.0.0": a'),/unsupported/);
});

test('only exact, unique and pinned transitively reachable dependencies satisfy root',()=>{
 const root=lock('root',[spec('child','2.0.0')]);
 const child=lock('child',[spec('leaf')],'2.0.0');
 const leaf=lock('leaf');
 assert.equal(verifyInstallDependencies(root,[child,leaf,lock('unused',[spec('absent')])]),null);
 assert.match(verifyInstallDependencies(root,[child]),/preview\/leaf@1\.0\.0/);
 assert.match(verifyInstallDependencies(root,[lock('child')]),/preview\/child@2\.0\.0/);
 assert.match(verifyInstallDependencies(root,[child,leaf,leaf]),/Duplicate/);
 assert.match(verifyInstallDependencies(root,[child,{...leaf,archiveSha256:''}]),/Missing locked/);
});

test('detect cycles and excessive depth without unbounded recursion',()=>{
 assert.match(verifyInstallDependencies(lock('root',[spec('child')]),[lock('child',[spec('root')])]),/Dependency cycle/);
 const chain=Array.from({length:33},(_,i)=>lock(`p${i}`,i===32?[]:[spec(`p${i+1}`)]));
 assert.match(verifyInstallDependencies(chain[0],chain.slice(1)),/depth exceeded/);
});

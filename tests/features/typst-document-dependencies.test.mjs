import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {documentDependencyLimits,readDocumentDependencies,readDocumentProject,validateDocumentDependencies} from '../../src/features/typst-document/dependencies.ts';
const file=(name,text)=>{const bytes=Buffer.from(text);return {name,size:bytes.length,async arrayBuffer(){return Uint8Array.from(bytes).buffer;}};};
const signal=new AbortController().signal;

test('selected basenames become exact locally hashed document resources',async()=>{
  const inputs=[file('helper.typ','#let x = csv("data.csv")'),file('data.csv','v\n12\n')];
  const result=await readDocumentDependencies(inputs,signal);assert.equal(result.ok,true);
  assert.deepEqual(result.dependencies.map(x=>[x.path,x.role]),[['helper.typ','source'],['data.csv','asset']]);
  assert.equal(validateDocumentDependencies(result.dependencies),true);
  for(const dep of result.dependencies)assert.equal(dep.sha256,createHash('sha256').update(dep.bytes).digest('hex'));
  const change=await readDocumentDependencies([inputs[0],file('data.csv','v\n56\n')],signal);
  assert.equal(change.dependencies[1].bytes.length,result.dependencies[1].bytes.length);
  assert.notEqual(change.dependencies[1].sha256,result.dependencies[1].sha256);
});

test('reserved paths, aliases, other file types and excessive picks are refused before reading',async()=>{
  const file=name=>({name,size:1,async arrayBuffer(){assert.fail('metadata refusal must not read');}});
  for(const name of ['../a.typ','/a.typ','job-0.typ','JOB-0.TYP','a/b.typ','a\\b.typ','a%2Fb.typ','a#b.csv','main.typ.exe','NUL.csv','image.svg']){
    assert.deepEqual(await readDocumentDependencies([file(name)],signal),{ok:false,reason:'name'},name);
  }
  assert.deepEqual(await readDocumentDependencies([file('A.typ'),file('a.typ')],signal),{ok:false,reason:'duplicate'});
  const count=Array.from({length:13},(_,i)=>file(`${i}a.typ`));assert.deepEqual(await readDocumentDependencies(count,signal),{ok:false,reason:'size'});
  const size=Array.from({length:5},(_,i)=>({...file(`${i}.png`),size:documentDependencyLimits.each}));
  assert.deepEqual(await readDocumentDependencies(size,signal),{ok:false,reason:'size'});
});

test('invalid UTF-8 aborts selection and a cancelled asynchronous read cannot publish',async()=>{
  assert.deepEqual(await readDocumentDependencies([file('safe.typ','x'),file('bad.csv',Uint8Array.of(255))],signal),{ok:false,reason:'encoding'});
  const abort=new AbortController();let complete;
  const pending=readDocumentDependencies([{name:'x.typ',size:1,arrayBuffer:()=>new Promise(resolve=>complete=resolve)}],abort.signal);
  abort.abort();complete(new ArrayBuffer(1));await assert.rejects(pending,{name:'AbortError'});
});

const projectFile=(path,source)=>({...file(path.split('/').at(-1),source),webkitRelativePath:path});
test('authorized directory opens root main and preserves nested import paths without reading unsupported content',async()=>{
  const main=projectFile('Project/main.typ','#import "src/lib.typ": sample\n');
  const lib=projectFile('Project/src/lib.typ','#let sample = csv("../assets/data.csv")\n');
  const data=projectFile('Project/assets/data.csv','x\n150\n');
  const skip={...projectFile('Project/notes.md','ignore'),arrayBuffer(){assert.fail('unsupported file bytes must never be opened');}};
  const result=await readDocumentProject([lib,data,main,skip],signal);
  assert.equal(result.ok,true);assert.equal(result.project.root,'Project');assert.equal(result.project.skipped,1);
  assert.equal(result.project.original.text,'#import "src/lib.typ": sample\n');
  assert.deepEqual(result.project.dependencies.map(dep=>[dep.path,dep.role]),[['src/lib.typ','source'],['assets/data.csv','asset']]);
  assert.equal(validateDocumentDependencies(result.project.dependencies),true);
});

test('ambiguous roots, incomplete selection and alias trees fail before reading project bytes',async()=>{
  const noRead=(path)=>({...projectFile(path,'x'),arrayBuffer(){assert.fail('invalid tree must be refused before reading');}});
  const main=noRead('P/main.typ');
  for(const [files,reason] of [
    [[noRead('P/src/main.typ')],'entrypoint'], [[noRead('P/Main.typ')],'entrypoint'],
    [[main,noRead('Other/a.csv')],'name'], [[main,noRead('P/a/../b.csv')],'name'], [[main,noRead('P/a/%2f.csv')],'name'],
    [[main,noRead('P/a/job-0.typ')],'name'], [[main,{...noRead('P/a.csv'),name:'not-a.csv'}],'name'],
    [[main,noRead('P/Src/main.typ'),noRead('P/src/file.csv')],'duplicate'],
    [[main,noRead('P/a.typ'),noRead('P/a.typ/file.csv')],'duplicate'],
    [[main,noRead('P/a.csv'),noRead('P/a.csv')],'duplicate'],
    [[main,...Array.from({length:13},(_,i)=>noRead(`P/${i}.csv`))],'size'],
  ])assert.deepEqual(await readDocumentProject(files,signal),{ok:false,reason});
});

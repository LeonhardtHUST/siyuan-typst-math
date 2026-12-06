import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readdir,readFile,realpath,rm,utimes,writeFile,symlink} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inflateRawSync,crc32} from 'node:zlib';
import {writeDeterministicReleaseArchive} from '../scripts/deterministic-release-zip.ts';

async function fixture(t){
  const repo=await realpath(fileURLToPath(new URL('..',import.meta.url))),base=join(repo,'tmp');
  await mkdir(base,{recursive:true});assert.equal(await realpath(base),base);
  const root=await mkdtemp(join(base,'typst-release-zip-'));
  t.after(async()=>{assert.equal(await realpath(root),root);assert.equal(dirname(root),base);assert.match(basename(root),/^typst-release-zip-[a-z0-9]+$/i);await rm(root,{recursive:true});});
  return root;
}
function unpackMembers(bytes){
  const members=[];let cursor=0;
  while(bytes.readUInt32LE(cursor)===0x04034b50){
    const method=bytes.readUInt16LE(cursor+8),size=bytes.readUInt32LE(cursor+18),readable=bytes.readUInt32LE(cursor+22),n=bytes.readUInt16LE(cursor+26);
    const name=bytes.toString('utf8',cursor+30,cursor+30+n),from=cursor+30+n+bytes.readUInt16LE(cursor+28);
    const data=bytes.subarray(from,from+size),decoded=method===8?inflateRawSync(data):data;
    assert.ok(method===8||method===0);assert.equal(decoded.length,readable);assert.equal(crc32(decoded),bytes.readUInt32LE(cursor+14));
    assert.equal(bytes.readUInt16LE(cursor+10),0);assert.equal(bytes.readUInt16LE(cursor+12),0x21);
    members.push({name,method,decoded});cursor=from+size;
  }
  assert.equal(bytes.readUInt32LE(cursor),0x02014b50);return members;
}

test('release ZIP bytes are independent of directory order and mtimes and decode to original bytes',async t=>{
  const root=await fixture(t),a=join(root,'a'),b=join(root,'b');
  const files={'z.txt':Buffer.from('ABCD'.repeat(6000)),'a.bin':Buffer.from([17,63,187]),'nested/worker.mjs':Buffer.from('export default 1;')};
  for(const [dir,paths,stamp] of [[a,Object.keys(files),1_650_000_000],[b,Object.keys(files).reverse(),1_750_000_000]]){
    await mkdir(join(dir,'nested'),{recursive:true});
    for(const path of paths){const f=join(dir,path);await writeFile(f,files[path]);await utimes(f,stamp,stamp);}
  }
  const x=join(root,'a.zip'),y=join(root,'b.zip');await writeDeterministicReleaseArchive(a,x);await writeDeterministicReleaseArchive(b,y);
  const bytes=await readFile(x);assert.deepEqual(await readFile(y),bytes);
  const members=unpackMembers(bytes);assert.deepEqual(members.map(m=>m.name),['a.bin','nested/worker.mjs','z.txt']);
  assert.equal(members.at(-1).method,8);assert.equal(members[0].method,0);
  for(const m of members)assert.deepEqual(m.decoded,files[m.name]);
});

test('archive staging failure cannot replace a previous output or include linked content',async t=>{
  const root=await fixture(t),dir=join(root,'dist'),target=join(root,'package.zip');
  await mkdir(dir);await writeFile(target,'keep prior output');
  await assert.rejects(writeDeterministicReleaseArchive(dir,target),/Empty distribution/);
  await writeFile(join(dir,'readme.txt'),'safe');
  await assert.rejects(writeDeterministicReleaseArchive(dir,join(dir,'package.zip')),/outside the distribution/);
  if(process.platform!=='win32'){
    await symlink(target,join(dir,'outside.md'));
    await assert.rejects(writeDeterministicReleaseArchive(dir,target),/not a regular distribution path/);
  }
  assert.equal(await readFile(target,'utf8'),'keep prior output');
  assert.ok(!(await readdir(root)).some(name=>name.endsWith('.tmp')));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDocumentPngRange,parseDocumentPngRange} from '../../src/features/typst-document/png-range.ts';

const s=new AbortController().signal;
const render=({page,scale},pageCount=5,byte=page)=>({kind:'success',diagnostics:[],page:{format:'png',page,pageCount,scale,width:page*100,height:80,bytes:Uint8Array.of(byte).buffer}});
function readZip(payload){
  const zip=Buffer.from(payload),members=[];let offset=0;
  while(zip.readUInt32LE(offset)===0x04034b50){
    const size=zip.readUInt32LE(offset+18),nameSize=zip.readUInt16LE(offset+26),name=zip.toString('utf8',offset+30,offset+30+nameSize);
    const data=offset+30+nameSize+zip.readUInt16LE(offset+28);members.push([name,zip.subarray(data,data+size)]);offset=data+size;
  }
  assert.equal(zip.readUInt32LE(offset),0x02014b50);return members;
}

test('page range is a short bounded contiguous interval, with a single page allowed',()=>{
  assert.deepEqual(parseDocumentPngRange('2 - 4',3),{first:2,last:4,scale:3});
  assert.deepEqual(parseDocumentPngRange(' 32 ',1),{first:32,last:32,scale:1});
  for(const value of ['','0','2,4','3-2','1-5','31-33','2.0','1e0','Infinity','009'])assert.equal(parseDocumentPngRange(value,2),null);
  assert.equal(parseDocumentPngRange('1-2',4),null);
});

test('range ZIP stores exact selected page bytes in order with a source-free manifest',async()=>{
  const seen=[],progress=[];
  const zip=await buildDocumentPngRange({first:2,last:4,scale:3},async choice=>{seen.push(choice);return render(choice);},s,(...p)=>progress.push(p));
  assert.equal(zip.kind,'success');const files=readZip(zip.bytes);
  assert.deepEqual(seen.map(p=>p.page),[2,3,4]);assert.deepEqual(progress,[[1,3],[2,3],[3,3]]);
  assert.deepEqual(files.slice(0,3).map(([f,b])=>[f,...b]),[['page-02.png',2],['page-03.png',3],['page-04.png',4]]);
  assert.equal(files[3][0],'pages.json');
  assert.deepEqual(JSON.parse(files[3][1]),{version:1,first:2,last:4,pageCount:5,pixelsPerPoint:3,pages:[2,3,4].map(page=>({page,file:`page-0${page}.png`,width:page*100,height:80}))});
});

test('out-of-range, inconsistent metadata, cancelled and oversized runs never return a partial ZIP',async()=>{
  const range={first:2,last:4,scale:2};const seen=[];
  assert.deepEqual(await buildDocumentPngRange(range,async choice=>{seen.push(choice.page);return render(choice,3);},s),{kind:'invalid-range'});
  assert.deepEqual(seen,[2]);
  assert.deepEqual(await buildDocumentPngRange(range,async choice=>render(choice,choice.page===2?5:4),s),{kind:'unverified-pages'});
  const controller=new AbortController();
  assert.deepEqual(await buildDocumentPngRange(range,async choice=>{assert.equal(choice.page,2);controller.abort();return render(choice);},controller.signal),{kind:'cancelled'});
  const big=new ArrayBuffer(13*1024*1024);
  assert.deepEqual(await buildDocumentPngRange(range,async c=>{const x=render(c);return {...x,page:{...x.page,bytes:big}};},s),{kind:'batch-budget'});
});

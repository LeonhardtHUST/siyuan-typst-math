import type { TypstPngResult, TypstCompileFailure } from '../../typst/worker-service.ts';
import {rasterLimits,type RasterRequest} from '../../typst/worker-protocol.ts';
import { buildPortableZip } from '../formula-export/portable-zip.ts';

export const documentPngBatchLimits=Object.freeze({pages:4,bytes:24*1024*1024});
export type PngRange=Readonly<{first:number;last:number;scale:RasterRequest['scale']}>;
type PngRangeResult=Readonly<{kind:'success';bytes:Uint8Array<ArrayBuffer>}>|TypstCompileFailure|
  Readonly<{kind:'invalid-range'|'unverified-pages'|'batch-budget'|'cancelled'}>;
const valid=(first:number,last:number,scale:number)=>Number.isSafeInteger(first)&&Number.isSafeInteger(last)&&
  first>0&&last>=first&&last<=rasterLimits.pages&&last-first<documentPngBatchLimits.pages&&(scale===1||scale===2||scale===3);

export function parseDocumentPngRange(text:string,scale:RasterRequest['scale']):PngRange|null {
  if(text.length>16)return null;
  const matches=/^\s*(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s*$/.exec(text);
  if(!matches)return null;
  const first=Number(matches[1]),last=matches[2]===undefined?first:Number(matches[2]);
  return valid(first,last,scale)?{first,last,scale}:null;
}

/** Sequential bounded reads; never return a partial ZIP, even when earlier pages rendered. */
export async function buildDocumentPngRange(range:PngRange,read:(page:RasterRequest,signal:AbortSignal)=>Promise<TypstPngResult>,
    signal:AbortSignal,progress:(done:number,total:number)=>void=()=>{}):Promise<PngRangeResult> {
  if(signal.aborted)return {kind:'cancelled'};
  const {first,last,scale}=range;
  if(!valid(first,last,scale))return {kind:'invalid-range'};
  const entries:{path:string;data:Uint8Array}[]=[];
  const pages:{page:number;file:string;width:number;height:number}[]=[];
  let total=0,pageCount:number|null=null;
  for(let page=first;page<=last;page++){
    if(signal.aborted)return {kind:'cancelled'};
    const next=await read({page,scale},signal);
    if(signal.aborted||next.kind==='cancelled')return {kind:'cancelled'};
    if(next.kind==='compile-error')return next;
    const rendered=next.page;
    if(rendered.page!==page||rendered.scale!==scale||rendered.pageCount<page||rendered.pageCount>rasterLimits.pages||
        (pageCount!==null&&pageCount!==rendered.pageCount))return {kind:'unverified-pages'};
    if(last>rendered.pageCount)return {kind:'invalid-range'};
    pageCount=rendered.pageCount;
    total+=rendered.bytes.byteLength;
    if(total>documentPngBatchLimits.bytes)return {kind:'batch-budget'};
    const file=`page-${String(page).padStart(2,'0')}.png`;
    entries.push({path:file,data:new Uint8Array(rendered.bytes)});
    pages.push({page,file,width:rendered.width,height:rendered.height});
    progress(page-first+1,last-first+1);
  }
  if(signal.aborted)return {kind:'cancelled'};
  const manifest=new TextEncoder().encode(JSON.stringify({version:1,first,last,pageCount,pixelsPerPoint:scale,pages})+'\n');
  return {kind:'success',bytes:buildPortableZip([...entries,{path:'pages.json',data:manifest}],signal)};
}

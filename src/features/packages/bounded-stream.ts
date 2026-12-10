import { throwIfAborted } from "../../libs/abort-compat.ts";
export class PackageByteLimit extends Error {
  constructor() { super("Package stream exceeded its byte limit"); this.name="PackageByteLimit"; }
}

/** Consume at most limit bytes. Release the stream even on abort or overflow. */
export async function readPackageStream(stream:ReadableStream<Uint8Array>,limit:number,signal?:AbortSignal):Promise<Uint8Array> {
  const reader=stream.getReader();
  const cancel=()=>{void reader.cancel().catch(()=>{});};
  signal?.addEventListener("abort",cancel,{once:true});
  const chunks:Uint8Array[]=[];
  const pageSize=64*1024;
  let count=0;
  try {
    for(;;){
      throwIfAborted(signal);
      const item=await reader.read();
      throwIfAborted(signal);
      if(item.done)break;
      if(item.value.byteLength>limit-count)throw new PackageByteLimit();
      // Retain pages, not a reference per upstream chunk.
      for(let read=0;read<item.value.byteLength;){
        const pageOffset=count%pageSize;
        if(pageOffset===0)chunks.push(new Uint8Array(Math.min(pageSize,limit-count)));
        const page=chunks[chunks.length-1];
        const size=Math.min(page.byteLength-pageOffset,item.value.byteLength-read);
        page.set(item.value.subarray(read,read+size),pageOffset);
        count+=size;
        read+=size;
      }
    }
  } catch(error){cancel();throw error;}
  finally {signal?.removeEventListener("abort",cancel);reader.releaseLock();}
  const output=new Uint8Array(count);
  let offset=0;
  for(const chunk of chunks){const used=chunk.subarray(0,Math.min(chunk.byteLength,count-offset));output.set(used,offset);offset+=used.byteLength;}
  return output;
}

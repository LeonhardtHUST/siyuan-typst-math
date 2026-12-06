import type { TypstCompileRequest, TypstCompileResult, TypstCompileService, TypstCompileServiceOptions } from "./worker-service.ts";

export type DocumentPackageSnapshot = Readonly<{
  /** Caller must include document ownership and the effective package content digests. */
  key: string;
  packages: NonNullable<TypstCompileServiceOptions["extraPackages"]>;
}>;

type ScopedService = Pick<TypstCompileService, "compileSvg" | "dispose">;
type WorkerEntry = { service: ScopedService; active: number };
type Work = {
  snapshot: DocumentPackageSnapshot;
  request: TypstCompileRequest;
  signal: AbortSignal | undefined;
  resolve: (result: TypstCompileResult) => void;
  reject: (error: unknown) => void;
  onAbort: () => void;
};
const cancelled = {kind:"cancelled"} as const;

/**
 * Lazy, bounded pool for non-global package sets. Never evict active workers and
 * never route a blocked or invalid scoped job to the shared global worker.
 */
export function createDocumentWorkerPool(options:Readonly<{
  create: (snapshot: DocumentPackageSnapshot) => ScopedService;
  capacity?: number;
  maxQueued?: number;
}>) {
  const capacity=options.capacity??2;
  const maxQueued=options.maxQueued??32;
  if(!Number.isSafeInteger(capacity)||capacity<1||!Number.isSafeInteger(maxQueued)||maxQueued<1){
    throw new RangeError("Invalid document worker pool limits");
  }
  const workers=new Map<string,WorkerEntry>();
  const queue:Work[]=[];
  const activeWork=new Set<Work>();
  let disposed=false;
  const retire=(entry:WorkerEntry)=>{
    try {entry.service.dispose();} catch { /* An isolated disposer must not strand the remaining workers. */ }
  };
  const detach=(work:Work)=>work.signal?.removeEventListener("abort",work.onAbort);
  const pump=()=>{
    while(!disposed&&queue.length>0){
      // A busy scope must not block unrelated documents behind it: scan for the
      // first dispatchable job while keeping FIFO order within each scope.
      let index=-1;
      for(let i=0;i<queue.length;i++){
        const candidate=queue[i];
        if(candidate.signal?.aborted){index=i;break;}
        const existing=workers.get(candidate.snapshot.key);
        // The worker itself compiles one job at a time; keep waiters accounted
        // here rather than hiding an unbounded queue behind one scope key.
        if(existing&&existing.active!==0)continue;
        if(!existing&&workers.size>=capacity&&![...workers].some(([,value])=>value.active===0))continue;
        index=i;break;
      }
      if(index<0)return;
      const work=queue.splice(index,1)[0];
      if(work.signal?.aborted){detach(work);work.resolve(cancelled);continue;}
      const key=work.snapshot.key;
      let entry=workers.get(key);
      if(!entry){
        if(workers.size>=capacity){
          const idle=[...workers].find(([,value])=>value.active===0);
          if(!idle)return;
          workers.delete(idle[0]);
          retire(idle[1]);
        }
        try {entry={service:options.create(work.snapshot),active:0};}
        catch(error){detach(work);work.reject(error);continue;}
      }
      detach(work);
      workers.delete(key);
      workers.set(key,entry);
      const worker=entry;
      worker.active++;
      activeWork.add(work);
      void (async()=>{
        try {
          const result=await worker.service.compileSvg(work.request,work.signal);
          work.resolve(disposed||work.signal?.aborted?cancelled:result);
        } catch(error) {
          if(disposed||work.signal?.aborted)work.resolve(cancelled);
          else work.reject(error);
        } finally {
          activeWork.delete(work);
          worker.active--;
          pump();
        }
      })();
    }
  };
  return {
    compileSvg(snapshot:DocumentPackageSnapshot,request:TypstCompileRequest,signal?:AbortSignal):Promise<TypstCompileResult>{
      if(disposed||signal?.aborted)return Promise.resolve(cancelled);
      if(snapshot.key.length===0)return Promise.reject(new Error("Missing document package scope key"));
      if(queue.length>=maxQueued)return Promise.reject(new Error("Document package worker queue is full"));
      return new Promise((resolve,reject)=>{
        const work:Work={snapshot,request,signal,resolve,reject,onAbort:()=>{
          const index=queue.indexOf(work);
          if(index===-1)return;
          queue.splice(index,1);
          detach(work);
          resolve(cancelled);
          pump();
        }};
        queue.push(work);
        signal?.addEventListener("abort",work.onAbort,{once:true});
        pump();
      });
    },
    dispose(){
      if(disposed)return;
      disposed=true;
      for(const work of queue.splice(0)){detach(work);work.resolve(cancelled);}
      for(const work of activeWork)work.resolve(cancelled);
      activeWork.clear();
      for(const entry of workers.values())retire(entry);
      workers.clear();
    },
  };
}

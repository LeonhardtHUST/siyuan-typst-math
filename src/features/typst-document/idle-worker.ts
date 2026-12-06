export const documentWorkerIdleMs=30_000;
type Disposer={dispose():void};
type Clock={schedule(task:()=>void,delay:number):()=>void};
const defaultClock:Clock={schedule(task,delay){const handle=setTimeout(task,delay);return ()=>clearTimeout(handle);}};

/** Owns only the isolated compiler, never the draft, dependency selection or completed file. */
export function createIdleDocumentWorker<T extends Disposer>(create:()=>T,onIdle:()=>void,clock:Clock=defaultClock){
  let service:T|null=null;
  let idle:{cancel:()=>void}|null=null;
  const cancelIdle=()=>{const timer=idle;idle=null;timer?.cancel();};
  const release=()=>{cancelIdle();const instance=service;service=null;instance?.dispose();};
  const begin=()=>{cancelIdle();return service??=create();};
  const settle=()=>{
    if(!service)return;
    cancelIdle();
    const timer={cancel:()=>{}};idle=timer;
    timer.cancel=clock.schedule(()=>{
      if(idle!==timer)return;
      idle=null;release();onIdle();
    },documentWorkerIdleMs);
  };
  return {begin,settle,release,get active(){return service!==null;}};
}

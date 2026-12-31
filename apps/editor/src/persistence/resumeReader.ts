import type {WorkEntry} from './workLibrary';

// A single read-only worker holds the decoded work off the UI thread. The
// result is transferred on demand only and must match the live catalog.
export function resumeReader(create:()=>Worker){
  type Job={id:string;worker:Worker;timer:ReturnType<typeof setTimeout>;accept?:(result:unknown)=>void};
  let job:Job|undefined;
  function cancel(){
    const current=job;
    if(!current)return;
    job=undefined;clearTimeout(current.timer);current.worker.terminate();current.accept?.(null);
  }
  function start(entry:WorkEntry){
    if(job||entry.trashedAt||entry.width*entry.height>16_000_000||
       Number(entry.protectedThrough)>1800||Number((navigator as Navigator&{deviceMemory?:number}).deviceMemory)<=2)return;
    try{
      const worker=create(),current:Job={worker,id:entry.documentId,timer:setTimeout(cancel,20000)};
      job=current;
      worker.onerror=worker.onmessageerror=()=>{if(job===current)cancel();};
      worker.onmessage=({data})=>{
        if(job!==current)return;
        if(data.id===1&&data.ok&&data.result)return;
        if(data.id===2&&data.ok)current.accept?.(data.result);
        cancel();
      };
      worker.postMessage({id:1,type:'library-prime',documentId:current.id});
    }catch{cancel();}
  }
  function take(id:string){
    const current=job;
    if(!current||current.id!==id||current.accept){cancel();return null;}
    clearTimeout(current.timer);
    current.timer=setTimeout(cancel,2500);
    return new Promise<unknown>(resolve=>{
      current.accept=resolve;
      try{current.worker.postMessage({id:2,type:'library-claim',documentId:id});}catch{cancel();}
    });
  }
  return {start,take,cancel};
}

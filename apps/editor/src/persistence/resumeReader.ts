import type {WorkEntry} from './workLibrary';

// Transfer the bounded read once and validate the editor history in short
// slices. No writer, visible editor or partially checked history is attached.
export function resumeReader<Input,T extends {entry:WorkEntry}>(
  create:()=>Worker,latest:(id:string)=>Promise<WorkEntry|null>,prepare:(raw:Input)=>Generator<void,T>){
  type Job={id:string;worker:Worker|null;timer:ReturnType<typeof setTimeout>;slice?:ReturnType<typeof setTimeout>;
    result?:T;accept?:(result:T|null)=>void};
  let job:Job|undefined;
  function cancel(){
    const current=job;
    if(!current)return;
    job=undefined;clearTimeout(current.timer);clearTimeout(current.slice);
    current.worker?.terminate();current.accept?.(null);
  }
  async function deliver(current:Job){
    const result=current.result,accept=current.accept;
    if(!result||!accept)return;
    try{
      const entry=await latest(current.id);
      if(job!==current)return;
      const saved=result.entry;
      if(entry&&!entry.trashedAt&&entry.documentId===current.id&&saved.documentId===entry.documentId&&
        saved.writerEpochId===entry.writerEpochId&&saved.revisionId===entry.revisionId&&
        saved.protectedThrough===entry.protectedThrough&&saved.name===entry.name&&
        JSON.stringify(saved.redoIds)===JSON.stringify(entry.redoIds)){
        clearTimeout(current.timer);job=undefined;accept({...result,entry});return;
      }
    }catch{/* Retry through a foreground read. */}
    if(job===current)cancel();
  }
  function start(entry:WorkEntry){
    if(job||entry.trashedAt||entry.width*entry.height>16_000_000||
       Number(entry.protectedThrough)>1800||Number((navigator as Navigator&{deviceMemory?:number}).deviceMemory)<=2)return;
    try{
      const worker=create(),current:Job={worker,id:entry.documentId,timer:setTimeout(cancel,20000)};
      job=current;
      worker.onerror=worker.onmessageerror=()=>{if(job===current)cancel();};
      worker.onmessage=({data})=>{
        if(job!==current||data.id!==1||!current.worker)return;
        worker.terminate();current.worker=null;
        if(!data.ok||!data.result){cancel();return;}
        const steps=prepare(data.result);
        function advance(){
          if(job!==current)return;
          try{
            const end=performance.now()+(current.accept?8:4);
            do{
              const step=steps.next();
              if(step.done){current.result=step.value;void deliver(current);return;}
            }while(performance.now()<end);
            current.slice=setTimeout(advance,0);
          }catch{cancel();}
        }
        current.slice=setTimeout(advance,0);
      };
      worker.postMessage({id:1,type:'library-prime',documentId:current.id});
    }catch{cancel();}
  }
  function take(id:string){
    const current=job;
    if(!current||current.id!==id||current.accept){cancel();return null;}
    clearTimeout(current.timer);
    current.timer=setTimeout(cancel,2500);
    return new Promise<T|null>(resolve=>{current.accept=resolve;void deliver(current);});
  }
  return {start,take,cancel};
}

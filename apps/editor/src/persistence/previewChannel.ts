// Rendering or decoding a bad image must never stall (or restart) the journal writer.
// One lazy, disposable worker holds at most one incremental repair between steps.
export function previewChannel(create:()=>Worker){
  let worker:Worker|undefined,serial=0;
  let release:ReturnType<typeof setTimeout>|undefined;
  type Pending={resolve:(value:any)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>};
  const jobs=new Map<number,Pending>();
  function stop(){
    clearTimeout(release);
    worker?.terminate();worker=undefined;
    for(const job of jobs.values()){
      clearTimeout(job.timer);job.reject(Error('Preview worker stopped'));
    }
    jobs.clear();
  }
  function channel(){
    if(worker)return worker;
    const active=worker=create();
    active.onerror=active.onmessageerror=()=>{if(active===worker)stop();};
    active.onmessage=({data})=>{
      const job=jobs.get(data.id);
      if(!job||active!==worker)return;
      clearTimeout(job.timer);jobs.delete(data.id);
      if(!jobs.size)release=setTimeout(stop,20000);
      if(data.ok)job.resolve(data.result);
      else job.reject(Error(data.error||'Preview failed'));
    };
    return active;
  }
  function send<T>(type:'library-thumbnail'|'library-preview-step',args:Record<string,unknown>){
    return new Promise<T>((resolve,reject)=>{
      clearTimeout(release);
      const target=channel(),id=++serial;
      jobs.set(id,{resolve,reject,timer:setTimeout(stop,10000)});
      try{target.postMessage({...args,id,type});}catch{stop();}
    });
  }
  return {send,stop};
}

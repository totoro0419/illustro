import type {RevisionId,SemanticOperation} from '@illustro/core';
import type {ProjectionCheckpointDeltaV2} from './projectionCache';

type Source={
  interacting:boolean; hasPendingStrokes:boolean; deferBackground:boolean; busy:boolean;
  captureProjectionDelta:(revision:string,operations?:readonly SemanticOperation[],base?:RevisionId)=>Promise<ProjectionCheckpointDeltaV2>;
};
type Ports={
  source:()=>Source|null;
  head:()=>RevisionId;
  blocked:()=>boolean;
  editing:()=>boolean;
  store:(delta:ProjectionCheckpointDeltaV2)=>Promise<boolean>;
  stored:(id:RevisionId)=>void;
  changed:()=>void;
  failed?:()=>void;
};
const operationInterval=12,idleMs=800;

// Only an optional replay accelerator. The durable journal must never wait for this queue.
export function projectionSchedule(ports:Ports){
  let timer:ReturnType<typeof setTimeout>|undefined;
  let borrowed:RevisionId|undefined;
  let revision:RevisionId|undefined,operations:SemanticOperation[]=[];
  let busy=false,full=true,count=0,last:number|null=null,cancelled=0;
  let generation=0,seedRequest=0;
  const errors:Array<{at:string;message:string}>=[];
  function cancel(){clearTimeout(timer);timer=undefined;}
  function schedule(delay=idleMs){
    cancel();
    timer=setTimeout(()=>{timer=undefined;void capture();},delay);
  }
  function requireFull(dropBase=false){
    borrowed=undefined;full=true;operations=[];seedRequest++;
    if(dropBase)revision=undefined;
  }
  function reset(){
    cancel();generation++;requireFull(true);operations=[];count=0;last=null;
  }
  // A linked writer can reuse the previous writer's exact image. It has
  // no local tiles yet, so seed its own full cache on the first edit.
  function useSaved(id:RevisionId){cancel();requireFull(true);borrowed=id;}
  function note(batch:readonly SemanticOperation[]){
    borrowed=undefined;
    if(batch.some(op=>op.kind==='layer.snapshot'&&op.parameters.replacesRaster))requireFull();
    // The optional checkpoint must not retain a growing list of brush
    // paths while the journal continues normally under sustained load.
    if(!full&&operations.length+batch.length>operationInterval*4)requireFull();
    if(!full)operations.push(...batch);
    count+=Math.max(1,batch.length);
    schedule(count>=operationInterval?(ports.source()?.hasPendingStrokes?300:0):idleMs);
  }
  async function capture(){
    const source=ports.source();
    if(!source)return;
    if(busy||ports.blocked()||source.interacting){schedule();return;}
    if(ports.editing()&&(source.hasPendingStrokes||source.deferBackground)){schedule(300);return;}
    const id=ports.head();
    if(id===borrowed)return;
    // Revision IDs name immutable content. An Undo/Redo loop can return
    // exactly to the verified checkpoint. Its intermediate dirty areas no
    // longer need GPU readback. A full reseed always overrides this shortcut.
    if(revision===id&&!full){operations=[];count=0;return;}
    const epoch=generation,seed=seedRequest,batch=operations.slice(),startCount=count;
    const active=()=>epoch===generation&&ports.source()===source;
    busy=true;
    try{
      const delta=await source.captureProjectionDelta(id,full?undefined:batch,revision);
      if(!active()||ports.head()!==id||source.busy||!await ports.store(delta)||!active())return;
      // Undo can return to the same revision during a write. A newer full
      // capture request must survive even when the two heads compare equal.
      if(seed!==seedRequest)return;
      revision=id;
      if(ports.head()!==id){requireFull();return;}
      operations.splice(0,batch.length);count-=startCount;full=false;last=Date.now();
      ports.stored(id);
    }catch(error){
      const message=error instanceof Error?error.message:String(error);
      if(!active()||message.includes('stale'))cancelled++;
      else{
        if(message==='Projection checkpoint needs a full seed')requireFull(true);
        ports.failed?.();
        errors.push({at:new Date().toISOString(),message:message.slice(0,240)});
        if(errors.length>12)errors.shift();
      }
    }finally{
      busy=false;
      if(active()&&(ports.head()!==id||operations.length||full))schedule();
      ports.changed();
    }
  }
  return {schedule,capture,note,reset,cancel,requireFull,useSaved,errors,
    get busy(){return busy;},
    get diagnostics(){return {operationInterval,idleMs,opsSinceLast:count,fullSeedPending:full,lastCheckpointAt:last,cancelled,errors};}};
}

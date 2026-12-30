import type {CoreDocument} from '@illustro/core';
import type {PersistenceCoordinator} from './coordinator';
import type {WorkEntry} from './workLibrary';

type Catalog={works:WorkEntry[];lastWorkId:string|null};
type Patch=Partial<Pick<WorkEntry,'favorite'|'catalogFolder'|'catalogTags'|'name'|'updatedAt'|'trashedAt'>>;
function applyEdits(base:Catalog,edits:Map<string,Patch>):Catalog{
  if(!edits.size)return base;
  const works:WorkEntry[]=[];
  for(const entry of base.works){
    const patch=edits.get(entry.documentId);
    if(!patch?.trashedAt)works.push(patch?{...entry,...patch}:entry);
  }
  return {works,lastWorkId:base.lastWorkId&&edits.get(base.lastWorkId)?.trashedAt?null:base.lastWorkId};
}
type Store=Pick<PersistenceCoordinator,'listWorks'|'storeThumbnail'|'repairThumbnail'>;
type Source={drawing:{busy:boolean;captureWorkThumbnail:()=>Promise<Blob>};doc:CoreDocument};
type Ports={
  home:()=>boolean;
  source:()=>Source|null;
  deferPreview:()=>boolean;
  deferRepair:()=>boolean;
  publish:(catalog:Catalog)=>void;
  failed:(error:unknown)=>void;
};

// Derived previews only. No writer, save barrier or editing commands are owned here.
export function workGallery(persistence:Store,ports:Ports){
  let catalog:Catalog={works:[],lastWorkId:null};
  let request=0,epoch=0,preview=0,retries=0;
  let repairTimer:ReturnType<typeof setTimeout>|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  let idle:number|undefined,repairing=false,capturing=false;
  const skipped=new Set<string>();

  // A read started before a successful write can still arrive afterwards.
  // Only overlap with the newest in-flight read needs to be remembered.
  let duringRead:Map<string,Patch>|undefined;
  const edits=new Map<string,Patch>();
  function acknowledge(id:string,patch:Patch){
    for(const map of [edits,duringRead])if(map)map.set(id,{...map.get(id),...patch});
  }
  function commitEdits(){
    catalog=applyEdits(catalog,edits);
    edits.clear();
    return catalog;
  }
  async function list(){
    const ticket=++request,changes=duringRead=new Map<string,Patch>();
    try{
      const result=await persistence.listWorks();
      if(ticket===request){
        catalog=applyEdits(result,changes);
        edits.clear();
      }
      return commitEdits();
    }finally{if(ticket===request)duringRead=undefined;}
  }
  async function refresh(){
    const result=list(),ticket=request;
    try{
      const value=await result;
      if(ticket!==request)return;
      ports.publish(value);repair();
    }catch(error){if(ticket===request)ports.failed(error);}
  }
  function repair(delay=750){
    if(!ports.home()||repairing||repairTimer!==undefined)return;
    const candidate=catalog.works.find(w=>w.thumbnailRevision!==w.revisionId&&!skipped.has(w.documentId+':'+w.revisionId));
    if(!candidate)return;
    const {documentId,revisionId}=candidate,key=documentId+':'+revisionId,generation=epoch;
    repairTimer=setTimeout(async()=>{
      repairTimer=undefined;
      if(!ports.home()||generation!==epoch)return;
      if(ports.deferRepair()||!catalog.works.some(w=>w.documentId===documentId&&w.revisionId===revisionId&&w.thumbnailRevision!==revisionId)){
        repair(800);return;
      }
      repairing=true;
      try{
        const result=await persistence.repairThumbnail(documentId);
        if(generation!==epoch)return;
        if(result.state==='unavailable')skipped.add(key);
        if(result.state==='complete'||result.state==='current')void refresh();
      }catch{
        if(generation===epoch)skipped.add(key);
      }finally{repairing=false;repair(60);}
    },delay);
  }
  function checkpoint(documentId:string,revision:string){
    skipped.delete(documentId+':'+revision);repair(100);
  }
  function cancelPreview(){
    preview++;clearTimeout(timer);timer=undefined;
    if(idle!==undefined)window.cancelIdleCallback?.(idle);
    idle=undefined;
  }
  function reset(){
    epoch++;request++;edits.clear();duringRead=undefined;cancelPreview();clearTimeout(repairTimer);repairTimer=undefined;
    skipped.clear();retries=0;catalog={works:[],lastWorkId:null};
  }
  function schedule(restart=false,delay=120){
    if(restart)retries=0;
    const source=ports.source();if(!source)return;
    cancelPreview();
    const ticket=preview,{doc,drawing}=source;
    const active=()=>{
      const current=ports.source();
      return ticket===preview&&ports.home()&&current?.doc===doc&&current.drawing===drawing;
    };
    const retry=()=>{
      if(active()&&retries<12)schedule(false,Math.min(4000,250*2**Math.min(++retries,4)));
    };
    const run=async()=>{
      if(!active())return;
      idle=undefined;
      if(ports.deferPreview()||capturing||drawing.busy){retry();return;}
      const id=doc.root.documentId,head=doc.head;
      capturing=true;
      try{
        if(!catalog.works.some(w=>w.documentId===id&&w.thumbnailRevision===head)){
          const blob=await drawing.captureWorkThumbnail();
          if(!active()||doc.head!==head)return;
          await persistence.storeThumbnail(id,head,blob);
        }
        if(active()){retries=0;await refresh();}
      }catch{retry();}
      finally{capturing=false;}
    };
    timer=setTimeout(()=>{
      timer=undefined;
      if(!active())return;
      if(typeof window.requestIdleCallback==='function')idle=window.requestIdleCallback(()=>void run(),{timeout:1500});
      else void run();
    },delay);
  }
// A new blank work needs no expensive full-resolution GPU readback.
// A pristine canvas is a solid color, so its preview never needs a new
// OffscreenCanvas/2D graphics context. On software GPUs that allocation was
// blocking the CREATE button for seconds, after the drawing host was ready.
// Both PNGs are exact, 1x1 RGBA images (white and transparent respectively).
const EMPTY_PREVIEW_PNG={
  white:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4////fwAJ+wP99djxmgAAAABJRU5ErkJggg==',
  transparent:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABeqhXUAAAAABJRU5ErkJggg=='
} as const;
async function storeBlankThumbnail(documentId:string,revisionId:string,background:'transparent'|'white'){
  try{
    const png=Uint8Array.from(atob(EMPTY_PREVIEW_PNG[background]),character=>character.charCodeAt(0));
    await persistence.storeThumbnail(documentId,revisionId,new Blob([png],{type:'image/png'}));
  }catch(error){console.warn('Initial thumbnail deferred:',error);}
}
  return {list,refresh,acknowledge,commitEdits,checkpoint,schedule,storeBlankThumbnail,reset};
}

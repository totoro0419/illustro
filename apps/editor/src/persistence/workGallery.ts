import {previewRepairs,needsPreview} from './previewRepairs';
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
  manualFailure?:()=>void;
  status?:(id:string,state:'ready'|'failed'|'updating')=>void;
  failed:(error:unknown)=>void;
};

// Derived previews only. No writer, save barrier or editing commands are owned here.
export function workGallery(persistence:Store,ports:Ports){
  let catalog:Catalog={works:[],lastWorkId:null};
  let request=0,preview=0,retries=0;
  let recent:{id:string;head:string}|undefined;
  let refreshTimer:ReturnType<typeof setTimeout>|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  let idle:number|undefined,capturing=false;
  const repairs=previewRepairs({
    step:(...args)=>persistence.repairThumbnail(...args),
    home:ports.home,defer:ports.deferRepair,failedManually:()=>ports.manualFailure?.(),
    status:(id,state)=>ports.status?.(id,state),
    capture:(work,force)=>{
      const source=ports.source();
      if(!source||source.doc.root.documentId!==work.documentId||source.doc.head!==work.revisionId)return false;
      schedule(true,20,force);return true;
    },
    changed:()=>{
      if(refreshTimer!==undefined)return;
      refreshTimer=setTimeout(()=>{refreshTimer=undefined;if(ports.home())void refresh();},65);
    },
  });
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
        recent=undefined;
        repairs.sync(catalog.works);
      }
      return commitEdits();
    }finally{if(ticket===request)duringRead=undefined;}
  }
  async function refresh(){
    const result=list(),ticket=request;
    try{
      const value=await result;
      if(ticket!==request)return;
      ports.publish(value);
    }catch(error){if(ticket===request)ports.failed(error);}
  }
  function cancelPreview(){
    preview++;clearTimeout(timer);timer=undefined;
    if(idle!==undefined)window.cancelIdleCallback?.(idle);
    idle=undefined;
  }
  function reset(){
    request++;edits.clear();duringRead=undefined;cancelPreview();clearTimeout(refreshTimer);refreshTimer=undefined;
    repairs.reset();recent=undefined;retries=0;catalog={works:[],lastWorkId:null};
  }
  function schedule(restart=false,delay=120,force=false){
    if(restart)retries=0;
    const source=ports.source();if(!source)return;
    cancelPreview();
    const ticket=preview,{doc,drawing}=source;
    const active=()=>{
      const current=ports.source();
      return ticket===preview&&current?.doc===doc&&current.drawing===drawing;
    };
    const retry=()=>{
      if(active()&&retries<5)schedule(false,Math.min(2200,140*2**(++retries)),force);
    };
    const run=async()=>{
      if(!active())return;
      idle=undefined;
      if(ports.deferPreview()||capturing||drawing.busy){retry();return;}
      const id=doc.root.documentId,head=doc.head;
      capturing=true;
      try{
        // The gallery list need not be re-read after every brush movement.
        const current=recent?.id===id?recent.head===head:catalog.works.some(w=>w.documentId===id&&w.revisionId===head&&!needsPreview(w));
        const renew=force||repairs.failed(id);
        if(renew||!current){
          let watchdog:ReturnType<typeof setTimeout>|undefined;
          const blob=await Promise.race([drawing.captureWorkThumbnail(),new Promise<never>((_,reject)=>{
            watchdog=setTimeout(()=>reject(Error('Preview capture timed out')),8000);
          })]).finally(()=>clearTimeout(watchdog));
          if(!active()||doc.head!==head)return;
          if(!await persistence.storeThumbnail(id,head,blob)){retry();return;}
          if(active()){
            recent={id,head};
            if(repairs.saved(id,head))return;
          }
        }
        if(active()){retries=0;if(ports.home()&&(renew||!current))await refresh();}
      }catch{retry();}
      finally{capturing=false;}
    };
    timer=setTimeout(()=>{
      timer=undefined;
      if(!active())return;
      if(typeof window.requestIdleCallback==='function')idle=window.requestIdleCallback(()=>void run(),{timeout:ports.home()?200:1200});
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
  return {list,refresh,acknowledge,commitEdits,checkpoint:repairs.checkpoint,repairPreview:repairs.request,schedule,storeBlankThumbnail,reset};
}

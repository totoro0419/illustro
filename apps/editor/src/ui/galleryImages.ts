import {previewDimensions,type PreviewSize} from '../persistence/previewImages';
import type {WorkEntry} from '../persistence/workLibrary';

export type PreviewStatus='updating'|'failed'|'ready';

type Preview={revision:string;url:string;size:PreviewSize;key:string;pixels:number};
type Ports={
  read:(id:string,revision:string,size:PreviewSize)=>Promise<Blob|null>;
  repair:(id:string,reason:'visible'|'broken')=>void;
  changed:(id:string)=>void;
  visible:(id:string)=>boolean;
};
type Request={key:string;large:boolean;reading:boolean;broken:boolean};
type Status={state:PreviewStatus;timer?:ReturnType<typeof setTimeout>};
export const imageKey=(work:WorkEntry)=>[work.thumbnailRevision,work.thumbnailToken,work.thumbnailVersion].join(':');
const requestKey=(work:WorkEntry)=>work.revisionId+':'+imageKey(work);

async function bounded<T>(result:Promise<T>,ms:number){
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([result,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('Preview timed out')),ms);
    })]);
  }finally{clearTimeout(timer);}
}

async function decode(blob:Blob){
  const {width,height}=await bounded(previewDimensions(blob),4000);
  const url=URL.createObjectURL(blob);
  try{
    const image=new Image();
    image.src=url;
    await bounded(image.decode(),4000);
    if(image.naturalWidth!==width||image.naturalHeight!==height)throw new Error('Invalid preview dimensions');
    return {url,edge:Math.max(width,height),pixels:width*height};
  }catch(error){
    URL.revokeObjectURL(url);
    throw error;
  }
}

// A thumbnail may be replaced without a document edit. Never let an earlier
// read replace its repaired version, or discard the last *decoded* image while
// a different version is being read. No image bytes go through the editor.
export function galleryImages(ports:Ports){
  const images=new Map<string,Preview>();
  const requests=new Map<string,Request>();
  const statuses=new Map<string,Status>();
  function status(id:string,state:PreviewStatus){
    const previous=statuses.get(id);
    if((previous?.state??'ready')===state)return;
    clearTimeout(previous?.timer);
    if(state==='ready')statuses.delete(id);
    else{
      const info:Status={state};
      if(state==='updating'){
        // Even when the persistence worker stops responding, expose retry.
        info.timer=setTimeout(()=>status(id,'failed'),30000);
      }
      statuses.set(id,info);
    }
    ports.changed(id);
  }
  function forget(id:string){
    requests.delete(id);
    clearTimeout(statuses.get(id)?.timer);
    statuses.delete(id);
    const image=images.get(id);
    if(image){URL.revokeObjectURL(image.url);images.delete(id);}
  }
  function sync(works:ReadonlyMap<string,WorkEntry>){
    for(const [id,request] of requests){
      const work=works.get(id);
      if(!work){forget(id);continue;}
      if(request.key!==requestKey(work)){
        requests.delete(id);
        clearTimeout(statuses.get(id)?.timer);
        statuses.delete(id);
      }
    }
    for(const id of images.keys())if(!works.has(id))forget(id);
    for(const id of statuses.keys())if(!works.has(id))forget(id);
  }
  // The card grid can contain thousands of works. Bound retained image URLs
  // as the user scrolls, without evicting the viewport or the resume strip.
  function trim(){
    let pixels=0;
    for(const image of images.values())pixels+=image.pixels;
    for(const [id,image] of images){
      if(images.size<=48&&pixels<=8*1024*1024)break;
      if(ports.visible(id))continue;
      pixels-=image.pixels;
      forget(id);
      ports.changed(id);
    }
  }
  async function load(work:WorkEntry,request:Request){
    if(!work.thumbnailRevision||request.reading)return;
    const id=work.documentId,revision=work.thumbnailRevision;
    request.reading=true;
    const current=()=>requests.get(id)===request;
    const key=imageKey(work);
    const cached=images.get(id);
    let damaged=false;
    async function fetch(size:PreviewSize){
      try{
        const blob=await bounded(ports.read(id,revision,size),5000);
        if(!current())return false;
        if(!blob)throw new Error('Missing preview');
        const {url,edge,pixels}=await decode(blob);
        if(!current()){URL.revokeObjectURL(url);return false;}
        const old=images.get(id);
        images.delete(id);
        // Optional size variants may fall back to the regular image on low storage.
        const actual=size==='tiny'&&(edge>128||edge===1)?'card':size;
        images.set(id,{revision,url,size:actual,key,pixels});
        ports.changed(id);
        if(old)URL.revokeObjectURL(old.url);
        trim();
        return true;
      }catch{damaged=true;return false;}
    }
    try{
      // For a warm refresh prefer the previous image to a temporary downscale.
      if(!cached&&work.thumbnailToken&&Math.max(work.width,work.height)>128)await fetch('tiny');
      if(!current())return;
      const latest=images.get(id);
      const card=latest?.key===key&&latest.size!=='tiny'||await fetch('card');
      if(current()&&work.thumbnailToken&&((!card&&work.thumbnailRevision===work.revisionId)||request.large))await fetch('large');
      if(!current())return;
      if(damaged&&!request.broken){
        request.broken=true;
        if(!statuses.has(id))status(id,'updating');
        ports.repair(id,'broken');
      }
    }finally{request.reading=false;}
  }
  function request(work:WorkEntry,large=false){
    const id=work.documentId,key=requestKey(work);
    const previous=requests.get(id);
    if(previous?.key===key){
      if(large&&!previous.large){
        previous.large=true;
        if(!previous.reading&&!previous.broken&&images.get(id)?.size!=='large')void load(work,previous);
      }
      return;
    }
    const item={key,large,reading:false,broken:false};
    requests.set(id,item);
    if(work.thumbnailRevision!==work.revisionId&&!statuses.has(id))status(id,'updating');
    if(requests.get(id)!==item)return;
    ports.repair(id,'visible');
    if(requests.get(id)===item)void load(work,item);
  }
  function get(work:WorkEntry){
    const image=images.get(work.documentId);
    const stale=image?.revision!==work.revisionId||image.key!==imageKey(work);
    const state=statuses.get(work.documentId)?.state??(stale?'updating':'ready');
    return {image,state,stale};
  }
  return {request,get,status,sync};
}

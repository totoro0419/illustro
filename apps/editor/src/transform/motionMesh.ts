import {minifiedMesh,motionWindow} from './motionWindow';
import type {LayerMask} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import type {Transform} from './geometry';
import type {TransformStage} from './previewStage';
import {followerUnits} from './motionCoverage';

export type MotionLayers=TransformStage['motion']&{mask:LayerMask|undefined;linked:boolean};
export type MotionTextures={
  source:ImageBitmap;sourceWidth:number;sourceHeight:number;x:number;y:number;width:number;height:number;
  stationary:ImageBitmap|undefined;cut:Uint8Array|undefined;
  layers:Omit<MotionLayers,'clip'|'followers'>&{clip:ImageBitmap|undefined;followers:ImageBitmap[]};
};
export type MotionView={left:number;top:number;w:number;d:number;rw:number;rh:number;crop?:{x:number;y:number;width:number;height:number}};
export type MotionRequest={session:number}&(
  {kind:'warm'}|{kind:'open';textures:MotionTextures;mode:Transform['mode']|undefined;view?:MotionView|undefined}|{kind:'close'}|
  {kind:'move';pose:Transform;protection:boolean;view:MotionView}
);
type MotionReply={session:number;kind:'failed'|'ready'|'fallback'|'picture';bitmap?:ImageBitmap};
type Pose={pose:Transform;protection:boolean;view:MotionView;valid:()=>boolean;resolve:(ok:boolean)=>void};

// One worker owns one scratch context. Keep GL startup, uploads and mip
// generation off the input thread. The ordinary transform worker remains
// usable before the first GPU picture, on GL loss and outside device limits.
let shared:Worker|undefined,idle=0,serial=0;
const createMotionWorker=()=>new Worker(new URL('./motion.worker.ts',import.meta.url),{type:'module'});

// Start the small GL context alongside capturing the first transform. No
// source pixels or textures are retained until a warp actually needs it.
export function warmMotion(){
  if(shared||typeof OffscreenCanvas==='undefined'||typeof Worker==='undefined')return;
  try{
    const worker=shared=createMotionWorker();
    const retire=()=>{
      if(shared===worker){worker.terminate();shared=undefined;}
    };
    worker.onerror=e=>{e.preventDefault();retire();};
    worker.postMessage({kind:'warm',session:serial} satisfies MotionRequest);
    idle=window.setTimeout(retire,10000);
  }catch{shared?.terminate();shared=undefined;}
}

function visibleArea(drawing:BrushSurface,width:number,height:number){
  const v=drawing.viewState;
  if(!v)return;
  const corners=[{x:0,y:0},{x:v.cssWidth,y:0},{x:0,y:v.cssHeight},{x:v.cssWidth,y:v.cssHeight}]
    .map(p=>drawing.screenToDocument(p));
  const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y);
  const left=Math.max(0,Math.floor(Math.min(...xs))-2),top=Math.max(0,Math.floor(Math.min(...ys))-2);
  const w=Math.max(1,Math.min(width,Math.ceil(Math.max(...xs))+2)-left);
  const d=Math.max(1,Math.min(height,Math.ceil(Math.max(...ys))+2)-top);
  const scale=Math.min(v.zoom*(devicePixelRatio||1),Math.sqrt(4194304/(w*d)),4096/Math.max(w,d));
  return {left,top,w,d,rw:Math.max(1,Math.ceil(w*scale)),rh:Math.max(1,Math.ceil(d*scale))};
}

// A geometry switch can borrow the exact half-sized canvas already used
// for affine motion. Ask for the original only if the camera or a local
// stretch actually needs level zero.
type MotionSource=HTMLCanvasElement|{width:number;height:number;plane:(half:boolean)=>HTMLCanvasElement};

export function motionMesh(source:MotionSource,x:number,y:number,width:number,height:number,
  drawing:BrushSurface,layers:MotionLayers,fixed?:HTMLCanvasElement,cut?:Uint8Array,first?:Transform){
  if(typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')return;
  // Bound the total mipmapped source set, including cut-out backgrounds
  // and clipping, before taking any snapshots. Larger sets use the worker.
  const mode=first?.mode;
  const area=(c?:MotionSource)=>c?c.width*c.height:0;
  if(layers.followers.length>followerUnits.length)return;
  const texels=area(source)+area(fixed)+area(layers.clip)+layers.followers.reduce((n,c)=>n+area(c),0)+
    ((layers.mask?width*height:0)+(cut?.length??0))/4;
  if(texels>24*1024*1024)return;
  const canvas=document.createElement('canvas'),target=canvas.getContext('bitmaprenderer');
  if(!target)return;
  canvas.dataset.motionMesh='';
  canvas.style.cssText='position:absolute;max-width:none;max-height:none;aspect-ratio:auto;background:transparent;pointer-events:none';
  let worker:Worker;
  try{worker=shared??=createMotionWorker();}
  catch{return;}
  clearTimeout(idle);
  const session=++serial;
  let ready=false,closed=false,opened=false,blocked=false;
  let pending:Pose|undefined,latest:Pose|undefined;
  let lastBox='',meshView:MotionView|undefined;
  const discard=({data}:MessageEvent<MotionReply>)=>data.bitmap?.close();
  function release(retainPicture=false){
    // The bitmap is already owned by the presentation canvas, independent
    // of this worker. A failed context must not remove the last valid pose.
    if(!retainPicture){canvas.remove();canvas.width=canvas.height=1;}
    if(closed)return;
    closed=true;
    pending?.resolve(false);latest?.resolve(false);
    pending=latest=undefined;
    if(worker!==shared||session!==serial)return;
    worker.onmessage=discard;worker.onerror=null;
    if(opened)worker.postMessage({session,kind:'close'});
    idle=window.setTimeout(()=>{
      if(shared===worker&&serial===session){worker.terminate();shared=undefined;}
    },30000);
  }
  function fail(){
    if(closed)return;
    release(true);
    if(worker===shared&&session===serial){worker.terminate();shared=undefined;}

  }
  function send(job:Pose){
    pending=job;
    const {pose,view,protection}=job;
    try{
      worker.postMessage({session,kind:'move',pose,view,protection} satisfies MotionRequest);
    }catch{fail();}
  }
  function resume(){
    if(!ready||pending||!latest)return;
    const next=latest;
    latest=undefined;
    if(next.valid())send(next);
    else next.resolve(false);
  }
  function receive({data}:MessageEvent<MotionReply>){
    const {bitmap}=data;
    if(closed||data.session!==session){bitmap?.close();return;}
    if(data.kind==='failed')return fail();
    if(data.kind==='ready'){ready=true;resume();return;}
    const job=pending;
    if(!job){bitmap?.close();return;}
    // This canvas may still be on screen when the user changes modes.
    // Reject stale jobs before exchanging its pixels, even if the caller
    // also checks the revision when attaching a new canvas.
    if(bitmap&&!blocked&&job.valid()){
      const v=job.view,{crop}=v,rw=crop?.width??v.rw,rh=crop?.height??v.rh;
      const left=v.left+(crop?.x??0)*v.w/v.rw,top=v.top+(crop?.y??0)*v.d/v.rh;
      const w=crop?rw*v.w/v.rw:v.w,d=crop?rh*v.d/v.rh:v.d;
      try{
        if(canvas.width!==rw)canvas.width=rw;
        if(canvas.height!==rh)canvas.height=rh;
        target!.transferFromImageBitmap(bitmap);
        const box=[left,top,w,d,job.pose.interpolation].join(',');
        if(box!==lastBox){
          Object.assign(canvas.style,{left:left+'px',top:top+'px',width:w+'px',height:d+'px',
            imageRendering:job.pose.interpolation==='nearest'?'pixelated':'auto'});
          lastBox=box;
        }
      }catch{bitmap.close();fail();return;}
      job.resolve(true);
    }else{bitmap?.close();job.resolve(false);}
    pending=undefined;blocked=false;
    resume();
  }
  worker.onmessage=receive;
  worker.onerror=e=>{e.preventDefault();fail();};
  // For an exact 2:1 reduction the centre of a bilinear sample falls
  // between the four premultiplied source pixels, just like mip level 1.
  // Never drop a row or column from odd canvases, nor scale a mask.
  let useMip=!!(first&&!fixed&&!layers.mask&&!layers.clip&&!layers.followers.length&&
    area(source)>=2_097_152&&!(source.width%2||source.height%2)&&
    minifiedMesh(visibleArea(drawing,width,height),first));
  async function prepare(){
    let sent=false;
    const snapshots:ImageBitmap[]=[];
    try{
      const copy=async(sheet:MotionSource)=>{
        const half=useMip&&sheet===source;
        const input='plane' in sheet?sheet.plane(half):sheet;
        const native=input.width===sheet.width&&input.height===sheet.height;
        if(!native&&!(half&&input.width*2===sheet.width&&input.height*2===sheet.height))
          throw Error('Motion source extent changed');
        const image=await createImageBitmap(input,half&&native?
          {premultiplyAlpha:'premultiply',resizeWidth:source.width/2,resizeHeight:source.height/2,resizeQuality:'low'}:
          {premultiplyAlpha:'premultiply'});
        if(closed){image.close();throw Error('Closed');}
        snapshots.push(image);
        return image;
      };
      const [picture,clip,followers,stationary]=await Promise.all([
        copy(source),layers.clip&&copy(layers.clip),Promise.all(layers.followers.map(copy)),fixed&&copy(fixed)
      ]);
      if(closed||session!==serial)return;
      const textures={source:picture,sourceWidth:source.width,sourceHeight:source.height,x,y,width,height,stationary,cut,layers:{...layers,clip,followers}};
      worker.postMessage({session,kind:'open',textures,mode,view:meshView} satisfies MotionRequest,snapshots);
      opened=sent=true;
    }catch{fail();}
    finally{if(!sent)for(const image of snapshots)image.close();}
  }
  void prepare();
  return {canvas,release,
    cancel(){
      blocked=!!pending;
      latest?.resolve(false);latest=undefined;
    },
    move(pose:Transform,protection:boolean,valid:()=>boolean,refresh=false,prime=false){
      const trim=!fixed&&(pose.mode==='mesh-grid'||pose.mode==='cage');
      const flat=!fixed&&pose.mode==='affine';
      // A new mode can send its real initial geometry as soon as the
      // texture is ready, before a pen has to wait for the first draw.
      // Interactive moves still use the raster worker during setup.
      const initial=prime&&!opened&&pose===first;
      if(closed||!ready&&!initial&&(!refresh||useMip)&&(opened||!trim&&!flat))return;
      const area=visibleArea(drawing,width,height);
      if(!area)return;
      // The snapshot is asynchronous. Remember the first camera while it
      // is being made so the worker can allocate the right buffer at open.
      const view=trim?motionWindow(area,pose,meshView):area;
      meshView=trim||flat?view:undefined;
      if(!ready&&!initial&&(!refresh||useMip))return;
      if(useMip&&!minifiedMesh(area,pose)){
        // One-way promotion for zoom, mode change, sharp interpolation or
        // a stretched triangle. Use the full source worker in the interim.
        useMip=false;ready=false;blocked=!!pending;
        latest?.resolve(false);latest=undefined;
        void prepare();
        // A camera change has no subsequent drag event to redraw the new
        // crop. Keep exactly the latest camera until the full image arrives.
        if(!refresh)return;
      }
      return new Promise<boolean>(resolve=>{
        const job={pose,view,protection,valid,resolve};
        if(!ready||pending){latest?.resolve(false);latest=job;}
        else send(job);
      });
    }
  };
}

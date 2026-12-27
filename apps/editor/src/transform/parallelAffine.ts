import {CANONICAL_TILE_SIZE as T} from '@illustro/core';
import {denseRaster,inverseTransform,mappedRegion,meshMode,type Point,type Transform} from './geometry';
import {triangles} from './mesh';
import {quadrilateralMapping} from './quadrilateral';
import {mostlyFlat,opaqueInput,packedRGBA,renderBlocks,renderLiquifyBlocks,renderPartition,type Tile} from './resample';
import type {Job} from './affine.worker';
import {shiftBlocks} from './shift';

// This pool lives inside the transform worker. Reuse only immutable
// sources from that session, never caller-owned mutable image arrays.
type Helper={worker:Worker;cache?:{crop:Tile;width:number;height:number;source:WeakRef<Uint8Array>}};
const idle:Helper[]=[];
const opaquePlanes=new WeakMap<Uint8Array,boolean>();
const createHelper=()=>new Worker(new URL('./affine.worker.ts',import.meta.url),{type:'module'});
let expiry:ReturnType<typeof setTimeout>|undefined;
function release(helper:Helper){
  const {worker}=helper;
  worker.onmessage=null;worker.onmessageerror=null;
  if(idle.length>=3){worker.terminate();return;}
  worker.onerror=event=>{
    event.preventDefault();
    const index=idle.indexOf(helper);
    if(index>=0){idle.splice(index,1);worker.terminate();}
  };
  idle.push(helper);
  clearTimeout(expiry);
  expiry=setTimeout(()=>{for(const item of idle.splice(0))item.worker.terminate();},1500);
}

// Begin loading modules while the original's remaining pages are arriving.
// Empty helpers own no image and share the existing size and idle limits.
export function prepareTransformHelpers(width:number,height:number,t:Transform){
  if(width*height<3_000_000||!packedRGBA||t.interpolation!=='bilinear'||
    typeof Worker==='undefined'||navigator.hardwareConcurrency<4||
    ((navigator as Navigator&{deviceMemory?:number}).deviceMemory??4)<4)return;
  if(t.mode==='affine'){
    if(!t.shear&&Math.abs(t.sx)===1&&Math.abs(t.sy)===1&&t.angle%90===0&&
      (t.angle||t.sx<0||t.sy<0||Number.isInteger(t.dx)&&Number.isInteger(t.dy)||
        Math.abs(t.dx)>=width/4||Math.abs(t.dy)>=height/4))return;
  }else{
    if(!meshMode(t.mode)&&t.mode!=='projective'&&t.mode!=='skew')return;
    const region=mappedRegion(t,width,height);
    if(!region||(region.right-region.left)*(region.bottom-region.top)<width*height/2)return;
  }
  try{while(idle.length<3)release({worker:createHelper()});}
  catch{/* The serial implementation also runs without nested workers. */}
}

type Blocks=Array<Uint8Array<ArrayBuffer>|null>;
function place(out:Blocks,blocks:Uint8Array<ArrayBuffer>[],tile:Tile,width:number){
  if(blocks.length!==Math.ceil(tile.w/T)*Math.ceil(tile.h/T))return false;
  const columns=Math.ceil(width/T);
  let i=0;
  for(let y=tile.y;y<tile.y+tile.h;y+=T)for(let x=tile.x;x<tile.x+tile.w;x+=T){
    const block=blocks[i++];
    if(!(block instanceof Uint8Array)||block.byteLength!==T*T*4)return false;
    out[y/T*columns+x/T]=block;
  }
  return true;
}

function partition(job:Job,out:Uint8ClampedArray|Blocks,original:Uint8Array,hit?:Helper){
  return new Promise<void>((resolve,reject)=>{
    const worker=hit?.worker??idle.pop()?.worker??createHelper();
    const failed=()=>{worker.terminate();reject();};
    worker.onerror=e=>{e.preventDefault();failed();};
    worker.onmessageerror=failed;
    worker.onmessage=({data}:MessageEvent<Uint8ClampedArray|Uint8Array<ArrayBuffer>[]|null>)=>{
      const {tile,width}=job;
      if(Array.isArray(out)){
        if(!Array.isArray(data)||!place(out,data,tile,width))return failed();
      }else{
        if(!(data instanceof Uint8ClampedArray)||data.length!==tile.w*tile.h*4)return failed();
        if(tile.w===width)out.set(data,tile.y*width*4);
        else for(let y=0;y<tile.h;y++)out.set(data.subarray(y*tile.w*4,(y+1)*tile.w*4),((y+tile.y)*width+tile.x)*4);
      }
      release({worker,...(job.retain?{cache:{crop:job.crop,width,height:job.height,source:new WeakRef(original)}}:{})});
      resolve();
    };
    try{worker.postMessage(job,job.source?[job.source.buffer]:[]);}catch{failed();}
  });
}

export function planTransformTiles(width:number,height:number,settings:Transform,blocks:boolean,strips=false){
  const inverse=inverseTransform(settings,width,height);
  const patches=meshMode(settings.mode)&&settings.mesh?triangles(settings.mesh.bounds,settings.mesh.controls):null;
  const projected=(settings.mode==='projective'||settings.mode==='skew')&&settings.quadrilateral
    ?quadrilateralMapping(settings.quadrilateral.bounds,settings.quadrilateral.corners,settings.mode).inverse:null;
  const split=(n:number)=>blocks?Math.round(n/(2*T))*T:n>>1;
  const columns=strips?[0,width]:[0,split(width),width];
  const rows=strips?[0,split(height/2),split(height),split(1.5*height),height]:[0,split(height),height];
  const jobs:{tile:Tile;crop:Tile}[]=[];
  for(let row=0;row<rows.length-1;row++)for(let col=0;col<columns.length-1;col++){
    const x=columns[col]!,y=rows[row]!,right=columns[col+1]!,bottom=rows[row+1]!;
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    const include=(p:Point)=>{
      minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);
      minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);
    };
    if(patches){
      // Inverse barycentric interpolation stays within each source
      // triangle. Include every triangle whose target touches the job.
      for(const {source,target:[a,b,c]} of patches){
        if(Math.max(a.x,b.x,c.x)<x-1||Math.min(a.x,b.x,c.x)>right+1||
          Math.max(a.y,b.y,c.y)<y-1||Math.min(a.y,b.y,c.y)>bottom+1)continue;
        // The inverse on a triangle is affine. Intersect its source
        // bounds with the inverse range of the job's rectangle, so a
        // triangle barely touching a job never demands a whole grid cell.
        // The sampler also checks every crop and retries uncropped on error.
        const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y,area=bx*cy-by*cx;
        if(area<=1e-8){for(const p of source)include(p);continue;}
        const [p,q,r]=source;
        let l=Infinity,t=Infinity,u=-Infinity,v=-Infinity;
        for(const i of [x-1,right+1])for(const j of [y-1,bottom+1]){
          const dx=i-a.x,dy=j-a.y,s=(dx*cy-dy*cx)/area,z=(bx*dy-by*dx)/area;
          const px=p.x*(1-s-z)+q.x*s+r.x*z,py=p.y*(1-s-z)+q.y*s+r.y*z;
          l=Math.min(l,px);u=Math.max(u,px);t=Math.min(t,py);v=Math.max(v,py);
        }
        include({x:Math.max(l,Math.min(p.x,q.x,r.x)),y:Math.max(t,Math.min(p.y,q.y,r.y))});
        include({x:Math.min(u,Math.max(p.x,q.x,r.x)),y:Math.min(v,Math.max(p.y,q.y,r.y))});
      }
      if(minX===Infinity)continue;
    }else{
      // A linear fractional map has its extrema at corners only if its
      // denominator keeps the same sign over the complete rectangle.
      let sign=0;
      for(const u of [x,right])for(const v of [y,bottom]){
        if(projected&&'denominator' in projected&&typeof projected.denominator==='function'){
          const d=projected.denominator(u,v);
          if(Math.abs(d)<1e-10||sign&&Math.sign(d)!==sign)return null;
          sign=Math.sign(d);
          include(projected(u,v,false));
        }else include(inverse(u,v));
      }
    }
    const left=Math.max(-1,Math.floor(minX)-2),top=Math.max(-1,Math.floor(minY)-2);
    const w=Math.min(width+1,Math.ceil(maxX)+2)-left;
    const h=Math.min(height+1,Math.ceil(maxY)+2)-top;
    if(!Number.isFinite(w+h))return null;
    if(w<=0||h<=0||strips&&(top>=height||top+h<=0))continue;
    jobs.push({tile:{x,y,w:right-x,h:bottom-y},crop:strips?
      {x:0,y:Math.max(0,top),w:width,h:Math.min(height,top+h)-Math.max(0,top)}:{x:left,y:top,w,h}});
  }
  // Use the original for the largest source partition. The other three
  // jobs retain the old aggregate memory ceiling even with overlapping crops.
  jobs.sort((a,b)=>b.crop.w*b.crop.h-a.crop.w*a.crop.h);
  const first=jobs.shift();
  if(!first||!jobs.length||jobs.reduce((area,j)=>area+j.crop.w*j.crop.h,0)>width*height*(strips?1:1.5))return null;
  return {inverse,first,jobs,strips};
}

export async function parallelAffine(pixels:Uint8Array,width:number,height:number,settings:Transform,immutable=false,transferBlocks=false){
  // Only distribute large fractional moves with substantial overlap.
  // Integer moves and flips already use a single packed copy per pixel.
  const axis=settings.mode==='affine'&&settings.angle===0&&!settings.shear;
  const splitMove=transferBlocks&&axis&&
    settings.sx===1&&settings.sy===1&&settings.interpolation==='bilinear'&&
    (!Number.isInteger(settings.dx)||!Number.isInteger(settings.dy))&&
    width*height>=3_000_000&&Math.min(width,height)>=2*T&&
    Math.abs(settings.dx)<width/4&&Math.abs(settings.dy)<height/4&&
    typeof Worker!=='undefined'&&navigator.hardwareConcurrency>=4&&
    ((navigator as Navigator&{deviceMemory?:number}).deviceMemory??4)>=4;
  if(!splitMove&&transferBlocks&&axis&&
     Math.abs(settings.sx)===1&&Math.abs(settings.sy)===1&&packedRGBA&&pixels.byteOffset%4===0&&
     width*height>=1_000_000&&Math.min(width,height)>=2*T&&pixels.length===width*height*4&&denseRaster(pixels)){
    const moved=shiftBlocks(pixels,width,height,settings);
    if(moved)return moved;
  }
  if(transferBlocks&&settings.mode==='liquify'&&settings.interpolation==='bilinear'&&
    width*height>=1_000_000&&Math.min(width,height)>=2*T&&packedRGBA&&pixels.byteOffset%4===0&&pixels.length===width*height*4)
    return renderLiquifyBlocks(pixels,width,height,settings);
  const affine=settings.mode==='affine';
  if(!affine&&!meshMode(settings.mode)&&settings.mode!=='projective'&&settings.mode!=='skew')return null;
  if(settings.interpolation!=='bilinear'||width*height<3_000_000||!packedRGBA||pixels.byteOffset%4||
    pixels.length!==width*height*4||typeof Worker==='undefined'||navigator.hardwareConcurrency<4||
    !splitMove&&affine&&settings.angle%90===0&&!settings.shear&&Math.abs(settings.sx)===1&&Math.abs(settings.sy)===1)return null;
  if(!denseRaster(pixels))return null;
  if(affine){
    if(!splitMove&&mostlyFlat(new Uint32Array(pixels.buffer,pixels.byteOffset,width*height),width,height,56))return null;
  }else{
    const region=mappedRegion(settings,width,height);
    if(!region||(region.right-region.left)*(region.bottom-region.top)<width*height/2)return null;
  }
  let blocks=transferBlocks&&Math.min(width,height)>=T*2;
  // Horizontal strips give axis-aligned transforms contiguous source
  // rows. Rotation and nonlinear maps retain their tighter 2x2 crops.
  let tasks=height>=4*T&&axis?planTransformTiles(width,height,settings,blocks,true):null;
  tasks??=planTransformTiles(width,height,settings,blocks);
  if(!tasks&&blocks){blocks=false;tasks=planTransformTiles(width,height,settings,false);}
  if(!tasks)return null;
  const out=blocks?new Array<Uint8Array<ArrayBuffer>|null>(Math.ceil(width/T)*Math.ceil(height/T)).fill(null):
    new Uint8ClampedArray(pixels.length);
  // Reserve every reusable crop before assigning a miss to an idle
  // worker. Popping first could discard another partition's cache hit.
  const reuse=immutable&&(affine||blocks)&&typeof WeakRef!=='undefined';
  const requests=tasks.jobs.map(({tile,crop})=>{
    if(reuse){
      const index=idle.findIndex(({cache:h})=>h?.width===width&&h.height===height&&h.source.deref()===pixels&&
        h.crop.x<=crop.x&&h.crop.y<=crop.y&&h.crop.x+h.crop.w>=crop.x+crop.w&&h.crop.y+h.crop.h>=crop.y+crop.h);
      if(index>=0)return {tile,crop,hit:idle.splice(index,1)[0]!};
    }
    return {tile,crop};
  });
  const helpers=requests.map(({tile,crop:requested,hit})=>{
    if(hit)return partition({blocks,retain:true,crop:hit.cache!.crop,tile,width,height,settings},out,pixels,hit);
    let crop=requested;
    // A short adjustment often moves the source footprint only a few
    // pixels. Give each reusable crop a small margin, with a hard 12 MiB
    // cap per helper (three maximum). One-shot requests never opt in.
    let retain=false;
    const strip=tasks.strips;
    if(reuse&&strip){
      const margin=Math.min(32,Math.floor((3*1024*1024/width-crop.h)/2));
      if(margin>=0){
        const y=Math.max(0,crop.y-margin),end=Math.min(height,crop.y+crop.h+margin);
        crop={...crop,y,h:end-y};retain=true;
      }
    }else if(reuse){
      const x=Math.max(-1,crop.x-32),y=Math.max(-1,crop.y-32);
      const w=Math.min(width+1,crop.x+crop.w+32)-x,h=Math.min(height+1,crop.y+crop.h+32)-y;
      if(w*h<=3*1024*1024){crop={x,y,w,h};retain=true;}
    }
    if(strip){
      const source=new Uint8Array(pixels.subarray(crop.y*width*4,(crop.y+crop.h)*width*4));
      return partition({blocks,source,retain,crop,tile,width,height,settings},out,pixels);
    }
    const source=new Uint8Array(crop.w*crop.h*4),left=Math.max(0,crop.x),right=Math.min(width,crop.x+crop.w);
    for(let y=Math.max(0,crop.y);y<Math.min(height,crop.y+crop.h);y++){
      source.set(pixels.subarray((y*width+left)*4,(y*width+right)*4),((y-crop.y)*crop.w+left-crop.x)*4);
    }
    return partition({blocks,source,retain,crop,tile,width,height,settings},out,pixels);
  });
  // The owner participates in the render instead of waiting for a fourth
  // helper. A failed child invalidates the result, never the input.
  let valid=true;
  if(Array.isArray(out)){
    const {tile,crop}=tasks.first;
    const strip=tasks.strips;
    const source=strip?pixels.subarray(crop.y*width*4,(crop.y+crop.h)*width*4):pixels;
    let opaque: boolean|undefined;
    if(immutable&&!strip){
      opaque=opaquePlanes.get(source);
      if(opaque===undefined){
        opaque=opaqueInput(source,width,height);
        opaquePlanes.set(source,opaque);
      }
    }
    valid=place(out,renderBlocks(source,width,height,settings,tasks.inverse,tile,strip?crop:undefined,opaque),tile,width);
  }else renderPartition(pixels,width,height,settings,tasks.inverse,tasks.first.tile,undefined,out);
  const results=await Promise.allSettled(helpers);
  if(!valid||results.some(item=>item.status!=='fulfilled'))return null;
  return Array.isArray(out)?{width,height,blocks:out}:out;
}

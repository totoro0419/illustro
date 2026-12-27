import {denseRaster,inverseTransform,meshMode,type Transform} from './geometry';
import type {Job,Tile} from './affine.worker';

import {triangles} from './mesh';
import {quadrilateralMapping} from './quadrilateral';
import {renderTransformTile} from './resample';

// Affine and same-sign projective mappings take extrema on the
// rectangle corners. A valid mesh is a union of affine triangles.
// Keep a conservative source envelope, including a bilinear guard.
export function planTransformTiles(width:number,height:number,t:Transform){
  const mesh=meshMode(t.mode)&&t.mesh?triangles(t.mesh.bounds,t.mesh.controls):undefined;
  const quad=(t.mode==='projective'||t.mode==='skew')&&t.quadrilateral?
    quadrilateralMapping(t.quadrilateral.bounds,t.quadrilateral.corners,t.mode):undefined;
  if(t.mode!=='affine'&&!mesh&&!quad)return;
  const inverse=mesh?undefined:quad?.inverse??inverseTransform(t,width,height);
  const strips=t.mode==='affine'&&!t.angle&&!t.shear,cols=strips?1:2,rows=4/cols;
  const jobs:{tile:Tile;crop:Tile}[]=[];
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    const x=Math.floor(col*width/cols),y=Math.floor(row*height/rows);
    const right=Math.floor((col+1)*width/cols),bottom=Math.floor((row+1)*height/rows);
    let loX=Infinity,loY=Infinity,hiX=-Infinity,hiY=-Infinity;
    const include=(px:number,py:number)=>{
      loX=Math.min(loX,px);loY=Math.min(loY,py);hiX=Math.max(hiX,px);hiY=Math.max(hiY,py);
    };
    if(mesh){
      for(const {source,target} of mesh){
        if(target.every(p=>p.x<x-1)||target.every(p=>p.x>right+1)||
           target.every(p=>p.y<y-1)||target.every(p=>p.y>bottom+1))continue;
        for(const p of source)include(p.x,p.y);
      }
      if(loX===Infinity)continue;
    }else{
      let sign=0;
      for(const px of [x,right])for(const py of [y,bottom]){
        if(quad){
          const w=quad.inverseWeight!(px,py);
          if(!Number.isFinite(w)||Math.abs(w)<1e-8||sign&&Math.sign(w)!==sign)return;
          sign=Math.sign(w);
        }
        const p=quad?quad.inverse(px,py,false):inverse!(px,py);
        include(p.x,p.y);
      }
    }
    if(!Number.isFinite(loX+hiX+loY+hiY))return;
    const left=strips?0:Math.max(-1,Math.floor(loX)-2),top=Math.max(-1,Math.floor(loY)-2);
    const w=strips?width:Math.min(width+1,Math.ceil(hiX)+2)-left;
    const h=Math.min(height+1,Math.ceil(hiY)+2)-top;
    if(w<=0||h<=0)continue;
    jobs.push({tile:{x,y,w:right-x,h:bottom-y},crop:{x:left,y:top,w,h}});
  }
  // Render the largest crop in this worker using the existing source.
  // Transfer only the other three crops. This also saves one worker startup.
  jobs.sort((a,b)=>b.crop.w*b.crop.h-a.crop.w*a.crop.h);
  const first=jobs.shift();
  if(!first||!jobs.length||jobs.reduce((area,j)=>area+j.crop.w*j.crop.h,0)>width*height*1.5)return;
  return {first,jobs};
}

export async function parallelAffine(pixels:Uint8Array,width:number,height:number,settings:Transform){
  const affine=settings.mode==='affine';
  if(!affine&&!meshMode(settings.mode)&&settings.mode!=='projective'&&settings.mode!=='skew')return null;
  if(settings.interpolation!=='bilinear'||width*height<3_000_000||
    pixels.byteOffset%4||pixels.length!==width*height*4||typeof Worker==='undefined'||navigator.hardwareConcurrency<4||
    (affine&&!settings.angle&&!settings.shear&&settings.sx===1&&settings.sy===1&&Number.isInteger(settings.dx)&&Number.isInteger(settings.dy)))return null;
  // Keep the existing empty-band skipping path for sparse layers.
  if(!denseRaster(pixels))return null;
  // Flat artwork can be copied a block at a time. Avoid duplicating the
  // whole canvas into four workers when that is likely cheaper than IPC.
  // This probe chooses scheduling only; resampling checks every texel.
  if(affine&&width>=32&&height>=32&&!(pixels.byteOffset%4)){
    const words=new Uint32Array(pixels.buffer,pixels.byteOffset,width*height);
    let flat=0;
    for(let i=0;i<64;i++){
      const at=Math.floor(i*(words.length-31*width-32)/64);
      if(words[at]===words[at+1]&&words[at]===words[at+31]&&words[at]===words[at+31*width])flat++;
    }
    if(flat>56)return null;
  }
  const plan=planTransformTiles(width,height,settings);
  if(!plan)return null;
  const {first,jobs}=plan;
  const workers:Worker[]=[];
  try{
    const out=new Uint8ClampedArray(pixels.length);
    const join=(tile:Tile,data:Uint8ClampedArray)=>{
      if(tile.w===width)out.set(data,tile.y*width*4);
      else for(let y=0;y<tile.h;y++)out.set(data.subarray(y*tile.w*4,(y+1)*tile.w*4),((y+tile.y)*width+tile.x)*4);
    };
    const pending=jobs.map(({tile,crop})=>new Promise<void>((resolve,reject)=>{
      const worker=new Worker(new URL('./affine.worker.ts',import.meta.url),{type:'module'});
      workers.push(worker);
      worker.onerror=e=>{e.preventDefault();reject(e);};
      worker.onmessageerror=reject;
      worker.onmessage=({data}:MessageEvent<Uint8ClampedArray>)=>{
        if(!(data instanceof Uint8ClampedArray)||data.length!==tile.w*tile.h*4)return reject();
        join(tile,data);
        worker.terminate();
        resolve();
      };
      const source=new Uint8Array(crop.w*crop.h*4),left=Math.max(0,crop.x),right=Math.min(width,crop.x+crop.w);
      if(crop.x===0&&crop.w===width){
        const top=Math.max(0,crop.y),bottom=Math.min(height,crop.y+crop.h);
        source.set(pixels.subarray(top*width*4,bottom*width*4),(top-crop.y)*width*4);
      }else for(let y=Math.max(0,crop.y);y<Math.min(height,crop.y+crop.h);y++){
        source.set(pixels.subarray((y*width+left)*4,(y*width+right)*4),((y-crop.y)*crop.w+left-crop.x)*4);
      }
      worker.postMessage({source,crop,tile,width,height,settings} satisfies Job,[source.buffer]);
    }));
    const {tile}=first;
    const direct=tile.w===width;
    const result=direct?out.subarray(tile.y*width*4,(tile.y+tile.h)*width*4):new Uint8ClampedArray(tile.w*tile.h*4);
    renderTransformTile(pixels,result,width,height,inverseTransform(settings,width,height),settings,tile,{x:0,y:0,w:width,h:height});
    if(!direct)join(tile,result);
    await Promise.all(pending);
    return out;
  }catch{return null;}
  finally{for(const worker of workers)worker.terminate();}
}

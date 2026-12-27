import {denseRaster,inverseTransform,type Transform} from './geometry';
import type {Job,Tile} from './affine.worker';

export async function parallelAffine(pixels:Uint8Array,width:number,height:number,settings:Transform){
  if(settings.mode!=='affine'||settings.interpolation!=='bilinear'||width*height<3_000_000||
    pixels.length!==width*height*4||typeof Worker==='undefined'||navigator.hardwareConcurrency<4||
    (!settings.angle&&!settings.shear&&settings.sx===1&&settings.sy===1))return null;
  // Keep the existing empty-band skipping path for sparse layers.
  if(!denseRaster(pixels))return null;
  // Flat artwork can be copied a block at a time. Avoid duplicating the
  // whole canvas into four workers when that is likely cheaper than IPC.
  // This probe chooses scheduling only; resampling checks every texel.
  if(width>=32&&height>=32&&!(pixels.byteOffset%4)){
    const words=new Uint32Array(pixels.buffer,pixels.byteOffset,width*height);
    let flat=0;
    for(let i=0;i<64;i++){
      const at=Math.floor(i*(words.length-31*width-32)/64);
      if(words[at]===words[at+1]&&words[at]===words[at+31]&&words[at]===words[at+31*width])flat++;
    }
    if(flat>56)return null;
  }
  const inverse=inverseTransform(settings,width,height);
  const columns=[0,width>>1,width],rows=[0,height>>1,height];
  const jobs:{tile:Tile;crop:Tile}[]=[];
  let area=0;
  for(let row=0;row<2;row++)for(let col=0;col<2;col++){
    const x=columns[col]!,y=rows[row]!,right=columns[col+1]!,bottom=rows[row+1]!;
    // Affine extrema occur at corners. Allow an extra pixel for rounding.
    const corners=[inverse(x,y),inverse(right,y),inverse(x,bottom),inverse(right,bottom)];
    const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y);
    const left=Math.max(-1,Math.floor(Math.min(...xs))-2),top=Math.max(-1,Math.floor(Math.min(...ys))-2);
    const w=Math.min(width+1,Math.ceil(Math.max(...xs))+2)-left;
    const h=Math.min(height+1,Math.ceil(Math.max(...ys))+2)-top;
    if(!Number.isFinite(w+h))return null;
    if(w<=0||h<=0)continue;
    area+=w*h;
    jobs.push({tile:{x,y,w:right-x,h:bottom-y},crop:{x:left,y:top,w,h}});
  }
  if(jobs.length<2||area>width*height*1.75)return null;
  const workers:Worker[]=[];
  try{
    const out=new Uint8ClampedArray(pixels.length);
    await Promise.all(jobs.map(({tile,crop})=>new Promise<void>((resolve,reject)=>{
      const worker=new Worker(new URL('./affine.worker.ts',import.meta.url),{type:'module'});
      workers.push(worker);
      worker.onerror=e=>{e.preventDefault();reject(e);};
      worker.onmessageerror=reject;
      worker.onmessage=({data}:MessageEvent<Uint8ClampedArray>)=>{
        if(!(data instanceof Uint8ClampedArray)||data.length!==tile.w*tile.h*4)return reject();
        for(let y=0;y<tile.h;y++)out.set(data.subarray(y*tile.w*4,(y+1)*tile.w*4),((y+tile.y)*width+tile.x)*4);
        worker.terminate();
        resolve();
      };
      const source=new Uint8Array(crop.w*crop.h*4),left=Math.max(0,crop.x),right=Math.min(width,crop.x+crop.w);
      for(let y=Math.max(0,crop.y);y<Math.min(height,crop.y+crop.h);y++){
        source.set(pixels.subarray((y*width+left)*4,(y*width+right)*4),((y-crop.y)*crop.w+left-crop.x)*4);
      }
      worker.postMessage({source,crop,tile,width,height,settings} satisfies Job,[source.buffer]);
    })));
    return out;
  }catch{return null;}
  finally{for(const worker of workers)worker.terminate();}
}

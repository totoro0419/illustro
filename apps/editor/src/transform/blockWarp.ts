import type {Point,Transform} from './geometry';
import {meshGrid} from './mesh';
import {meshFootprint,stablePatches,type Patches} from './meshTiles';
import type {Inverse,Tile} from './resample';
import {quadFootprint} from './quadTiles';
import {warpKernel} from './warpKernel';

type Kernel={
  memory:WebAssembly.Memory;
  input:WebAssembly.Global;
  output:WebAssembly.Global;
  params:WebAssembly.Global;
  init:()=>void;
  warp:(x:number,y:number,w:number,h:number,l:number,t:number,sw:number,sh:number,count:number)=>number;
};
function load(){
  try{
    const bytes=Uint8Array.from(atob(warpKernel),ch=>ch.charCodeAt(0));
    const k=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as Kernel;
    k.init();
    const buffer=k.memory.buffer;
    return {
      input:new Uint32Array(buffer,k.input.value,512*512),
      output:new Uint8Array(buffer,k.output.value,256*256*4),
      params:new Float64Array(buffer,k.params.value,64*17),
      warp:k.warp
    };
  }catch{return null;}
}
// One fixed 1.3125 MiB scratch area per worker. A render is synchronous
// and returns a separately owned block. Neither surface can alias the pool.
let kernel:ReturnType<typeof load>|undefined;

function meshLimits(patches:Patches,width:number,height:number){
  const {left,right,top,bottom,level,cellX,cellY}=meshGrid(patches.flatMap(p=>p.target));
  // Match the scalar grid's candidate list exactly at a shared edge.
  // Rounded grid boundaries may be either side of a pixel centre.
  const breaks=(lower:number,upper:number,n:number,cell:(x:number)=>number)=>{
    const indices=[Math.max(0,Math.ceil(lower-.5))];
    let p=indices[0]!;
    for(let i=0;i<level;i++){
      while(p<n&&p+.5<=upper&&cell(p+.5)===i)p++;
      indices.push(p);
    }
    return indices;
  };
  const xs=breaks(left,right,width,cellX),ys=breaks(top,bottom,height,cellY);
  return patches.map(({target:[a,b,c]})=>{
    const l=Math.min(a.x,b.x,c.x),r=Math.max(a.x,b.x,c.x);
    const t=Math.min(a.y,b.y,c.y),b1=Math.max(a.y,b.y,c.y);
    return {
      x0:Math.max(xs[cellX(l)]!,Math.floor(l-1)),x1:Math.min(xs[cellX(r)+1]!,Math.ceil(r+1)),
      y0:Math.max(ys[cellY(t)]!,Math.floor(t-1)),y1:Math.min(ys[cellY(b1)+1]!,Math.ceil(b1+1))
    };
  });
}

// On a photograph the existing split affine loops are generally faster.
// Probe adjacent source quads to select a kernel, never to decide colour.
function repeatedQuads(words:Uint32Array,w:number,h:number){
  if(w<2||h<2)return false;
  let same=0;
  for(let i=0;i<64;i++){
    const x=Math.floor(((i*37%64)+.5)*(w-1)/64),y=Math.floor((i+.5)*(h-1)/64);
    const p=y*w+x;
    if(words[p]===words[p+1]&&words[p]===words[p+w]&&words[p]===words[p+w+1])same++;
  }
  return same>=32;
}

function stationary({source:[p,q,r],target:[a,b,c]}:Patches[number]){
  return a.x===p.x&&a.y===p.y&&b.x===q.x&&b.y===q.y&&c.x===r.x&&c.y===r.y;
}

// Without helper workers the contiguous JS mapper is competitive on a
// fully distorted photograph. Prefer blocks for stationary grid regions
// and broad areas of repeated colour where the kernel can skip samples.
export function preferSerialWarp(bytes:Uint8Array,width:number,height:number,t:Transform,inverse:Inverse){
  if(Math.max(width,height)>32768||typeof WebAssembly==='undefined')return false;
  const {patches,projection}=inverse;
  if(patches){
    if(patches.length>128||!stablePatches(patches))return false;
    if(t.mesh?.controls.kind==='grid'&&patches.filter(stationary).length*2>=patches.length)return true;
  }else if(!projection&&(t.mode!=='affine'||t.angle%90===0))return false;
  return repeatedQuads(new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.length/4),width,height);
}

export function blockWarp(bytes:Uint8Array,width:number,height:number,t:Transform,inverse:Inverse,crop:Tile){
  if(t.interpolation!=='bilinear'||Math.max(width,height)>32768)return;
  const words=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
  const {patches,projection}=inverse;
  const quad=projection?quadFootprint(projection,width,height):undefined;
  if(projection&&!quad)return;
  if(patches){
    if(patches.length>128||!stablePatches(patches))return;
  }else if(!quad&&(t.mode!=='affine'||t.angle%90===0||!repeatedQuads(words,crop.w,crop.h)))return;
  if(kernel===undefined)kernel=load();
  if(!kernel)return;
  const {input,output,params,warp}=kernel;
  const limits=patches?meshLimits(patches,width,height):undefined;
  const radians=t.angle*Math.PI/180;
  const affine=patches?undefined:[t.cx,t.cy,t.dx,t.dy,t.sx,t.sy,Math.cos(radians),Math.sin(radians),t.shear];
  return (x:number,y:number,w:number,h:number)=>{
    if(!kernel)return;
    const right=x+w,bottom=y+h;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,count=0;
    const include=(p:Point)=>{
      minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);
      maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);
    };
    if(patches&&limits){
      meshFootprint(patches,x,y,right,bottom,include,index=>{
        const {x0,x1,y0,y1}=limits[index]!;
        if(x0>=right||x1<=x||y0>=bottom||y1<=y||x0>=x1||y0>=y1)return;
        if(++count>64)return;
        const {source:[p,q,r],target:[a,b,c]}=patches[index]!;
        const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y;
        // An unchanged grid triangle is an axis-aligned half rectangle.
        // Signal the identity map by the sign of its positive determinant.
        const exact=t.mesh?.controls.kind==='grid'&&stationary(patches[index]!);
        params.set([a.x,a.y,bx,by,cx,cy,(exact?-1:1)*(bx*cy-by*cx),p.x,p.y,q.x,q.y,r.x,r.y,
          Math.max(x,x0),Math.min(right,x1),Math.max(y,y0),Math.min(bottom,y1)],17*(count-1));
      });
      if(!count)return new Uint8Array(output.length);
      if(count>64)return;
    }else if(quad&&projection){
      if(!quad(x,y,right,bottom,include))return;
      if(minX===Infinity)return new Uint8Array(output.length);
      const {matrix,box,minX:l,minY:u,maxX:r,maxY:b}=projection;
      count=projection.kind==='free'?-2:-1;
      params.set([...matrix,l,u,r,b,box.x,box.y,box.width,box.height,width,height]);
    }else{
      params.set(affine!);
      include(inverse(x,y));include(inverse(right,y));
      include(inverse(x,bottom));include(inverse(right,bottom));
    }

    // Include both bilinear neighbours. Unexpected or very wide footprints
    // fall back to the ordinary row sampler, including any crop retry.
    const l=Math.floor(minX)-2,u=Math.floor(minY)-2;
    const sw=Math.ceil(maxX)+2-l,sh=Math.ceil(maxY)+2-u;
    if(!(sw>0&&sh>0&&sw*sh<=input.length))return;
    const x0=Math.max(0,l),y0=Math.max(0,u),x1=Math.min(width,l+sw),y1=Math.min(height,u+sh);
    if(x0>=x1||y0>=y1)return new Uint8Array(output.length);
    if(crop.x>x0||crop.y>y0||crop.x+crop.w<x1||crop.y+crop.h<y1)return;
    if(x0>l||y0>u||x1<l+sw||y1<u+sh)input.fill(0,0,sw*sh);
    for(let j=y0;j<y1;j++){
      const at=(j-crop.y)*crop.w+x0-crop.x;
      input.set(words.subarray(at,at+x1-x0),(j-u)*sw+x0-l);
    }
    if(count||w<256||h<256)output.fill(0);
    try{
      if(!warp(x,y,w,h,l,u,sw,sh,count))return output.slice();
    }catch{
      // A failed instance must never own the only path to a committed edit.
      kernel=null;
    }
  };
}

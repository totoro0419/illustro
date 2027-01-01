import {decodeMaskTile,layerMaskTile,samplePixelMask} from '@illustro/brush-rt';
import {warpBands,type Inverse} from './resample';
import {MASK_TILE_SIZE,transformLayerMask,validateLayerMask,vectorMaskCoverage,type LayerMask,type PixelLayerMask} from '@illustro/core';
import {cornerMode,inverseTransform,meshMode,type Transform} from './geometry';
import {quadrilateralMapping} from './quadrilateral';
import {liquifyMapping} from './liquify';
import {meshMapping} from './mesh';
import type {MaskData} from '../selection/mask';

export function transformLinkedMask(mask:LayerMask,settings:Transform,width:number,height:number):LayerMask{
  const t=settings;
  if(t.mode==='affine'&&t.angle%360===0&&t.shear===0&&t.sx>0&&t.sy>0)
    return transformLayerMask(mask,t.sx,t.sy,t.dx+t.cx*(1-t.sx),t.dy+t.cy*(1-t.sy));
  const cos=Math.cos(t.angle*Math.PI/180),sin=Math.sin(t.angle*Math.PI/180);
  const mesh=mask.shape!=='pixels'&&meshMode(t.mode)&&t.mesh?meshMapping(t.mesh.bounds,t.mesh.controls):null;
  if(mask.shape!=='pixels'&&(t.mode==='perspective'||t.mode==='affine'||t.mode==='liquify'||cornerMode(t.mode)||mesh)){
    const points=mask.shape==='path'?mask.points:mask.shape==='rectangle'?[
      {x:mask.x,y:mask.y},{x:mask.x+mask.width,y:mask.y},
      {x:mask.x+mask.width,y:mask.y+mask.height},{x:mask.x,y:mask.y+mask.height}
    ]:Array.from({length:128},(_,i)=>{
      const theta=2*Math.PI*i/128;
      return {x:mask.x+(1+Math.cos(theta))*mask.width/2,y:mask.y+(1+Math.sin(theta))*mask.height/2};
    });
    const quad=cornerMode(t.mode)&&t.quadrilateral?quadrilateralMapping(t.quadrilateral.bounds,t.quadrilateral.corners,t.mode):null;
    const liquify=t.mode==='liquify'?liquifyMapping(t.liquify??[]):null;
    if(quad||mesh||liquify){
      const source=t.mode==='free'||mesh||liquify?points.flatMap((a,index)=>{
        const b=points[(index+1)%points.length]!;
        const steps=Math.min(Math.max(1,Math.floor(4096/points.length)),Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/12)));
        return Array.from({length:steps},(_,i)=>({x:a.x+(b.x-a.x)*i/steps,y:a.y+(b.y-a.y)*i/steps}));
      }):points;
      const mapping=quad??mesh??liquify!;
      const mapped=source.map(point=>{
        const result=mapping.forward(point.x,point.y);
        if(result&&Number.isFinite(result.x)&&Number.isFinite(result.y))return result;
        if(liquify)return null;
        if(mesh)throw Error('マスクの一部が網目の変形範囲外です。マスクを連動させないか、網目の範囲を広げてください。');
        throw Error('マスクが遠近変形の範囲外にあります。');
      });
      if(mapped.every(point=>point!==null))return {...mask,shape:'path',points:mapped};
    }else return {...mask,shape:'path',points:points.map(point=>{
      const x=point.x-t.cx,y=point.y-t.cy,divisor=t.mode==='perspective'?1+t.perspective*y/height:1;
      if(divisor<=.0001)throw Error('マスクが遠近変形の範囲外にあります。');
      const u=(t.sx*x+t.shear*y)/divisor,v=t.sy*y/divisor;
      return {x:u*cos-v*sin+t.cx+t.dx,y:u*sin+v*cos+t.cy+t.dy};
    })};
  }
  if(mask.shape!=='pixels'&&t.mode!=='liquify')throw Error('曲げる前に、連動した形のマスクを解除するかピクセルマスクに切り替えてください。');
  const mapping=cornerMode(t.mode)&&t.quadrilateral?quadrilateralMapping(t.quadrilateral.bounds,t.quadrilateral.corners,t.mode):null;
  const inverse:Inverse=mapping?(x,y)=>mapping.inverse(x,y,false):inverseTransform(t,width,height);
  // Linked masks can extend outside the transformed layer's original
  // bounds. Unlike the image sampler, projective mask rows have no clip.
  const rows=mapping&&'rows' in mapping.inverse&&typeof mapping.inverse.rows==='function'?
    mapping.inverse.rows(0,width,1,false):inverse.rows?.(0,width,1);
  const tiles:Record<string,string>={};
  const raw={...mask,enabled:true,density:1,inverted:false};
  const table=raw.shape==='pixels'?maskTable(raw):null;
  const sample=table?.sample??((x:number,y:number)=>!Number.isFinite(x)||!Number.isFinite(y)?255:
    raw.shape==='pixels'?samplePixelMask(raw,x,y):Math.round(vectorMaskCoverage(raw,x,y)*255));
  const bands=t.mode==='liquify'?warpBands(t.liquify??[],width,height,1,1):null;
  const affine=t.mode==='affine'?{xx:new Float64Array(width),yx:new Float64Array(width)}:null;
  if(affine)for(let x=0;x<width;x++){
    const dx=x+.5-t.cx-t.dx;
    affine.xx[x]=dx*cos;affine.yx[x]=-dx*sin;
  }
  const size=MASK_TILE_SIZE,stride=size*size,columns=Math.ceil(width/size);
  // A single horizontal strip is enough to consume shared mesh/projective
  // coordinates and emit the original 64x64 row-major mask encoding.
  const strip=new Uint8Array(stride*columns),words=new Uint32Array(strip.buffer);
  const kind=new Int16Array(columns);
  for(let y=0;y<height;y+=size){
    const h=Math.min(size,height-y);
    strip.fill(255);
    // -1 inverse-map, -2 unchanged warp, 0..255 uniform coverage.
    kind.fill(bands?-2:-1);
    if(bands)for(let j=y>>5;j<(y>>5)+2;j++){
      for(const span of bands[j]??[])kind.fill(-1,span.start>>6,Math.ceil(span.end/size));
    }
    if(table)for(let i=0;i<columns;i++){
      const x=i*size,w=Math.min(size,width-x);
      if(t.mode==='affine')kind[i]=table.uniform(x,y,w,h,inverse);
      else if(kind[i]===-2){const alpha=table.uniform(x,y,w,h);if(alpha!==-1)kind[i]=alpha;}
      if(kind[i]!>=0&&kind[i]!==255){
        const offset=i*stride;
        for(let row=offset;row<offset+h*size;row+=size)strip.fill(kind[i]!,row,row+w);
      }
    }
    for(let row=0;row<h;row++){
      const py=y+row+.5,dy=py-t.cy-t.dy,xy=dy*sin,yy=dy*cos;
      rows?.fill(py);
      for(let i=0;i<columns;i++){
        const status=kind[i]!;
        if(status>=0)continue;
        const x=i*size,end=Math.min(width,x+size),offset=i*stride+row*size-x;
        if(rows){
          const {xx,yy}=rows;
          for(let u=x;u<end;u++)strip[offset+u]=sample(xx[u]!,yy[u]!);
        }else if(affine){
          for(let u=x;u<end;u++){
            const v=(affine.yx[u]!+yy)/t.sy;
            strip[offset+u]=sample((affine.xx[u]!+xy-t.shear*v)/t.sx+t.cx,v+t.cy);
          }
        }else if(status===-2){
          for(let u=x;u<end;u++)strip[offset+u]=sample(u+.5,py);
        }else for(let u=x;u<end;u++){
          const p=inverse(u+.5,py);
          strip[offset+u]=sample(p.x,p.y);
        }
      }
    }
    for(let i=0;i<columns;i++){
      if(kind[i]===255)continue;
      const offset=i*stride,value=strip[offset]!,packed=(value*0x01010101)>>>0;
      let j=offset/4;
      const end=j+stride/4;
      while(j<end&&words[j]===packed)j++;
      if(j===end&&value===255)continue;
      tiles[i+','+y/size]=j===end?value.toString(16).padStart(2,'0'):encode(strip.subarray(offset,offset+stride));
    }
  }
  return {...mask,shape:'pixels',x:0,y:0,scaleX:1,scaleY:1,tiles};
}

function encode(bytes:Uint8Array&{toBase64?:()=>string}){
  return bytes.toBase64?.()??btoa(String.fromCharCode.apply(null,bytes as unknown as number[]));
}

// Index compressed tiles once. Negative entries are solid (-1 - alpha),
// positive offsets refer only to mixed tiles. Widely separated or very
// large masks retain the bounded decoder rather than expanding their span.
function maskTable(mask:PixelLayerMask){
  const {x,y,scaleX,scaleY,tiles}=mask,size=MASK_TILE_SIZE;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,mixed=0;
  const keys=Object.keys(tiles);
  for(const key of keys){
    const [u=0,v=0]=key.split(',').map(Number);
    left=Math.min(left,u);top=Math.min(top,v);right=Math.max(right,u+1);bottom=Math.max(bottom,v+1);
    if(tiles[key]!.length>2)mixed++;
  }
  if(!keys.length)return {sample:()=>255,uniform:()=>255};
  const cols=right-left,rows=bottom-top;
  if(cols*rows>65536||mixed>4096){
    // Do not allocate in proportion to a far-away tile, or decode a
    // highly textured 8K mask all at once. Adjacent samples usually
    // stay in one 64px tile, even when the mask is mirrored or rotated.
    let lastX=NaN,lastY=NaN,last:Uint8Array|null=null;
    const sample=(px:number,py:number)=>{
      if(!Number.isFinite(px)||!Number.isFinite(py))return 255;
      const u=Math.floor((px-x)/scaleX),v=Math.floor((py-y)/scaleY);
      const tx=Math.floor(u/size),ty=Math.floor(v/size);
      if(lastX!==tx||lastY!==ty){
        lastX=tx;lastY=ty;last=decodeMaskTile(tiles,tx+','+ty);
      }
      return last?.[(v-ty*size)*size+u-tx*size]??255;
    };
    return {sample,uniform:()=>-1};
  }
  const index=new Int32Array(cols*rows).fill(-256),data=new Uint8Array(mixed*size*size);
  let offset=0;
  for(const key of keys){
    const [u=0,v=0]=key.split(',').map(Number);
    if(key!==u+','+v)continue;
    const at=(v-top)*cols+u-left,encoded=tiles[key]!;
    if(encoded.length===2)index[at]=-1-parseInt(encoded,16);
    else{
      data.set(decodeMaskTile(tiles,key)!,offset);index[at]=offset;offset+=size*size;
    }
  }
  const minX=left*size,minY=top*size,maxX=right*size,maxY=bottom*size;
  const sample=(px:number,py:number)=>{
    const u=Math.floor((px-x)/scaleX),v=Math.floor((py-y)/scaleY);
    if(!(u>=minX&&u<maxX&&v>=minY&&v<maxY))return 255;
    const i=index[((v-minY)>>6)*cols+((u-minX)>>6)]!;
    return i<0?-1-i:data[i+(v&63)*size+(u&63)]!;
  };
  const uniform=(u:number,v:number,w:number,h:number,inverse?:Inverse)=>{
    let l=u,r=u+w-1,t=v,b=v+h-1;
    if(inverse){
      const a=inverse(u,v),p=inverse(u+w,v),q=inverse(u,v+h),z=inverse(u+w,v+h);
      l=Math.min(a.x,p.x,q.x,z.x)-1;r=Math.max(a.x,p.x,q.x,z.x)+1;
      t=Math.min(a.y,p.y,q.y,z.y)-1;b=Math.max(a.y,p.y,q.y,z.y)+1;
    }else{l+=.5;r+=.5;t+=.5;b+=.5;}
    const startX=Math.floor((l-x)/scaleX/size),endX=Math.floor((r-x)/scaleX/size);
    const startY=Math.floor((t-y)/scaleY/size),endY=Math.floor((b-y)/scaleY/size);
    if(endX<left||startX>=right||endY<top||startY>=bottom)return 255;
    if(startX<left||endX>=right||startY<top||endY>=bottom||(endX-startX+1)*(endY-startY+1)>64)return -1;
    const first=index[(startY-top)*cols+startX-left]!;
    if(!(first<0))return -1;
    for(let j=startY;j<=endY;j++)for(let i=startX;i<=endX;i++)
      if(index[(j-top)*cols+i-left]!==first)return -1;
    return -1-first;
  };
  return {sample,uniform};
}

export function readSelectionMask(mask:PixelLayerMask,width:number,height:number):MaskData{
  const alpha=new Uint8Array(width*height);
  // A saved selection is sampled regardless of its layer-visibility flag.
  const source=mask.enabled?mask:{...mask,enabled:true};
  const direct=source.scaleX===1&&source.scaleY===1&&!source.x&&!source.y&&!source.inverted&&source.density===1;
  const size=direct?MASK_TILE_SIZE:128;
  for(let y=0;y<height;y+=size)for(let x=0;x<width;x+=size){
    const key=x/size+','+y/size,w=Math.min(size,width-x),h=Math.min(size,height-y);
    const value=direct?source.tiles[key]:undefined;
    const tile=direct?(value===undefined?255:value.length===2?parseInt(value,16):decodeMaskTile(source.tiles,key)!):
      layerMaskTile(source,key);
    for(let j=0;j<h;j++){
      const at=(y+j)*width+x;
      if(typeof tile==='number')alpha.fill(tile,at,at+w);
      else alpha.set(tile.subarray(j*size,j*size+w),at);
    }
  }
  return {width,height,alpha};
}

// Cache only the immutable validated identity. Replacing or editing a mask
// always creates a new identity and still runs the complete digest.
const digests=new WeakMap<LayerMask,string>();
export async function digestLayerMask(mask:LayerMask){
  const checked=validateLayerMask(mask)!;
  const known=digests.get(checked);
  if(known)return known;
  const canonical=JSON.stringify(checked,(_key,value:unknown)=>value&&typeof value==='object'&&!Array.isArray(value)
    ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0)):value);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
  const hex=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  digests.set(checked,hex);
  return hex;
}

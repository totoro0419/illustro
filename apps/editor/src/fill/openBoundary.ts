import {extendContours} from './extension';
import {BoundaryWindow,boundaryData,boundaryExtents,occupiedBlocks,type Boundary} from './sourceBlocks';
import type {FillImage} from './worker';

type Image=Omit<FillImage,'source'>&{source:Boundary};

// If every column (or every row) has at most one interval of ink, each
// blank pixel has a straight path to the empty perimeter. Gap repair can
// invalidate this proof, so check the same candidate search as the atlas.
// Never construct a full-size mask here, or keep a tap waiting on a long
// or complex drawing. A failed proof simply uses the ordinary worker.
function check({source,width,height,settings}:Image,ids:number[],extents:Uint32Array){
 let l=width,t=height,r=0,b=0;
 for(const id of ids){
  const k=id*4;
  l=Math.min(l,extents[k]!);t=Math.min(t,extents[k+1]!);
  r=Math.max(r,extents[k+2]!);b=Math.max(b,extents[k+3]!);
 }
 // Include the whole 12-pixel tip-face test and its forward neighbour.
 // Farther rays leave the crop only after leaving all possible ink.
 const pad=13,w=r-l+2*pad,h=b-t+2*pad;
 if(l<pad||t<pad||r>width-pad||b>height-pad||!(l<r&&t<b&&w*h<=32768))return false;
 const walls=new Uint8Array(w*h),last=new Uint16Array(w);
 const crop=settings.gap?new Uint8Array(w*h*4):null;
 const span=source instanceof BoundaryWindow?source:null;
 if(span&&(l<span.x||r>span.x+span.w||t<span.y||b>span.y+span.h))return false;
 const pixels=boundaryData(source);
 let rows=true,columns=true;
 for(let y=t;y<b;y++){
  const start=(span?(y-span.y)*span.w+l-span.x:y*width+l)*4,v=y-t+pad,offset=v*w+pad;
  if(crop)crop.set(pixels.subarray(start,start+(r-l)*4),offset*4);
  let prior=-1;
  for(let x=0;x<r-l;x++){
   const alpha=pixels[start+x*4+3];
   if(!alpha)continue;
   if(alpha!==255)return false;
   if(prior!==-1&&prior+1!==x)rows=false;
   if(last[x]&&last[x]!+1!==v)columns=false;
   if(!rows&&!columns)return false;
   prior=x;last[x]=v;
   walls[offset+x]=1;
  }
 }
 return !crop||extendContours(crop,w,h,walls,new Uint8Array(w*h),Math.min(32,settings.gap),[],
   true,pad*w,(h-pad)*w,{x:l-pad,y:t-pad})===true;
}

// Registered binary images are immutable. Varying tolerance cannot
// change a wall here: the corners are clear and each ink alpha is 255.
const checked=new WeakMap<Boundary,{width:number;height:number;gap:number;open:boolean}>();
export function openBoundary(image:Image){
 const {source,width,height,settings:{tolerance,gap,autoGap}}=image;
 if(!(tolerance>=0&&tolerance<=100&&gap>=0)||gap&&!autoGap)return false;
 const pixels=boundaryData(source);
 const ids=occupiedBlocks(pixels),extents=boundaryExtents(pixels,width,height);
 if(!ids?.length||ids.length>12||!extents)return false;
 const prior=checked.get(source);
 if(prior?.width===width&&prior.height===height&&prior.gap===gap)return prior.open;
 const open=check(image,ids,extents);
 checked.set(source,{width,height,gap,open});
 return open;
}

import type {LiquifyStroke,TransformBounds,TransformMesh,TransformQuad} from '@illustro/core';
import {quadrilateralMapping} from './quadrilateral';
import {packedRGBA,resampleAffine,resampleMapped,selectedAxis,type Inverse} from './resample';
import {meshMapping} from './mesh';
import {liquifyMapping} from './liquify';
import type {MaskData} from '../selection/mask';

export type Point={x:number;y:number};
export type Deform='affine'|'perspective'|'free'|'projective'|'skew'|'mesh-grid'|'cage'|'liquify'|'mesh'|'push'|'expand'|'pinch'|'twist'|'restore';
export type Transform=Readonly<{
  mode:Deform;dx:number;dy:number;sx:number;sy:number;angle:number;shear:number;
  perspective:number;warpX:number;warpY:number;cx:number;cy:number;radius:number;strength:number;
  interpolation:'nearest'|'bilinear'|'area';
  liquify?:readonly LiquifyStroke[];
  mesh?:Readonly<{bounds:TransformBounds;controls:TransformMesh}>;
  quadrilateral?:Readonly<{bounds:TransformBounds;corners:TransformQuad}>;
}>;
export const initialTransform:Transform={mode:'affine',dx:0,dy:0,sx:1,sy:1,angle:0,shear:0,
  perspective:0,warpX:0,warpY:0,cx:0,cy:0,radius:80,strength:.35,interpolation:'bilinear'};

export function cornerMode(mode:Deform):mode is 'free'|'projective'|'skew'{
  return mode==='free'||mode==='projective'||mode==='skew';
}

export function meshMode(mode:Deform):mode is 'mesh-grid'|'cage'{
  return mode==='mesh-grid'||mode==='cage';
}

// Inverse four-corner maps reject everything more than one pixel outside
// the corner box. A mesh maps only its triangles (the validated cage fan
// center is inside the boundary). Include a full output cell as well, so
// the area sampler's edge and midpoint probes stay inside the work range.
export function mappedRegion(t:Transform,width:number,height:number,sx=1,sy=1){
  const points=cornerMode(t.mode)?t.quadrilateral?.corners:meshMode(t.mode)?t.mesh?.controls.points:null;
  if(!points?.length)return;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const {x,y} of points){
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  if(![left,top,right,bottom].every(Number.isFinite))return;
  const x=(u:number)=>Math.max(0,Math.min(width,u)),y=(v:number)=>Math.max(0,Math.min(height,v));
  return {left:x(Math.floor((left-1)/sx)-1),top:y(Math.floor((top-1)/sy)-1),
    right:x(Math.ceil((right+1)/sx)+1),bottom:y(Math.ceil((bottom+1)/sy)+1)};
}
export function inverseTransform(t:Transform,width:number,height:number){
  if(t.mode==='liquify')return liquifyMapping(t.liquify??[]).inverse;
  if(meshMode(t.mode)){
    if(!t.mesh)throw Error('変形の制御点を指定してください。');
    return meshMapping(t.mesh.bounds,t.mesh.controls).inverse;
  }
  if(cornerMode(t.mode)){
    if(!t.quadrilateral)throw Error('変形する四隅を指定してください。');
    return quadrilateralMapping(t.quadrilateral.bounds,t.quadrilateral.corners,t.mode).inverse;
  }
  const cos=Math.cos(t.angle*Math.PI/180),sin=Math.sin(t.angle*Math.PI/180);
  if(!t.sx||!t.sy||!Number.isFinite(t.sx*t.sy))throw Error('縦と横の倍率を0以外にしてください。');
  if(t.mode==='perspective'&&Math.abs(t.perspective)>=.8)throw Error('遠近の強さを80%未満にしてください。');
  if(t.mode==='mesh'&&(Math.abs(t.warpX)>=width/4||Math.abs(t.warpY)>=height/4))
    throw Error('折り重ならないように中央の移動量を小さくしてください。');
  if(t.mode==='mesh')return (x:number,y:number):Point=>{
    const weight=(x:number,y:number)=>Math.max(0,1-Math.abs(2*x/width-1))*Math.max(0,1-Math.abs(2*y/height-1));
    let sx=x,sy=y;
    for(let i=0;i<18;i++){
      const w=weight(sx,sy);
      sx=x-t.warpX*w;sy=y-t.warpY*w;
    }
    return {x:sx,y:sy};
  };
  if(t.mode!=='affine'&&t.mode!=='perspective')return (x:number,y:number):Point=>{
    const dx=x-t.cx,dy=y-t.cy,r=Math.max(1,t.radius),d=Math.hypot(dx,dy);
    if(d>=r||t.mode==='restore')return {x,y};
    const a=(1-d/r)**2*t.strength;
    if(t.mode==='push')return {x:x-t.warpX*a,y:y-t.warpY*a};
    if(t.mode==='expand')return {x:x-dx*a,y:y-dy*a};
    if(t.mode==='pinch')return {x:x+dx*a,y:y+dy*a};
    return {x:t.cx+dx*Math.cos(a)-dy*Math.sin(a),y:t.cy+dx*Math.sin(a)+dy*Math.cos(a)};
  };
  return (x:number,y:number):Point=>{
    const dx=x-t.cx-t.dx,dy=y-t.cy-t.dy;
    let u=(dx*cos+dy*sin),v=(-dx*sin+dy*cos)/t.sy;
    u=(u-t.shear*v)/t.sx;
    if(t.mode==='perspective'){
      const divisor=1-t.perspective*v/Math.max(1,height);
      if(divisor<=.0001)return {x:-1,y:-1};
      u/=divisor;v/=divisor;
    }
    return {x:u+t.cx,y:v+t.cy};
  };
}

type Pixel=readonly [number,number,number,number];
const empty:Pixel=[0,0,0,0];
function sample(source:Uint8Array,width:number,height:number,x:number,y:number,mask:MaskData|null):Pixel{
  const px=Math.floor(x),py=Math.floor(y);
  if(!Number.isFinite(px)||!Number.isFinite(py)||px<0||py<0||px>=width||py>=height)return empty;
  const index=py*width+px,at=index*4,a=source[at+3]!/255*(mask?mask.alpha[index]!/255:1);
  return [source[at]!*a,source[at+1]!*a,source[at+2]!*a,a];
}

/** Exact box area coverage for axis-aligned affine shrinking. The work is
 * proportional to the source pixels covered by each output cell, so a 32x
 * reduction doesn't silently skip 3 out of 4 source columns as an 8x8
 * fixed-grid supersample would. No document-sized integral-image buffers. */
function sampleAreaBox(source:Uint8Array,width:number,height:number,
 x0:number,y0:number,x1:number,y1:number,mask:MaskData|null):Pixel{
 const left=Math.min(x0,x1),right=Math.max(x0,x1);
 const top=Math.min(y0,y1),bottom=Math.max(y0,y1);
 const area=(right-left)*(bottom-top);
 if(!Number.isFinite(area)||area<=0)return empty;
 const startX=Math.max(0,Math.floor(left)),endX=Math.min(width,Math.ceil(right));
 const startY=Math.max(0,Math.floor(top)),endY=Math.min(height,Math.ceil(bottom));
 if(startX>=endX||startY>=endY)return empty;
 let red=0,green=0,blue=0,alpha=0;
 const inverseArea=1/area;
 for(let y=startY;y<endY;y++){
  const overlapY=Math.max(0,Math.min(y+1,bottom)-Math.max(y,top));
  for(let x=startX;x<endX;x++){
   const overlapX=Math.max(0,Math.min(x+1,right)-Math.max(x,left));
   if(overlapX<=0||overlapY<=0)continue;
   const index=y*width+x,at=index*4;
   const a=source[at+3]!/255*(mask?mask.alpha[index]!/255:1);
   // Sparse line art and masked-out pixels are common in 4K transforms.
   // They contribute nothing to the exact area integral.
   if(a<=0)continue;
   const contribution=overlapX*overlapY*inverseArea*a;
   red+=source[at]!*contribution;
   green+=source[at+1]!*contribution;
   blue+=source[at+2]!*contribution;
   alpha+=contribution;
  }
 }
 return [red,green,blue,alpha];
}

function polygonArea(points:readonly Point[]){
 if(points.length<3)return 0;
 const origin=points[0]!;
 let twice=0;
 for(let i=1;i<points.length-1;i++){
   const a=points[i]!,b=points[i+1]!;
   twice+=(a.x-origin.x)*(b.y-origin.y)-(a.y-origin.y)*(b.x-origin.x);
 }
 return twice/2;
}
// Reuse the clipping polygon for all texels of every output footprint.
// Four half-plane clips can at most double four vertices four times.
function areaBuffers(){
  return {quad:new Float64Array(8),a:new Float64Array(128),b:new Float64Array(128),edges:new Float64Array(12)};
}
type AreaBuffers=ReturnType<typeof areaBuffers>;
function clip(input:Float64Array,n:number,out:Float64Array,axis:0|1,bound:number,greater:boolean){
  let length=0;
  for(let i=0;i<n;i+=2){
    const j=i+2===n?0:i+2,a=input[i+axis]!,b=input[j+axis]!;
    const inside=greater?a>=bound:a<=bound,next=greater?b>=bound:b<=bound;
    const x=input[i]!,y=input[i+1]!;
    if(inside){out[length++]=x;out[length++]=y;}
    if(inside!==next){
      const t=(bound-a)/(b-a);
      out[length++]=x+(input[j]!-x)*t;
      out[length++]=y+(input[j+1]!-y)*t;
    }
  }
  return length;
}
function clippedArea({quad,a,b}:AreaBuffers,x:number,y:number){
  let n=clip(quad,8,a,0,x,true);
  n=clip(a,n,b,0,x+1,false);
  n=clip(b,n,a,1,y,true);
  n=clip(a,n,b,1,y+1,false);
  const ox=b[0]!,oy=b[1]!;
  let twice=0;
  for(let i=2;i<n-2;i+=2)twice+=(b[i]!-ox)*(b[i+3]!-oy)-(b[i+1]!-oy)*(b[i+2]!-ox);
  return Math.min(1,Math.abs(twice/2));
}
/** Exact source-pixel coverage of an affine output pixel (a parallelogram).
 * Unlike a fixed sampling grid this cannot skip repeating stripes at strong
 * reductions. Fully covered cells avoid polygon clipping and allocations. */
function sampleAreaQuad(source:Uint8Array,width:number,height:number,quad:readonly Point[],mask:MaskData|null,scratch:AreaBuffers):Pixel{
 const signedArea=polygonArea(quad),area=Math.abs(signedArea);
 if(!Number.isFinite(area)||area<=0)return empty;
 // One bounds pass per output pixel avoids four short-lived arrays during
 // rotated/sheared 4K area resampling, without changing coverage math.
 let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
 for(const point of quad){
  minX=Math.min(minX,point.x);maxX=Math.max(maxX,point.x);
  minY=Math.min(minY,point.y);maxY=Math.max(maxY,point.y);
 }
 const x0=Math.max(0,Math.floor(minX)),x1=Math.min(width,Math.ceil(maxX));
 const y0=Math.max(0,Math.floor(minY)),y1=Math.min(height,Math.ceil(maxY));
 if(x0>=x1||y0>=y1)return empty;
 const sign=Math.sign(signedArea);
 const {edges}=scratch;
 let initialized=false;
 let red=0,green=0,blue=0,alpha=0;
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const at=y*width+x,opacity=source[at*4+3]!/255*(mask?mask.alpha[at]!/255:1);
   if(!opacity)continue;
   if(!initialized){
     for(let i=0;i<4;i++){
       const p=quad[i]!,q=quad[(i+1)%4]!,dx=q.x-p.x,dy=q.y-p.y;
       scratch.quad[2*i]=p.x;scratch.quad[2*i+1]=p.y;
       edges[i*3]=-dy*sign;edges[i*3+1]=dx*sign;edges[i*3+2]=(dy*p.x-dx*p.y)*sign;
     }
     initialized=true;
   }
   let full=true,outside=false;
   for(let i=0;i<12;i+=3){
     const a=edges[i]!,b=edges[i+1]!,c=edges[i+2]!;
     const max=a*(a>=0?x+1:x)+b*(b>=0?y+1:y)+c;
     if(max<=0){outside=true;break;}
     const min=a*(a>=0?x:x+1)+b*(b>=0?y:y+1)+c;
     if(min<0)full=false;
   }
   if(outside)continue;
   const coverage=full?1:clippedArea(scratch,x,y);
   const contribution=coverage/area*opacity;
   red+=source[at*4]!*contribution;green+=source[at*4+1]!*contribution;
   blue+=source[at*4+2]!*contribution;alpha+=contribution;
 }
 return [red,green,blue,alpha];
}

/** Integrate locally linear source footprints, subdividing curved mappings.
 * Unlike a fixed 8×8 point grid, a footprint includes every covered source
 * pixel even at a strong reduction. Curvature is bounded to .125 source px
 * where possible, with four subdivisions limiting extreme-warp work. */
function sampleWarpArea(source:Uint8Array,width:number,height:number,mask:MaskData|null,
 inverse:(x:number,y:number)=>Point,read:(x:number,y:number)=>Pixel,scratch:AreaBuffers,
 left:number,top:number,right:number,bottom:number,depth=0):Pixel{
 const mx=(left+right)/2,my=(top+bottom)/2;
 const corners=[inverse(left,top),inverse(right,top),inverse(right,bottom),inverse(left,bottom)];
 const mids=[inverse(mx,top),inverse(right,my),inverse(mx,bottom),inverse(left,my),inverse(mx,my)];
 const finite=corners.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
 let error=finite?0:Infinity;
 if(finite){
  for(let i=0;i<4;i++){
   const a=corners[i]!,b=corners[(i+1)%4]!,mid=mids[i]!;
   error=Math.max(error,Math.hypot(mid.x-(a.x+b.x)/2,mid.y-(a.y+b.y)/2));
  }
  const center=mids[4]!;
  error=Math.max(error,Math.hypot(center.x-corners.reduce((sum,p)=>sum+p.x,0)/4,
   center.y-corners.reduce((sum,p)=>sum+p.y,0)/4));
  // A fold or an invalid midpoint cannot be treated as a convex footprint.
  let sign=0;
  for(let i=0;i<4;i++){
   const a=corners[i]!,b=corners[(i+1)%4]!,c=corners[(i+2)%4]!;
   const cross=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
   if(cross&&sign&&Math.sign(cross)!==sign){error=Infinity;break;}
   if(cross)sign=Math.sign(cross);
  }
 }
 if(finite&&Number.isFinite(error)&&error<=.125)
  return sampleAreaQuad(source,width,height,corners,mask,scratch);
 if(depth>=4){
  if(finite&&Number.isFinite(error))return sampleAreaQuad(source,width,height,corners,mask,scratch);
  const center=mids[4]!;
  return read(center.x,center.y);
 }
 // Entirely unmapped cells outside quadrilateral/mesh bounds need no recursion.
 if(!finite&&[...corners,...mids].every(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return empty;
 const cells=[sampleWarpArea(source,width,height,mask,inverse,read,scratch,left,top,mx,my,depth+1),
  sampleWarpArea(source,width,height,mask,inverse,read,scratch,mx,top,right,my,depth+1),
  sampleWarpArea(source,width,height,mask,inverse,read,scratch,mx,my,right,bottom,depth+1),
  sampleWarpArea(source,width,height,mask,inverse,read,scratch,left,my,mx,bottom,depth+1)];
 const channel=(index:0|1|2|3)=>cells.reduce((sum,p)=>sum+p[index],0)/4;
 return [channel(0),channel(1),channel(2),channel(3)];
}
// Inverse images of affine rectangles have their extrema at the corners.
// Include neighbouring texels for bilinear interpolation. Only skip blocks
// proved to have no alpha, keeping the existing pixel arithmetic unchanged.
function affineRows(source:Uint8Array,w:number,h:number,inverse:(x:number,y:number)=>Point,mask:MaskData|null){
  const cols=Math.ceil(w/32),rows=Math.ceil(h/32),occupied=new Uint8Array(cols*rows);
  let count=0;
  for(let by=0;by<rows;by++)for(let bx=0;bx<cols;bx++){
    const right=Math.min(w,bx*32+32),bottom=Math.min(h,by*32+32);
    scan:for(let y=by*32;y<bottom;y++)for(let x=bx*32;x<right;x++){
      if((!mask||mask.alpha[y*w+x])&&source[(y*w+x)*4+3]){occupied[by*cols+bx]=1;count++;break scan;}
    }
  }
  function intersects(x:number,y:number){
    // A selected pixel can change both its old and new position.
    if(mask&&occupied[(y>>5)*cols+(x>>5)])return true;
    const points=[inverse(x,y),inverse(x+32,y),inverse(x,y+32),inverse(x+32,y+32)];
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
    if(points.some(p=>!(Math.abs(p.x)<1e9&&Math.abs(p.y)<1e9)))return true;
    const left=Math.max(0,Math.floor((Math.min(...xs)-2)/32)),right=Math.min(cols,Math.ceil((Math.max(...xs)+2)/32));
    const top=Math.max(0,Math.floor((Math.min(...ys)-2)/32)),bottom=Math.min(rows,Math.ceil((Math.max(...ys)+2)/32));
    if(left>=right||top>=bottom)return false;
    if((right-left)*(bottom-top)>256)return true;
    for(let j=top;j<bottom;j++)for(let i=left;i<right;i++)if(occupied[j*cols+i])return true;
    return false;
  }
  return Array.from({length:rows},(_,y)=>{
    let start=0,end=cols;
    while(start<end&&!intersects(start*32,y*32))start++;
    while(end>start&&!intersects((end-1)*32,y*32))end--;
    // Motion can leave a wide empty gap between the original and moved
    // pixels. Keep disjoint spans on sparse layers, retaining the cheap
    // two-edge test on dense images.
    const spans:{start:number;end:number}[]=[];
    if(count*3<occupied.length)for(let x=start+1;x<end-1;x++){
      if(intersects(x*32,y*32))continue;
      spans.push({start:start*32,end:x*32});
      do{x++;}while(x<end-1&&!intersects(x*32,y*32));
      start=x;
    }
    if(start<end)spans.push({start:start*32,end:Math.min(w,end*32)});
    return spans;
  });
}

// Sparse layers benefit more from skipping empty bands.
export function denseRaster(pixels:Uint8Array){
  if(pixels.length<4*262144)return true;
  let occupied=0;
  for(let i=3;i<pixels.length;i+=4093*4)if(pixels[i])occupied++;
  return occupied*4093>=pixels.length*.05;
}

// A fully selected image has no stationary contribution. Test packed
// coverage once instead of sampling the mask five times per output pixel.
export function fullCoverage(mask:MaskData){
  const data=mask.alpha;
  if(data.byteOffset%4||data.length!==mask.width*mask.height)return false;
  const words=new Uint32Array(data.buffer,data.byteOffset,data.length>>>2);
  for(let i=0;i<words.length;i++)if(words[i]!==0xffffffff)return false;
  for(let i=words.length*4;i<data.length;i++)if(data[i]!==255)return false;
  return true;
}

/** An integer move has exactly one source per destination. Cut and
 * composite each row directly. Only visible selected pixels move. Reading both
 * from the original keeps overlaps and feathered edges independent of order. */
function translateMasked(source:Uint8Array,out:Uint8ClampedArray,width:number,height:number,
  dx:number,dy:number,mask:Uint8Array){
  const packed=new Uint32Array(source.buffer,source.byteOffset,width*height);
  const dst=new Uint32Array(out.buffer);
  const left=Math.max(0,-dx),right=Math.min(width,width-dx),delta=dy*width+dx;
  for(let y=0;y<height;y++){
    const row=y*width;
    for(let p=row;p<row+width;p++){
      const i=p*4,a=source[i+3]!,amount=mask[p]!;
      if(!a||amount===255)continue;
      dst[p]=packed[p]!;
      if(amount)out[i+3]=a/255*(1-amount/255)*255;
    }
    const sy=y-dy;
    if(sy<0||sy>=height)continue;
    for(let q=sy*width+left,end=sy*width+right;q<end;q++){
      const amount=mask[q]!;
      if(!amount)continue;
      const j=q*4,a=source[j+3]!;
      if(!a)continue;
      const p=q+delta,i=p*4;
      if(amount===255&&(a===255||!source[i+3]||mask[p]===255)){
        dst[p]=packed[q]!;
        continue;
      }
      const moved=a/255*(amount/255),base=source[i+3]!/255;
      const uncovered=Math.min(1-moved,1-mask[p]!/255),alpha=moved+base*uncovered;
      out[i+3]=alpha*255;
      for(let k=0;k<3;k++)out[i+k]=(source[j+k]!*moved+source[i+k]!*base*uncovered)/alpha;
    }
  }
  return out;
}

// Outside a moved selection's destination, only its cut-out source
// remains. The general sampler takes one center sample there even for
// reduced previews. Keep straight RGB when any coverage survives.
function stationaryRows(source:Uint8Array,mask:Uint8Array,out:Uint8ClampedArray,
  width:number,w:number,h:number,sx:number,sy:number,region:NonNullable<ReturnType<typeof mappedRegion>>){
  const packed=source.byteOffset%4?null:new Uint32Array(source.buffer,source.byteOffset,source.length/4);
  const dst=new Uint32Array(out.buffer);
  const copy=(row:number,y:number,start:number,end:number)=>{
    for(let x=start;x<end;x++){
      const p=row+Math.floor((x+.5)*sx),i=p*4,a=source[i+3]!,m=mask[p]!;
      if(!a||m===255)continue;
      const q=y*w+x;
      if(packed)dst[q]=packed[p]!;
      else for(let k=0;k<4;k++)out[q*4+k]=source[i+k]!;
      if(m)out[q*4+3]=a/255*(1-m/255)*255;
    }
  };
  for(let y=0;y<h;y++){
    const row=Math.floor((y+.5)*sy)*width;
    if(y<region.top||y>=region.bottom)copy(row,y,0,w);
    else{copy(row,y,0,region.left);copy(row,y,region.right,w);}
  }
}

export function transformRaster(source:Uint8Array,width:number,height:number,t:Transform,selection:MaskData|null=null,
  previewWidth=width,previewHeight=height,showProtection=false,warpBase?:Uint8ClampedArray,
  mappedSample?:(p:number,x:number,y:number)=>void){
  if(source.length!==width*height*4)throw Error('変形する画像の大きさが一致しません。');
  const warp=t.mode==='liquify'?liquifyMapping(t.liquify??[]):null;
  // The reveal toggle defaults on, even when a gesture never painted a
  // protected area. Its coverage is identically zero in that case.
  if(showProtection&&!t.liquify?.some(stroke=>stroke.mode==='protect'))showProtection=false;
  const inverse=warp?.inverse??inverseTransform(t,width,height),out=new Uint8ClampedArray(previewWidth*previewHeight*4);
  const sx=width/previewWidth,sy=height/previewHeight;
  if(selection&&t.interpolation!=='area'&&fullCoverage(selection))selection=null;
  if(sx===1&&sy===1&&t.mode==='affine'&&t.interpolation==='bilinear'&&
     (t.angle||t.shear||t.sx!==1||t.sy!==1||!Number.isInteger(t.dx)||!Number.isInteger(t.dy))&&
     packedRGBA&&source.byteOffset%4===0&&!selection&&denseRaster(source)){
    return resampleAffine(source,out,width,height,inverse,t);
  }
  // An integer translation maps pixel centers and pixel edges exactly for
  // all three samplers. Copy only the intersection. The reference sampler
  // emits transparent black at zero alpha, including hidden source RGB.
  if((!selection||source.byteOffset%4===0)&&t.mode==='affine'&&sx===1&&sy===1&&t.sx===1&&t.sy===1&&
     !t.angle&&!t.shear&&[t.dx,t.dy,t.cx*2,t.cy*2].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<2**30)){
    if(selection&&(t.interpolation!=='area'||!fullCoverage(selection)))return translateMasked(source,out,width,height,t.dx,t.dy,selection.alpha);
    const x0=Math.max(0,-t.dx),x1=Math.min(width,width-t.dx);
    if(x1<=x0)return out;
    for(let y=Math.max(0,-t.dy);y<Math.min(height,height-t.dy);y++){
      const a=(y*width+x0)*4,b=a+(x1-x0)*4,dest=a+(t.dy*width+t.dx)*4;
      out.set(source.subarray(a,b),dest);
      for(let i=dest;i<dest+b-a;i+=4)if(!out[i+3])out[i]=out[i+1]=out[i+2]=0;
    }
    return out;
  }
  let x0=0,x1=previewWidth,y0=0,y1=previewHeight;
  const region=mappedRegion(t,previewWidth,previewHeight,sx,sy);
  if(region){
    x0=region.left;y0=region.top;x1=region.right;y1=region.bottom;
    if(selection)stationaryRows(source,selection.alpha,out,width,previewWidth,previewHeight,sx,sy,region);
    if(x0>=x1||y0>=y1)return out;
  }
  const sparseWarp=warp&&!selection&&!showProtection&&packedRGBA&&source.byteOffset%4===0&&
    t.interpolation!=='area'&&(sx===1&&sy===1||warpBase?.length===out.length&&(sx>1||sy>1));
  if(sparseWarp){
    if(sx===1&&sy===1){
      out.set(source);
      for(let i=0;i<out.length;i+=4)if(!out[i+3])out[i]=out[i+1]=out[i+2]=0;
    }else out.set(warpBase!);
    return resampleMapped(source,out,width,height,previewWidth,previewHeight,inverse,t.interpolation==='nearest',
      0,0,previewWidth,previewHeight,undefined,{strokes:t.liquify??[],preparedRows:warp.rows(previewWidth,sx)});
  }
  if(warp&&warpBase&&!selection&&warpBase.length===out.length&&(sx>1||sy>1)){
    // Reduced previews only. Every displacement is evaluated against source,
    // never a previously warped image. Outside the brush the mapping is identity.
    out.set(warpBase);
    x0=Math.max(0,Math.floor(warp.bounds.left/sx)-1);x1=Math.min(previewWidth,Math.ceil(warp.bounds.right/sx)+1);
    y0=Math.max(0,Math.floor(warp.bounds.top/sy)-1);y1=Math.min(previewHeight,Math.ceil(warp.bounds.bottom/sy)+1);
    if(x0>=x1||y0>=y1)return out;
    for(let y=y0;y<y1;y++)out.fill(0,(y*previewWidth+x0)*4,(y*previewWidth+x1)*4);
  }
  if(!selection&&sx===1&&sy===1&&(warp||['push','expand','pinch','twist','restore'].includes(t.mode))){
    // Outside every dab (including protection), the inverse map is identity.
    // Leave a full pixel around the footprint for the area sampler.
    const r=Math.max(1,t.radius);
    const b=warp?.bounds??{left:t.cx-r,top:t.cy-r,right:t.cx+r,bottom:t.cy+r};
    if(Object.values(b).every(Number.isFinite)){
      x0=Math.max(0,Math.floor(b.left)-1);x1=Math.min(width,Math.ceil(b.right)+1);
      y0=Math.max(0,Math.floor(b.top)-1);y1=Math.min(height,Math.ceil(b.bottom)+1);
      out.set(source);
      for(let i=0;i<out.length;i+=4)if(!out[i+3])out[i]=out[i+1]=out[i+2]=0;
      if(x0>=x1||y0>=y1)return out;
      for(let y=y0;y<y1;y++)out.fill(0,(y*width+x0)*4,(y*width+x1)*4);
    }
  }
  if(packedRGBA&&!selection&&!(warp&&showProtection)&&source.byteOffset%4===0&&t.interpolation!=='area'&&
    (t.mode!=='affine'||sx!==1||sy!==1||denseRaster(source))){
    return resampleMapped(source,out,width,height,previewWidth,previewHeight,inverse,t.interpolation==='nearest',x0,y0,x1,y1,mappedSample);
  }
  const affineArea=t.interpolation==='area'&&t.mode==='affine';
  const exactArea=affineArea&&t.angle%90===0&&t.shear===0;
  const scratch=t.interpolation==='area'&&!exactArea?areaBuffers():null;
  const read=(x:number,y:number):Pixel=>{
    if(!Number.isFinite(x)||!Number.isFinite(y))return empty;
    if(t.interpolation==='nearest')return sample(source,width,height,x,y,selection);
    const left=Math.floor(x-.5),top=Math.floor(y-.5),dx=x-left-.5,dy=y-top-.5;
    if(!selection&&left>=0&&top>=0&&left+1<width&&top+1<height){
      // Interior bilinear samples: four direct reads, same premultiplication
      // and interpolation order as the masked/edge path below.
      const a=(top*width+left)*4,b=a+4,c=a+width*4,d=c+4;
      const aa=source[a+3]!/255,ab=source[b+3]!/255,ac=source[c+3]!/255,ad=source[d+3]!/255;
      const mix=(i:number)=>(source[a+i]!*aa*(1-dx)+source[b+i]!*ab*dx)*(1-dy)
        +(source[c+i]!*ac*(1-dx)+source[d+i]!*ad*dx)*dy;
      return [mix(0),mix(1),mix(2),(aa*(1-dx)+ab*dx)*(1-dy)+(ac*(1-dx)+ad*dx)*dy];
    }
    const a=sample(source,width,height,left,top,selection),b=sample(source,width,height,left+1,top,selection);
    const c=sample(source,width,height,left,top+1,selection),d=sample(source,width,height,left+1,top+1,selection);
    const channel=(i:0|1|2|3)=>(a[i]*(1-dx)+b[i]*dx)*(1-dy)+(c[i]*(1-dx)+d[i]*dx)*dy;
    return [channel(0),channel(1),channel(2),channel(3)];
  };
  const bands=t.mode==='affine'&&sx===1&&sy===1&&width*height>=262144
    ?affineRows(source,width,height,inverse,selection):null;
  const range=[{start:x0,end:x1}];
  if(bands&&selection){
    // Outside both footprints the reference sampler returns the original
    // pixel (transparent black for zero alpha). Do not resample the layer.
    const copy=(left:number,right:number)=>{
      if(right<=left)return;
      out.set(source.subarray(left,right),left);
      for(let i=left;i<right;i+=4)if(!out[i+3])out[i]=out[i+1]=out[i+2]=0;
    };
    let from=0;
    for(let y=0;y<height;y++)for(const {start,end} of bands[y>>5]!){
      copy(from,(y*width+start)*4);
      from=(y*width+end)*4;
    }
    copy(from,source.length);
  }
  // Reuse horizontal samples for axis-aligned transforms. For rotation
  // retain the inverse mapping's exact rounding order, without pixel tuples.
  const aligned=t.mode==='affine'&&!t.angle&&!t.shear;
  if(selection&&sx===1&&sy===1&&(t.mode==='affine'||region)&&
     (t.interpolation!=='area'||aligned&&t.sx===1&&t.sy===1&&
       [t.cx*2,t.cy*2,t.dx,t.dy].every(v=>Number.isSafeInteger(v)&&Math.abs(v)<2**30))){
    const mask=selection.alpha,nearest=t.interpolation==='nearest';
    const left=new Int32Array(width),weight=new Float64Array(width);
    const offset=nearest?0:.5;
    if(aligned)for(let x=0;x<width;x++){
      const u=inverse(x+.5,.5).x,lo=Math.floor(u-offset);
      left[x]=lo>=-1&&lo<width?lo:-2;
      weight[x]=nearest?0:u-lo-.5;
    }
    if(aligned&&bands&&packedRGBA&&source.byteOffset%4===0&&t.interpolation==='bilinear'&&
      Math.abs(t.sx)>=.5&&Math.abs(t.sy)>=.5&&[t.cx,t.cy,t.dx,t.dy].every(n=>Math.abs(n)<2**30)){
      // Keep small isolated marks on the direct path. Each interval covers
      // at most 32 rows, also counting the vacated part of a selection.
      let area=0;
      for(const spans of bands)for(const {start,end} of spans){
        area+=(end-start)*32;
        if(area>=65536)return selectedAxis(source,mask,out,width,height,inverse,left,weight,bands);
      }
    }
    const rows=(inverse as Inverse).rows?.(x0,x1,1);
    for(let y=y0;y<y1;y++){
      rows?.fill(y+.5);
      const v=aligned?inverse(.5,y+.5).y:0;
      let top=Math.floor(v-offset),fy=nearest?0:v-top-.5;
      for(const {start,end} of bands?.[y>>5]??range)for(let x=start;x<end;x++){
        const p=y*width+x,i=p*4;
        let l=left[x]!,fx=weight[x]!;
        if(!aligned){
          let u:number,v:number;
          if(rows){u=rows.xx[x]!;v=rows.yy[x]!;}
          else{const sample=inverse(x+.5,y+.5);u=sample.x;v=sample.y;}
          mappedSample?.(p,u,v);
          l=Math.floor(u-offset);top=Math.floor(v-offset);
          fx=nearest?0:u-l-.5;fy=nearest?0:v-top-.5;
          // A point inside the outer rectangle can still miss every mesh
          // triangle. No moving pixel arrives; keep the stationary fraction.
          if(!(l>=-1&&l<width&&top>=-1&&top<height)){l=-2;top=0;fx=0;fy=0;}
        }
        const a=top*width+l,b=a+1,c=a+width,d=c+1;
        // Transparent holes and opaque interiors need no four-way blend.
        if(l>=0&&top>=0&&top<height&&(!fx||l+1<width)&&(!fy||top+1<height)){
          const full=mask[a]===255&&(!fx||mask[b]===255)&&(!fy||mask[c]===255)&&(!fx||!fy||mask[d]===255);
          if(full&&source[a*4+3]===255&&(!fx||source[b*4+3]===255)&&(!fy||source[c*4+3]===255)&&(!fx||!fy||source[d*4+3]===255)){
            for(let k=0;k<3;k++){
              const upper=source[a*4+k]!*(1-fx)+(fx?source[b*4+k]!*fx:0);
              const lower=fy?source[c*4+k]!*(1-fx)+(fx?source[d*4+k]!*fx:0):0;
              out[i+k]=upper*(1-fy)+lower*fy;
            }
            out[i+3]=255;
            continue;
          }
        }
        const aa=l>=0&&top>=0&&top<height?source[a*4+3]!/255*(mask[a]!/255):0;
        const ab=fx&&l>=-1&&l+1<width&&top>=0&&top<height?source[b*4+3]!/255*(mask[b]!/255):0;
        const ac=fy&&l>=0&&top>=-1&&top+1<height?source[c*4+3]!/255*(mask[c]!/255):0;
        const ad=fx&&fy&&l>=-1&&l+1<width&&top>=-1&&top+1<height?source[d*4+3]!/255*(mask[d]!/255):0;
        const moved=(aa*(1-fx)+ab*fx)*(1-fy)+(ac*(1-fx)+ad*fx)*fy;
        const base=source[i+3]!/255;
        if(!moved&&!base)continue;
        const uncovered=Math.min(1-moved,1-mask[p]!/255),alpha=moved+base*uncovered;
        if(!alpha)continue;
        out[i+3]=alpha*255;
        for(let k=0;k<3;k++){
          const upper=(aa?source[a*4+k]!*aa*(1-fx):0)+(ab?source[b*4+k]!*ab*fx:0);
          const lower=(ac?source[c*4+k]!*ac*(1-fx):0)+(ad?source[d*4+k]!*ad*fx:0);
          out[i+k]=(upper*(1-fy)+lower*fy+source[i+k]!*base*uncovered)/alpha;
        }
      }
    }
    return out;
  }
  for(let y=y0;y<y1;y++){
    for(const {start,end} of bands?.[y>>5]??range)for(let x=start;x<end;x++){
      const px=(x+.5)*sx,py=(y+.5)*sy,index=(y*previewWidth+x)*4;
      let red=0,green=0,blue=0,alpha=0;
      if(exactArea){
        const topLeft=inverse(px-sx/2,py-sy/2),bottomRight=inverse(px+sx/2,py+sy/2);
        const value=sampleAreaBox(source,width,height,topLeft.x,topLeft.y,bottomRight.x,bottomRight.y,selection);
        red=value[0];green=value[1];blue=value[2];alpha=value[3];
      }else if(affineArea){
        const value=sampleAreaQuad(source,width,height,[
          inverse(px-sx/2,py-sy/2),inverse(px+sx/2,py-sy/2),
          inverse(px+sx/2,py+sy/2),inverse(px-sx/2,py+sy/2)
        ],selection,scratch!);
        red=value[0];green=value[1];blue=value[2];alpha=value[3];
      }else if(t.interpolation==='area'){
        const value=sampleWarpArea(source,width,height,selection,inverse,read,scratch!,px-sx/2,py-sy/2,px+sx/2,py+sy/2);
        red=value[0];green=value[1];blue=value[2];alpha=value[3];
      }else{
        const p=inverse(px,py),value=read(p.x,p.y);
        mappedSample?.(index/4,p.x,p.y);
        red=value[0];green=value[1];blue=value[2];alpha=value[3];
      }
      if(selection){
        const base=sample(source,width,height,px,py,null);
        const amount=selection.alpha[Math.floor(py)*width+Math.floor(px)]!/255;
        // The moved pixels and original pixels occupy complementary portions of the source selection.
        const remaining=1-amount;
        const uncovered=Math.min(1-alpha,remaining);
        red+=base[0]*uncovered;green+=base[1]*uncovered;blue+=base[2]*uncovered;alpha+=base[3]*uncovered;
      }
      const protection=showProtection&&warp?warp.coverage(px,py)*.43:0;
      if(protection){
        red=red*(1-protection)+40*protection;
        green=green*(1-protection)+145*protection;
        blue=blue*(1-protection)+240*protection;
        alpha=alpha*(1-protection)+protection;
      }
      if(alpha>0){out[index]=red/alpha;out[index+1]=green/alpha;out[index+2]=blue/alpha;out[index+3]=alpha*255;}
    }
  }
  return out;
}

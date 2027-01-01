import {fullCoverage,inverseTransform,mappedRegion,type Transform} from './geometry';
import type {boundsOfSelection,MaskData} from '../selection/mask';
export type AffineDetails={retireInput?:boolean;retired?:ArrayBuffer;linkedMask?:{mask:import('@illustro/core').LayerMask;digest:string};signal?:AbortSignal;steps?:readonly import('@illustro/core').AffineStep[];selection?:MaskData;bounds?:ReturnType<typeof boundsOfSelection>;centers?:Uint32Array};
export function moveSelection(mask:MaskData,settings:Transform,bounds?:{x:number;y:number;width:number;height:number}){
  const {width,height}=mask,alpha=new Uint8Array(width*height);
  const inverse=inverseTransform(settings,width,height);
  let {left,top,right,bottom}=mappedRegion(settings,width,height)??{left:0,top:0,right:width,bottom:height};
  if(bounds&&settings.mode==='affine'){
    // Only the forward image of the nonzero mask can select an output
    // pixel. Pad for roundoff and retain the original pixel-centre test.
    const t=settings,r=t.angle*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
    const xs:number[]=[],ys:number[]=[];
    for(const x of [bounds.x,bounds.x+bounds.width])for(const y of [bounds.y,bounds.y+bounds.height]){
      const u=(x-t.cx)*t.sx+(y-t.cy)*t.shear,v=(y-t.cy)*t.sy;
      xs.push(t.cx+t.dx+u*c-v*s);ys.push(t.cy+t.dy+u*s+v*c);
    }
    left=Math.max(0,Math.floor(Math.min(...xs))-1);right=Math.min(width,Math.ceil(Math.max(...xs))+1);
    top=Math.max(0,Math.floor(Math.min(...ys))-1);bottom=Math.min(height,Math.ceil(Math.max(...ys))+1);
  }
  if(settings.mode==='affine'&&!settings.angle&&!settings.shear&&settings.sx===1&&settings.sy===1&&
     [settings.dx,settings.dy,settings.cx*2,settings.cy*2].every(v=>Number.isSafeInteger(v)&&Math.abs(v)<2**30)){
    const {dx,dy}=settings;
    left=Math.max(left,dx);right=Math.min(right,width+dx);
    top=Math.max(top,dy);bottom=Math.min(bottom,height+dy);
    if(right>left)for(let y=top;y<bottom;y++){
      const from=(y-dy)*width+left-dx;
      alpha.set(mask.alpha.subarray(from,from+right-left),y*width+left);
    }
    return {width,height,alpha};
  }
  if(settings.mode==='affine'&&!settings.angle&&!settings.shear&&settings.sx===1&&settings.sy===1&&
    width>=128&&right>left&&[settings.dx,settings.dy,settings.cx,settings.cy].every(v=>Math.abs(v)<2**30)){
    // The image is bilinear but its outline uses nearest centres. Check
    // every column once: a half-pixel tie can round differently across
    // the document, so rounding dx alone could change the selected set.
    const offset=Math.floor(inverse(left+.5,.5).x)-left;
    let x=left+1;
    while(x<right&&Math.floor(inverse(x+.5,.5).x)===x+offset)x++;
    if(x===right){
      const from=Math.max(left,-offset),to=Math.min(right,width-offset);
      if(from<to)for(let y=top;y<bottom;y++){
        const row=Math.floor(inverse(.5,y+.5).y);
        if(row<0||row>=height)continue;
        const i=row*width+from+offset;
        alpha.set(mask.alpha.subarray(i,i+to-from),y*width+from);
      }
      return {width,height,alpha};
    }
  }
  if(settings.mode==='affine'&&!settings.shear&&width>=128&&fullCoverage(mask)){
    // Along a scanline each inverse coordinate is monotonic. Intersect
    // their in-bounds intervals using the exact same pixel-center test.
    // This also handles reflections and floating-point ties at the edges.
    for(let y=top;y<bottom;y++){
      let lo=left,hi=right;
      const first=(axis:'x'|'y',limit:number,rising:boolean)=>{
        let a=lo,b=hi;
        while(a<b){
          const x=(a+b)>>>1;
          if((inverse(x+.5,y+.5)[axis]<limit)===rising)a=x+1;
          else b=x;
        }
        return a;
      };
      const start=inverse(lo+.5,y+.5),end=inverse(hi-.5,y+.5);
      const rx=start.x<=end.x,ry=start.y<=end.y;
      lo=first('x',rx?0:width,rx);
      hi=first('x',rx?width:0,rx);
      lo=first('y',ry?0:height,ry);
      hi=first('y',ry?height:0,ry);
      if(hi>lo)alpha.fill(255,y*width+lo,y*width+hi);
    }
    return {width,height,alpha};
  }
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const p=inverse(x+.5,y+.5);
    if(p.x>=0&&p.y>=0&&p.x<width&&p.y<height)alpha[y*width+x]=mask.alpha[Math.floor(p.y)*width+Math.floor(p.x)]!;
  }
  return {width,height,alpha};
}

// An ink center is binary. Sample only its alpha channel, preserving the
// same source/destination overlap and byte rounding as transformRaster.
export function transformCenters(path:Uint32Array,mask:MaskData|null,width:number,height:number,t:Transform){
  const src=new Uint8Array(width*height),out:number[]=[];
  const inverse=inverseTransform(t,width,height),nearest=t.interpolation==='nearest';
  const r=t.angle*Math.PI/180,cos=Math.cos(r),sin=Math.sin(r);
  const padX=Math.abs(t.sx*cos)+Math.abs(t.shear*cos-t.sy*sin)+1;
  const padY=Math.abs(t.sx*sin)+Math.abs(t.shear*sin+t.sy*cos)+1;
  const rows=Math.ceil(height/16),lo=new Int32Array(rows).fill(width),hi=new Int32Array(rows);
  for(const p of path){
    const x=p%width,y=Math.floor(p/width),row=y>>4;
    if(mask){lo[row]=Math.min(lo[row]!,x);hi[row]=Math.max(hi[row]!,x+1);}
    const a=src[p]=mask?mask.alpha[p]!:255;
    if(!a)continue;
    const u=(x+.5-t.cx)*t.sx+(y+.5-t.cy)*t.shear,v=(y+.5-t.cy)*t.sy;
    const ox=t.cx+t.dx+u*cos-v*sin,oy=t.cy+t.dy+u*sin+v*cos;
    const left=Math.max(0,Math.floor(ox-padX)),right=Math.min(width,Math.ceil(ox+padX));
    if(left>=right)continue;
    const last=Math.min(rows,Math.ceil((oy+padY)/16));
    for(let j=Math.max(0,Math.floor((oy-padY)/16));j<last;j++){
      lo[j]=Math.min(lo[j]!,left);hi[j]=Math.max(hi[j]!,right);
    }
  }
  // Zero-weight source centers can still survive in the unselected base.
  const original=mask?new Uint8Array(Math.ceil(width*height/8)):null;
  if(original)for(const p of path)original[p>>3]=original[p>>3]!|(1<<(p&7));
  const sample=(x:number,y:number)=>x<0||y<0||x>=width||y>=height?0:src[y*width+x]!/255;
  for(let y=0;y<height;y++)for(let x=lo[y>>4]!;x<hi[y>>4]!;x++){
    const q=inverse(x+.5,y+.5),p=y*width+x;
    let a:number;
    if(nearest)a=sample(Math.floor(q.x),Math.floor(q.y));
    else{
      const l=Math.floor(q.x-.5),top=Math.floor(q.y-.5),fx=q.x-l-.5,fy=q.y-top-.5;
      a=(sample(l,top)*(1-fx)+sample(l+1,top)*fx)*(1-fy)
       +(sample(l,top+1)*(1-fx)+sample(l+1,top+1)*fx)*fy;
    }
    if(mask&&original&&(original[p>>3]!&(1<<(p&7))))a+=Math.min(1-a,1-mask.alpha[p]!/255);
    if(a*255>=63.5)out.push(p);
  }
  return Uint32Array.from(out);
}

// Mesh and four-corner inverses are costly. Consume their exact coordinates
// during the image pass, without a second warped RGBA path or coordinate map.
// A pasted image can carry an outline that must not mask its pixels again.
export function mappedDetails(width:number,height:number,t:Transform,path:Uint32Array|undefined,
  selection:MaskData|null,outline:MaskData|null){
  const moved=outline?{width,height,alpha:new Uint8Array(width*height)}:undefined;
  const flags=path?new Uint8Array(width*height):null;
  const mask=selection?.alpha;
  // Bit zero is the immutable original line; bit one is its transformed
  // coverage. Outside mappedRegion only the stationary contribution survives.
  if(flags&&path)for(const p of path)flags[p]=mask&&255-mask[p]!>=64?3:1;
  const coverage=(x:number,y:number)=>{
    if(!(x>=0&&x<width&&y>=0&&y<height))return 0;
    const pos=y*width+x;
    return (flags![pos]!&1)?(mask?mask[pos]!/255:1):0;
  };
  function sample(p:number,x:number,y:number){
    if(moved&&outline&&x>=0&&x<width&&y>=0&&y<height)
      moved.alpha[p]=outline.alpha[Math.floor(y)*width+Math.floor(x)]!;
    if(!flags)return;
    let a=0;
    if(t.interpolation==='nearest')a=coverage(Math.floor(x),Math.floor(y));
    else if(x>-.5&&x<width+.5&&y>-.5&&y<height+.5){
      const l=Math.floor(x-.5),j=Math.floor(y-.5),fx=x-l-.5,fy=y-j-.5;
      a=(coverage(l,j)*(1-fx)+coverage(l+1,j)*fx)*(1-fy)
        +(coverage(l,j+1)*(1-fx)+coverage(l+1,j+1)*fx)*fy;
    }
    const original=flags[p]!&1;
    if(mask&&original)a+=Math.min(1-a,1-mask[p]!/255);
    flags[p]=original|(a*255>=63.5?2:0);
  }
  function centers(){
    if(!flags)return;
    const result:number[]=[];
    for(let p=0;p<flags.length;p++)if(flags[p]!&2)result.push(p);
    return Uint32Array.from(result);
  }
  return {sample,moved,centers};
}

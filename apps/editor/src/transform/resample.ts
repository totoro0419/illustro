import {CANONICAL_TILE_SIZE as T} from '@illustro/core';
import type {Point,Transform} from './geometry';
import {liquifyMapping} from './liquify';
import {blockWarp} from './blockWarp';
import type {Projection} from './quadrilateral';
import type {Patches} from './meshTiles';

export type Tile={x:number;y:number;w:number;h:number};
export type Coordinates={xx:Float64Array;yy:Float64Array};
const coordinates=(size:number):Coordinates=>({xx:new Float64Array(size),yy:new Float64Array(size)});
export type Inverse=((x:number,y:number)=>Point)&{
  patches?:Patches;
  projection?:Projection;
  rows?:(start:number,end:number,sx:number,limit?:boolean,shared?:Coordinates)=>Coordinates&{fill:(y:number,start?:number,end?:number)=>void};
};
export const packedRGBA=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
const opacity=Float64Array.from({length:256},(_,i)=>i/255);

// The spacing between adjacent doubles at 2**52 is exactly one. Adding
// and removing it rounds nonnegative channel values to nearest-even like
// Uint8ClampedArray, including half-byte ties. Scale by powers of two to
// keep green and blue in their original bit positions throughout.
const red=(v:number)=>(v+2**52)-2**52;
const green=(v:number)=>(v+2**60)-2**60;
const blue=(v:number)=>(v+2**68)-2**68;

function rgb(a:number,b:number,c:number,d:number,fx:number,fy:number){
  const mx=1-fx,my=1-fy;
  const r=((a&255)*mx+(b&255)*fx)*my+((c&255)*mx+(d&255)*fx)*fy;
  const g=((a&0xff00)*mx+(b&0xff00)*fx)*my+((c&0xff00)*mx+(d&0xff00)*fx)*fy;
  const b8=((a&0xff0000)*mx+(b&0xff0000)*fx)*my+((c&0xff0000)*mx+(d&0xff0000)*fx)*fy;
  return red(r)|green(g)|blue(b8)|0xff000000;
}

// Process one row in document space. Only the final source address is
// crop-relative, so splitting a large image cannot change the weights.
export function mixRow(words:Uint32Array,width:number,height:number,sw:number,bias:number,
  xs:Float64Array,ys:Float64Array,from:number,to:number,dst:Uint32Array,row:number,quarter:boolean){
  for(let i=from;i<to;i++){
    const x=xs[i]!,y=ys[i]!;
    if(!(x>-.5&&x<width+.5&&y>-.5&&y<height+.5))continue;
    if(quarter){
      const u=Math.floor(x),v=Math.floor(y),value=words[v*sw+u+bias]!;
      if(u>=0&&v>=0&&u<width&&v<height&&value>>>24&&Math.abs(x-u-.5)<1e-10&&Math.abs(y-v-.5)<1e-10){
        dst[row+i]=value;continue;
      }
    }
    const l=Math.floor(x-.5),j=Math.floor(y-.5),fx=x-l-.5,fy=y-j-.5,at=j*sw+l+bias;
    let a=0,b=0,c=0,d=0;
    if(l>=0&&j>=0&&l+1<width&&j+1<height){
      a=words[at]!;
      if(!fx&&!fy){if(a>>>24)dst[row+i]=a;continue;}
      b=words[at+1]!;c=words[at+sw]!;d=words[at+sw+1]!;
      if(a===b&&a===c&&a===d){if(a>>>24)dst[row+i]=a;continue;}
    }else{
      if(l>=0&&j>=0)a=words[at]!;
      if(l+1<width&&j>=0)b=words[at+1]!;
      if(l>=0&&j+1<height)c=words[at+sw]!;
      if(l+1<width&&j+1<height)d=words[at+sw+1]!;
    }
    const mx=1-fx,my=1-fy;
    if((a&b&c&d)>>>24===255){
      dst[row+i]=rgb(a,b,c,d,fx,fy);continue;
    }
    const aa=opacity[a>>>24]!,ab=opacity[b>>>24]!,ac=opacity[c>>>24]!,ad=opacity[d>>>24]!;
    const alpha=(aa*mx+ab*fx)*my+(ac*mx+ad*fx)*fy;
    if(!alpha)continue;
    const r=((a&255)*aa*mx+(b&255)*ab*fx)*my+((c&255)*ac*mx+(d&255)*ad*fx)*fy;
    const g=((a&0xff00)*aa*mx+(b&0xff00)*ab*fx)*my+((c&0xff00)*ac*mx+(d&0xff00)*ad*fx)*fy;
    const b8=((a&0xff0000)*aa*mx+(b&0xff0000)*ab*fx)*my+((c&0xff0000)*ac*mx+(d&0xff0000)*ad*fx)*fy;
    dst[row+i]=red(r/alpha)|green(g/alpha)|blue(b8/alpha)|(red(alpha*255)<<24);
  }
}

// An opaque source has unit alpha everywhere except the one-pixel border.
// Verify the entire crop (excluding padding) once before using the simpler
// interior sampler. The original edge calculation is retained at the frame.
export function opaqueInput(source:Uint8Array,width:number,height:number,crop?:Tile){
  const words=new Uint32Array(source.buffer,source.byteOffset,source.length/4);
  const {x,y,w,h}=crop??{x:0,y:0,w:width,h:height};
  const left=Math.max(0,-x),right=Math.min(w,width-x),bottom=Math.min(h,height-y);
  for(let j=Math.max(0,-y);j<bottom;j++){
    let i=j*w+left;
    const end=j*w+right;
    for(;i+3<end;i+=4)if((words[i]!&words[i+1]!&words[i+2]!&words[i+3]!)>>>24!==255)return false;
    for(;i<end;i++)if(words[i]!>>>24!==255)return false;
  }
  return true;
}

// A whole row span shares the same coverage decisions. Keep the innermost
// loops independent of edge handling and preserve the original order of
// products, including the two different ways of forming the fractions.
function interior(words:Uint32Array,sw:number,bias:number,xs:Float64Array,ys:Float64Array,
  from:number,to:number,dst:Uint32Array,row:number){
  for(let i=from;i<to;i++){
    const x=xs[i]!-.5,y=ys[i]!-.5,ix=x|0,iy=y|0;
    const at=(iy*sw+ix+bias)|0,fx=x-ix,fy=y-iy,mx=1-fx,my=1-fy;
    const a=words[at]!|0,b=words[at+1]!|0,c=words[at+sw]!|0,d=words[at+sw+1]!|0;
    const r=((a&255)*mx+(b&255)*fx)*my+((c&255)*mx+(d&255)*fx)*fy;
    const g=((a&0xff00)*mx+(b&0xff00)*fx)*my+((c&0xff00)*mx+(d&0xff00)*fx)*fy;
    const bl=((a&0xff0000)*mx+(b&0xff0000)*fx)*my+((c&0xff0000)*mx+(d&0xff0000)*fx)*fy;
    dst[row+i]=(r+2**52)-2**52|(g+2**60)-2**60|(bl+2**68)-2**68|0xff000000;
  }
}
function mixedInterior(words:Uint32Array,sw:number,bias:number,xs:Float64Array,ys:Float64Array,
  from:number,to:number,dst:Uint32Array,row:number){
  for(let i=from;i<to;i++){
    const x=xs[i]!,y=ys[i]!,ix=(x-.5)|0,iy=(y-.5)|0;
    const at=(iy*sw+ix+bias)|0,fx=x-ix-.5,fy=y-iy-.5,mx=1-fx,my=1-fy;
    const a=words[at]!|0,b=words[at+1]!|0,c=words[at+sw]!|0,d=words[at+sw+1]!|0;
    if(a===b&&a===c&&a===d){if(a>>>24)dst[row+i]=a;continue;}
    if((a&b&c&d)>>>24===255){dst[row+i]=rgb(a,b,c,d,fx,fy);continue;}
    const aa=opacity[a>>>24]!,ab=opacity[b>>>24]!,ac=opacity[c>>>24]!,ad=opacity[d>>>24]!;
    const alpha=(aa*mx+ab*fx)*my+(ac*mx+ad*fx)*fy;
    if(!alpha)continue;
    const r=((a&255)*aa*mx+(b&255)*ab*fx)*my+((c&255)*ac*mx+(d&255)*ad*fx)*fy;
    const g=((a&0xff00)*aa*mx+(b&0xff00)*ab*fx)*my+((c&0xff00)*ac*mx+(d&0xff00)*ad*fx)*fy;
    const b8=((a&0xff0000)*aa*mx+(b&0xff0000)*ab*fx)*my+((c&0xff0000)*ac*mx+(d&0xff0000)*ad*fx)*fy;
    dst[row+i]=red(r/alpha)|green(g/alpha)|blue(b8/alpha)|(red(alpha*255)<<24);
  }
}
function opaquePixel(words:Uint32Array,sw:number,bias:number,x:number,y:number){
  const u=x|0,v=y|0,at=(v*sw+u+bias)|0;
  return rgb(words[at]!|0,words[at+1]!|0,words[at+sw]!|0,words[at+sw+1]!|0,x-u,y-v);
}

function partitionRow(words:Uint32Array,width:number,height:number,sw:number,bias:number,
  xs:Float64Array,ys:Float64Array,from:number,to:number,dst:Uint32Array,row:number,crop:Tile|undefined,solid:boolean){
  const left=crop?Math.max(0,crop.x):0,top=crop?Math.max(0,crop.y):0;
  const right=crop?Math.min(width,crop.x+crop.w)-1:width-1;
  const bottom=crop?Math.min(height,crop.y+crop.h)-1:height-1;
  for(let i=from;i<to;i++){
    const x=xs[i]!-.5,y=ys[i]!-.5;
    if(x>=left&&x<right&&y>=top&&y<bottom){
      if(solid){dst[row+i]=opaquePixel(words,sw,bias,x,y);continue;}
      const start=i;
      while(i+1<to){
        const u=xs[i+1]!-.5,v=ys[i+1]!-.5;
        if(!(u>=left&&u<right&&v>=top&&v<bottom))break;
        i++;
      }
      mixedInterior(words,sw,bias,xs,ys,start,i+1,dst,row);
    }
    else if(x> -1&&y> -1&&x<width&&y<height){
      if(crop&&(crop.x>0&&x<crop.x||crop.y>0&&y<crop.y||crop.x+crop.w<width&&x>=crop.x+crop.w-1||crop.y+crop.h<height&&y>=crop.y+crop.h-1))
        throw Error('変形の読み取り範囲を再計算します。');
      mixRow(words,width,height,sw,bias,xs,ys,i,i+1,dst,row,false);
    }
  }
}

// A block can be painted in one operation only if *all* its source texels
// (including neighbours used by interpolation) have exactly the same RGBA.
// The table costs one byte per 32x32 pixels and is local to a single render.
function classifyBlocks(words:Uint32Array,crop:Tile){
  const {w,h}=crop,cols=Math.ceil(w/32),rows=Math.ceil(h/32);
  const flags=new Uint8Array(cols*rows);
  for(let by=0;by<h;by+=32)for(let bx=0;bx<w;bx+=32){
    const right=Math.min(w,bx+32),bottom=Math.min(h,by+32),color=words[by*w+bx]!;
    let uniform=1;
    test:for(let y=by;y<bottom;y++)for(let i=y*w+bx,end=y*w+right;i<end;i++){
      if(words[i]!==color){uniform=0;break test;}
    }
    flags[(by>>5)*cols+(bx>>5)]=uniform;
  }
  return (x0:number,y0:number,x1:number,y1:number)=>{
    const left=(Math.floor(x0-.5)-crop.x)>>5,top=(Math.floor(y0-.5)-crop.y)>>5;
    const right=(Math.floor(x1-.5)+1-crop.x)>>5,bottom=(Math.floor(y1-.5)+1-crop.y)>>5;
    const first=(top*w+left)*32;
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      if(!flags[y*cols+x]||words[(y*w+x)*32]!==words[first])return -1;
    }
    return first;
  };
}

// A scheduling hint only. Sparse/solid art still benefits from block
// classification. For photographs avoid scanning the whole image twice.
export function mostlyFlat(words:Uint32Array,width:number,height:number,threshold=24){
  if(width<32||height<32)return false;
  let flat=0;
  for(let i=0;i<64;i++){
    const p=Math.floor(i*(words.length-31*width-32)/64);
    if(words[p]===words[p+1]&&words[p]===words[p+31]&&words[p]===words[p+31*width])flat++;
  }
  return flat>threshold;
}

export function resampleAffine(source:Uint8Array,out:Uint8ClampedArray,width:number,height:number,
  inverse:Inverse,t:Transform,tile:Tile={x:0,y:0,w:width,h:height},crop:Tile=tile,
  stride=tile.w,offset=0,classifyInput=true,opaque?:boolean,scratch?:{row:Coordinates;columns:Coordinates}){
  const words=new Uint32Array(source.buffer,source.byteOffset,source.length/4);
  const dst=new Uint32Array(out.buffer,out.byteOffset,out.length/4);
  const bias=-crop.x-crop.y*crop.w;
  const quarter=t.angle%90===0&&Math.abs(t.sx)===1&&Math.abs(t.sy)===1&&!t.shear;
  if(!t.angle&&!t.shear){
    if(quarter&&[t.dx,t.dy,t.cx*2,t.cy*2].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<2**30)){
      // Whole-pixel flips and shifts need no weights. Zero alpha always
      // discards hidden RGB, including at the last column of a crop.
      const q=inverse(tile.x+.5,tile.y+.5),x0=Math.floor(q.x),y0=Math.floor(q.y);
      const left=Math.max(0,t.sx===1?-x0:x0+1-width);
      const right=Math.min(tile.w,t.sx===1?width-x0:x0+1);
      for(let y=0;y<tile.h;y++){
        const j=y0+y*t.sy;
        if(j<0||j>=height)continue;
        let at=j*crop.w+x0+left*t.sx+bias;
        for(let x=left;x<right;x++,at+=t.sx){
          const word=words[at]!;
          if(word>>>24)dst[offset+y*stride+x]=word;
        }
      }
      return out;
    }
    if(Math.abs(t.sy)>=.75&&tile.w>=64&&tile.h>=8){
      axisBlocks(words,width,height,inverse,tile,crop,opaque??opaqueInput(source,width,height,crop),
        ()=>null,{dst,stride,offset});
      return out;
    }
  }
  const classify=classifyInput&&tile.w*tile.h>=65536&&mostlyFlat(words,crop.w,crop.h)?classifyBlocks(words,crop):undefined;
  const solid=!quarter&&!classify&&(opaque??opaqueInput(source,width,height,crop));
  const {xx:xs,yy:ys}=scratch?.row??coordinates(tile.w);
  const cos=Math.cos(t.angle*Math.PI/180),sin=Math.sin(t.angle*Math.PI/180);
  // Resolve column and row contributions independently, preserving the
  // order of operations in inverseTransform (no cumulative stepping error).
  const {xx,yy:yx}=scratch?.columns??coordinates(tile.w);
  for(let x=0;x<tile.w;x++){
    const dx=tile.x+x+.5-t.cx-t.dx;
    xx[x]=dx*cos;yx[x]=-dx*sin;
  }
  const block=classify||Math.abs(t.sx*t.sy)<.5?32:tile.w;
  for(let y0=0;y0<tile.h;y0+=32)for(let x0=0;x0<tile.w;x0+=block){
    const x1=Math.min(tile.w,x0+block),y1=Math.min(tile.h,y0+32);
    // Outside or constant areas need no per-pixel interpolation. A guard
    // texel around the inverse corners also covers floating-point ties.
    const a=inverse(tile.x+x0,tile.y+y0),b=inverse(tile.x+x1,tile.y+y0);
    const c=inverse(tile.x+x0,tile.y+y1),d=inverse(tile.x+x1,tile.y+y1);
    const left=Math.min(a.x,b.x,c.x,d.x)-1,right=Math.max(a.x,b.x,c.x,d.x)+1;
    const top=Math.min(a.y,b.y,c.y,d.y)-1,bottom=Math.max(a.y,b.y,c.y,d.y)+1;
    if(right<0||bottom<0||left>width||top>height)continue;
    if(classify&&left>=.5&&top>=.5&&right<width-.5&&bottom<height-.5){
      const pos=classify(left,top,right,bottom);
      if(pos>=0){
        if(source[pos*4+3])for(let y=y0;y<y1;y++)dst.fill(words[pos]!,offset+y*stride+x0,offset+y*stride+x1);
        continue;
      }
    }
    if(!quarter&&!classify&&left>=.5&&top>=.5&&right<width-.5&&bottom<height-.5){
      // The entire block is interior. Avoid repeating the per-texel
      // coverage check for its precomputed coordinates.
      for(let y=y0;y<y1;y++){
        const dy=tile.y+y+.5-t.cy-t.dy,xy=dy*sin,yy=dy*cos,row=offset+y*stride;
        for(let x=x0;x<x1;x++){
          const v=(yx[x]!+yy)/t.sy,u=(xx[x]!+xy-t.shear*v)/t.sx;
          xs[x]=u+t.cx;ys[x]=v+t.cy;
        }
        (solid?interior:mixedInterior)(words,crop.w,bias,xs,ys,x0,x1,dst,row);
      }
      continue;
    }
    for(let y=y0;y<y1;y++){
      const dy=tile.y+y+.5-t.cy-t.dy,xy=dy*sin,yy=dy*cos;
      for(let x=x0;x<x1;x++){
        const v=(yx[x]!+yy)/t.sy,u=(xx[x]!+xy-t.shear*v)/t.sx;
        xs[x]=u+t.cx;ys[x]=v+t.cy;
      }
      if(solid)partitionRow(words,width,height,crop.w,bias,xs,ys,x0,x1,dst,offset+y*stride,undefined,true);
      else mixRow(words,width,height,crop.w,bias,xs,ys,x0,x1,dst,offset+y*stride,quarter);
    }
  }
  return out;
}

// Each displacement vanishes outside the union of dab footprints. A
// protect or restore dab can change an existing offset but cannot create
// one on its own. Preserve the immutable background between distant dabs.
export function warpBands(strokes:NonNullable<Transform['liquify']>,w:number,h:number,sx:number,sy:number){
  const cols=Math.ceil(w/32),rows=Math.ceil(h/32),active=new Uint8Array(cols*rows);
  for(const stroke of strokes){
    if(stroke.mode==='protect'||stroke.mode==='unprotect'||stroke.mode==='restore')continue;
    for(const p of stroke.points){
      const r=stroke.radius*Math.max(.2,Math.sqrt(p.pressure));
      const left=Math.max(0,Math.floor(((p.x-r)/sx-1)/32));
      const right=Math.min(cols,Math.ceil(((p.x+r)/sx+1)/32));
      if(left>=right)continue;
      const top=Math.max(0,Math.floor(((p.y-r)/sy-1)/32));
      const bottom=Math.min(rows,Math.ceil(((p.y+r)/sy+1)/32));
      for(let y=top;y<bottom;y++)active.fill(1,y*cols+left,y*cols+right);
    }
  }
  return Array.from({length:rows},(_,row)=>{
    const spans:{start:number;end:number}[]=[];
    for(let x=0;x<cols;){
      if(!active[row*cols+x]){x++;continue;}
      const start=32*x++;
      while(x<cols&&active[row*cols+x])x++;
      spans.push({start,end:Math.min(w,32*x)});
    }
    return spans;
  });
}

export function resampleMapped(source:Uint8Array,out:Uint8ClampedArray,width:number,height:number,
  w:number,h:number,inverse:Inverse,nearest:boolean,x0:number,y0:number,x1:number,y1:number,
  mappedSample?:(p:number,x:number,y:number)=>void,
  options:{crop?:Tile|undefined;stride?:number;offset?:number;strokes?:Transform['liquify'];
    opaque?:boolean;preparedRows?:ReturnType<NonNullable<Inverse['rows']>>|undefined}={}){
  const {crop,stride=w,offset=0,strokes}=options;
  const words=new Uint32Array(source.buffer,source.byteOffset,source.length/4);
  const dst=new Uint32Array(out.buffer,out.byteOffset,out.length/4);
  const sx=width/w,sy=height/h;
  const sourceStride=crop?.w??width,bias=crop?-crop.x-crop.y*sourceStride:0;
  const solid=!nearest&&!strokes&&(options.opaque??((x1-x0)*(y1-y0)>width*height/2&&opaqueInput(source,width,height,crop)));
  const rows=options.preparedRows??inverse.rows?.(x0,x1,sx);
  const xs=rows?.xx??new Float64Array(x1),ys=rows?.yy??new Float64Array(x1);
  const bands=strokes?warpBands(strokes,w,h,sx,sy):null;
  const range=[{start:x0,end:x1}];
  for(let y=y0;y<y1;y++)for(const {start,end} of bands?.[y>>5]??range){
    const py=(y+.5)*sy,row=y*stride+offset;
    if(bands)dst.fill(0,row+start,row+end);
    if(rows)rows.fill(py,start,end);
    else for(let x=start;x<end;x++){
      const q=inverse((x+.5)*sx,py);xs[x]=q.x;ys[x]=q.y;
    }
    if(mappedSample)for(let x=start;x<end;x++)mappedSample(row+x,xs[x]!,ys[x]!);
    // Retry without crops if a nearly singular map escapes its planned source.
    if(crop&&nearest)for(let x=start;x<end;x++){
      const u=xs[x]!,v=ys[x]!;
      if(u>-.5&&v>-.5&&u<width+.5&&v<height+.5&&
        (crop.x>0&&u<crop.x+.5||crop.y>0&&v<crop.y+.5||crop.x+crop.w<width&&u>=crop.x+crop.w-.5||crop.y+crop.h<height&&v>=crop.y+crop.h-.5))
        throw Error('変形の読み取り範囲を再計算します。');
    }
    if(solid||crop&&!nearest)partitionRow(words,width,height,sourceStride,bias,xs,ys,start,end,dst,row,crop,solid);
    else if(!nearest)mixRow(words,width,height,sourceStride,bias,xs,ys,start,end,dst,row,false);
    else for(let x=start;x<end;x++){
      const u=xs[x]!,v=ys[x]!;
      if(u>=0&&u<width&&v>=0&&v<height){
        const value=words[Math.floor(v)*sourceStride+Math.floor(u)+bias]!;
        if(value>>>24)dst[row+x]=value;
      }
    }
  }
  return out;
}


// A local liquify edit still produces an entire new canonical surface.
// Emit its final blocks once, copying only the unchanged spans. Never give
// the caller a view into the immutable input, including untouched blocks.
export function renderLiquifyBlocks(source:Uint8Array,width:number,height:number,t:Transform){
  const strokes=t.liquify??[],bands=warpBands(strokes,width,height,1,1);
  const {xx,yy,fill}=liquifyMapping(strokes).rows(width,1);
  const words=new Uint32Array(source.buffer,source.byteOffset,width*height);
  const blocks:Uint8Array<ArrayBuffer>[]=[];
  for(let top=0;top<height;top+=T){
    const row=Array.from({length:Math.ceil(width/T)},()=>{
      const dst=new Uint32Array(T*T);
      blocks.push(new Uint8Array(dst.buffer));
      return dst;
    });
    for(let y=top;y<Math.min(height,top+T);y++){
      const spans=bands[y>>5]!,offset=(y-top)*T;
      for(const {start,end} of spans)fill(y+.5,start,end);
      for(let col=0,x=0;col<row.length;col++,x+=T){
        const limit=Math.min(width,x+T),dst=row[col]!,bias=offset-x,src=y*width;
        let i=x;
        for(const span of spans){
          const start=Math.max(x,span.start),end=Math.min(limit,span.end);
          if(start>=end)continue;
          for(;i<start;i++){
            const word=words[src+i]!;
            if(word>>>24)dst[bias+i]=word;
          }
          mixRow(words,width,height,width,0,xx,yy,start,end,dst,bias,false);
          i=end;
        }
        for(;i<limit;i++){
          const word=words[src+i]!;
          if(word>>>24)dst[bias+i]=word;
        }
      }
    }
  }
  return {width,height,blocks};
}

// Run one output partition either in the owning worker's full buffers or
// in a helper with a tightly cropped input and an independently owned output.
export function renderPartition(source:Uint8Array,width:number,height:number,t:Transform,
  inverse:Inverse,tile:Tile,crop?:Tile,output?:Uint8ClampedArray){
  const {x,y,w,h}=tile,stride=output?width:w;
  const dst=output??new Uint8ClampedArray(w*h*4);
  if(t.mode==='affine')return resampleAffine(source,dst,width,height,inverse,t,tile,
    crop??{x:0,y:0,w:width,h:height},stride,output?y*width+x:0);
  return resampleMapped(source,dst,width,height,width,height,inverse,false,x,y,x+w,y+h,
    undefined,{crop,stride,offset:output?0:-y*w-x,opaque:opaqueInput(source,width,height,crop)});
}

// Adjacent bilinear samples share a horizontal row. Keep its unrounded
// premultiplied channels and selection coverage in two short buffers.
// Each pair of rows fits in 16 KiB and survives vertical flips and zoom.
export function selectedAxis(source:Uint8Array,mask:Uint8Array,out:Uint8ClampedArray,
  width:number,height:number,inverse:Inverse,left:Int32Array,weight:Float64Array,
  bands:readonly (readonly {start:number;end:number}[])[]){
  const words=new Uint32Array(source.buffer,source.byteOffset,width*height),dst=new Uint32Array(out.buffer);
  const py=new Float64Array(height);
  for(let y=0;y<height;y++)py[y]=inverse(.5,y+.5).y;
  const lines=[new Float64Array(4*T),new Float64Array(4*T)],keys=[NaN,NaN];
  const horizontal=(y:number,from:number,to:number)=>{
    const slot=y&1,line=lines[slot]!;
    if(keys[slot]===y)return line;
    keys[slot]=y;
    if(!(y>=0&&y<height)){line.fill(0);return line;}
    const row=y*width;
    for(let x=from,k=0;x<to;x++,k+=4){
      const l=left[x]!,p=row+l,u=weight[x]!,v=1-u;
      const a=l>=0?words[p]!|0:0,b=l>=-1&&l+1<width?words[p+1]!|0:0;
      const aa=a?opacity[a>>>24]!*opacity[mask[p]!]!:0;
      const ab=b?opacity[b>>>24]!*opacity[mask[p+1]!]!:0;
      line[k]=(a&255)*aa*v+(b&255)*ab*u;
      line[k+1]=(a&0xff00)*aa*v+(b&0xff00)*ab*u;
      line[k+2]=(a&0xff0000)*aa*v+(b&0xff0000)*ab*u;
      line[k+3]=aa*v+ab*u;
    }
    return line;
  };
  for(let top=0;top<height;top+=32)for(const {start,end} of bands[top>>5]!){
    for(let from=start;from<end;from+=T){
      const to=Math.min(from+T,end),bottom=Math.min(top+32,height);
      keys[0]=keys[1]=NaN;
      for(let y=top;y<bottom;y++){
        const j=Math.floor(py[y]!-.5),fy=py[y]!-j-.5,my=1-fy;
        const a=horizontal(j,from,to),b=horizontal(j+1,from,to);
        for(let p=y*width+from,k=0,limit=y*width+to;p<limit;p++,k+=4){
          const moved=a[k+3]!*my+b[k+3]!*fy;
          if(moved===1){
            dst[p]=red(a[k]!*my+b[k]!*fy)|green(a[k+1]!*my+b[k+1]!*fy)|
              blue(a[k+2]!*my+b[k+2]!*fy)|0xff000000;
            continue;
          }
          const original=words[p]!|0,base=opacity[original>>>24]!;
          const uncovered=Math.min(1-moved,1-opacity[mask[p]!]!),alpha=moved+base*uncovered;
          if(!alpha)continue;
          if(!moved){dst[p]=(original&0xffffff)|(red(alpha*255)<<24);continue;}
          const r=a[k]!*my+b[k]!*fy+(original&255)*base*uncovered;
          const g=a[k+1]!*my+b[k+1]!*fy+(original&0xff00)*base*uncovered;
          const bl=a[k+2]!*my+b[k+2]!*fy+(original&0xff0000)*base*uncovered;
          dst[p]=red(r/alpha)|green(g/alpha)|blue(bl/alpha)|(red(alpha*255)<<24);
        }
      }
    }
  }
  return out;
}

// Vertical neighbours share their horizontal interpolation. Keep one row
// of unrounded channels and consume it as the next row replaces it.
function solidRow(words:Uint32Array,row:number,xs:Int32Array,fx:Float64Array,
  from:number,to:number,fy:number,prev:Float64Array,dst:Uint32Array,offset:number){
  const my=1-fy;
  for(let i=from,k=0;i<to;i++,k+=3){
    const at=row+xs[i]!,a=words[at]!|0,b=words[at+1]!|0;
    const u=fx[i]!,v=1-u;
    const r=(a&255)*v+(b&255)*u,g=(a&0xff00)*v+(b&0xff00)*u,bl=(a&0xff0000)*v+(b&0xff0000)*u;
    dst[offset+i]=red(prev[k]!*my+r*fy)|green(prev[k+1]!*my+g*fy)|blue(prev[k+2]!*my+bl*fy)|0xff000000;
    prev[k]=r;prev[k+1]=g;prev[k+2]=bl;
  }
}
function alphaRow(words:Uint32Array,row:number,xs:Int32Array,fx:Float64Array,
  from:number,to:number,fy:number,prev:Float64Array,dst:Uint32Array,offset:number){
  const my=1-fy;
  for(let i=from,k=0;i<to;i++,k+=4){
    const at=row+xs[i]!,a=words[at]!|0,b=words[at+1]!|0;
    const u=fx[i]!,v=1-u,aa=opacity[a>>>24]!,ab=opacity[b>>>24]!;
    const r=(a&255)*aa*v+(b&255)*ab*u,g=(a&0xff00)*aa*v+(b&0xff00)*ab*u;
    const bl=(a&0xff0000)*aa*v+(b&0xff0000)*ab*u,alpha=aa*v+ab*u;
    const z=prev[k+3]!*my+alpha*fy;
    dst[offset+i]=z?red((prev[k]!*my+r*fy)/z)|green((prev[k+1]!*my+g*fy)/z)|
      blue((prev[k+2]!*my+bl*fy)/z)|(red(z*255)<<24):0;
    prev[k]=r;prev[k+1]=g;prev[k+2]=bl;prev[k+3]=alpha;
  }
}

// Most photographs and paintings mix large opaque and clear areas on the
// same layer. A global opacity check cannot distinguish those from soft
// edges. Inspect just the horizontal samples touched by one output span.
function coverage(words:Uint32Array,start:number,end:number){
  const alpha=words[start]!>>>24;
  if(alpha===255){
    let i=start;
    for(;i+3<end;i+=4)if((words[i]!&words[i+1]!&words[i+2]!&words[i+3]!)>>>24!==255)return 1;
    for(;i<end;i++)if(words[i]!>>>24!==255)return 1;
    return 2;
  }
  if(alpha)return 1;
  let i=start;
  for(;i+3<end;i+=4)if((words[i]!|words[i+1]!|words[i+2]!|words[i+3]!)>>>24)return 1;
  for(;i<end;i++)if(words[i]!>>>24)return 1;
  return 0;
}

// Axis-aligned scaling, reflection and fractional translation all use a
// monotone source row. Never round its horizontal result to an intermediate
// pixel. A translation can also omit entire blocks outside the intersection.
export function axisBlocks<E>(words:Uint32Array,width:number,height:number,inverse:Inverse,
  tile:Tile,crop:Tile,opaque:boolean,empty:()=>E,
  surface?:{dst:Uint32Array;stride:number;offset:number}){
  const blocks:Array<Uint8Array<ArrayBuffer>|E>=[];
  const prev=new Float64Array(4*T),ix=new Int32Array(tile.w),fx=new Float64Array(tile.w);
  const xs=new Float64Array(tile.w),ys=new Float64Array(tile.w),py=new Float64Array(tile.h);
  const sw=crop.w,bias=-crop.x-crop.y*sw;
  let left=tile.w,right=0;
  for(let i=0;i<tile.w;i++){
    const x=inverse(tile.x+i+.5,.5).x;
    if(!(x>-.5&&x<width+.5))continue;
    left=Math.min(left,i);right=i+1;
    xs[i]=x;ix[i]=Math.floor(x-.5);fx[i]=x-ix[i]!-.5;
  }
  let l=left,r=right;
  while(l<r&&(ix[l]!<0||ix[l]!>=width-1))l++;
  while(r>l&&(ix[r-1]!<0||ix[r-1]!>=width-1))r--;
  for(let j=0;j<tile.h;j++)py[j]=inverse(.5,tile.y+j+.5).y;
  const reverse=py[0]!>py[tile.h-1]!;
  const columns=Math.ceil(tile.w/T);
  for(let x=0;x<tile.w;x+=T){
    const start=Math.max(x,left),end=Math.min(right,x+T);
    const from=Math.max(l,start),to=Math.min(r,end);
    const lo=from<to?Math.min(ix[from]!,ix[to-1]!):0,hi=from<to?Math.max(ix[from]!,ix[to-1]!)+2:0;
    let previous=-1,prior=1;
    let row=opaque?solidRow:alphaRow;
    for(let top=0;top<tile.h;top+=T){
      const bottom=Math.min(tile.h,top+T),index=top/T*columns+x/T;
      const first=reverse?bottom-1:top,last=reverse?top:bottom-1;
      if(start>=end||py[first]!>=height+.5||py[last]!<=-.5){
        if(!surface)blocks[index]=empty();
        continue;
      }
      const block=surface?undefined:new Uint32Array(T*T);
      if(block)blocks[index]=new Uint8Array(block.buffer);
      const dst=surface?.dst??block!;
      for(let line=top;line<bottom;line++){
        const j=reverse?first-(line-top):line;
        const y=py[j]!;
        if(!(y>-.5&&y<height+.5))continue;
        const iy=Math.floor(y-.5),offset=surface?surface.offset+j*surface.stride:(j-top)*T-x;
        if(iy<0||iy>=height-1||from>=to){
          ys.fill(y,start,end);
          mixRow(words,width,height,sw,bias,xs,ys,start,end,dst,offset,false);
          continue;
        }
        if(start!==from||end!==to){
          ys.fill(y,start,from);ys.fill(y,to,end);
          mixRow(words,width,height,sw,bias,xs,ys,start,from,dst,offset,false);
          mixRow(words,width,height,sw,bias,xs,ys,to,end,dst,offset,false);
        }
        if(!opaque){
          const at=iy*sw+bias;
          const a=previous===iy?prior:coverage(words,at+lo,at+hi);
          const b=prior=coverage(words,at+sw+lo,at+sw+hi);
          if(!(a|b)){previous=-1;continue;}
          const next=(a&b)===2?solidRow:alphaRow;
          if(next!==row){previous=-1;row=next;}
        }
        if(previous!==iy)row(words,iy*sw+bias,ix,fx,from,to,1,prev,dst,offset);
        previous=iy+1;
        row(words,previous*sw+bias,ix,fx,from,to,y-iy-.5,prev,dst,offset);
      }
    }
  }
  return blocks;
}

// For an aligned right-angle rotation, the source address changes by
// two constant integer strides. Preserve interpolation at the frame and
// around zero-alpha pixels (even hidden RGB can depend on rounding there).
function copyTurn(words:Uint32Array,width:number,height:number,inverse:Inverse,tile:Tile,
  step:number,line:number,dst:Uint32Array,{xx,yy}:Coordinates){
  const a=inverse(tile.x+.5,tile.y+.5),b=inverse(tile.x+tile.w-.5,tile.y+tile.h-.5);
  const u=Math.floor(a.x),v=Math.floor(a.y),r=Math.floor(b.x),s=Math.floor(b.y);
  if(Math.min(u,r)<0||Math.min(v,s)<0||Math.max(u,r)>=width||Math.max(v,s)>=height)return false;
  for(let j=0,start=v*width+u;j<tile.h;j++,start+=line){
    for(let i=0,at=start;i<tile.w;i++,at+=step){
      const word=words[at]!;
      if(word>>>24){dst[j*T+i]=word;continue;}
      // Only a transparent centre next to a visible texel can acquire
      // hidden colour through floating-point residuals of sin/cos.
      if(at>width&&at<words.length-width-1&&
        !((words[at-1]!|words[at+1]!|words[at-width-1]!|words[at-width]!|words[at-width+1]!|
          words[at+width-1]!|words[at+width]!|words[at+width+1]!)>>>24))continue;
      const p=inverse(tile.x+i+.5,tile.y+j+.5);
      xx[0]=p.x;yy[0]=p.y;
      mixRow(words,width,height,width,0,xx,yy,0,1,dst,j*T+i,false);
    }
  }
  return true;
}

// A dense commit can write directly into canonical RGBA blocks. Global
// coordinates and sample order are identical to a contiguous partition.
// Do not classify the same input crop once per destination block.
export function renderBlocks(source:Uint8Array,width:number,height:number,t:Transform,
  inverse:Inverse,tile:Tile,crop?:Tile,knownOpaque?:boolean){
  const blocks:Uint8Array<ArrayBuffer>[]=[];
  const input=crop??{x:0,y:0,w:width,h:height};
  const opaque=knownOpaque??opaqueInput(source,width,height,input);
  if(t.mode==='affine'&&t.angle===0&&!t.shear&&Math.abs(t.sy)>=.75&&
      (Math.abs(t.sx)!==1||Math.abs(t.sy)!==1||!Number.isInteger(t.dx)||!Number.isInteger(t.dy))){
    return axisBlocks(new Uint32Array(source.buffer,source.byteOffset,source.length/4),
      width,height,inverse,tile,input,opaque,()=>new Uint8Array(T*T*4));
  }
  let turn:{words:Uint32Array;step:number;line:number}|undefined;
  if(!crop&&t.mode==='affine'&&t.angle&&t.angle%90===0&&Math.abs(t.angle)<=360&&
    t.interpolation==='bilinear'&&Math.abs(t.sx)===1&&Math.abs(t.sy)===1&&!t.shear&&
    (t.angle%180===0||Number.isInteger(t.cx+t.cy))&&[width,height,t.cx*2,t.cy*2,t.dx,t.dy].every(
      n=>Number.isInteger(n)&&Math.abs(n)<=32768)){
    const a=t.angle*Math.PI/180,c=Math.round(Math.cos(a)),s=Math.round(Math.sin(a));
    turn={words:new Uint32Array(source.buffer,source.byteOffset,width*height),
      step:c*t.sx-s*t.sy*width,line:s*t.sx+c*t.sy*width};
  }
  const warp=T===256&&tile.w*tile.h>=262144?blockWarp(source,width,height,t,inverse,input):undefined;
  const right=tile.x+tile.w,bottom=tile.y+tile.h;
  // Only one destination block is written at a time. Share the same
  // scratch rows across the partition, retaining per-column mesh spans.
  const affine=t.mode==='affine'?{row:coordinates(T),columns:coordinates(T)}:undefined;
  const rows=[];
  if(inverse.rows){
    const shared=coordinates(right);
    for(let x=tile.x;x<right;x+=T)rows.push(inverse.rows(x,Math.min(x+T,right),1,true,shared));
  }
  for(let y=tile.y;y<bottom;y+=T)for(let x=tile.x;x<right;x+=T){
    const w=Math.min(T,right-x),h=Math.min(T,bottom-y);
    const rendered=warp?.(x,y,w,h);
    if(rendered){blocks.push(rendered);continue;}
    const out=new Uint8ClampedArray(T*T*4);
    if(turn&&copyTurn(turn.words,width,height,inverse,{x,y,w,h},turn.step,turn.line,new Uint32Array(out.buffer),affine!.row)){
      blocks.push(new Uint8Array(out.buffer));
      continue;
    }
    if(t.mode==='affine')resampleAffine(source,out,width,height,inverse,t,{x,y,w,h},input,T,0,false,opaque,affine);
    else resampleMapped(source,out,width,height,width,height,inverse,false,x,y,x+w,y+h,
      undefined,{opaque,crop,stride:T,offset:-y*T-x,preparedRows:rows[(x-tile.x)/T]});
    blocks.push(new Uint8Array(out.buffer));
  }
  return blocks;
}

// Small group members need neither a full-document input nor a full output.
// Map each pixel in global coordinates before subtracting the crop origin.
// Outside the verified alpha bounds all bilinear terms are transparent.
export function renderLocalAffine(source:Uint8Array,crop:Tile,tile:Tile,t:Transform,inverse:Inverse){
  const words=new Uint32Array(source.buffer,source.byteOffset,crop.w*crop.h);
  const dst=new Uint32Array(tile.w*tile.h);
  const xx=new Float64Array(tile.w),yy=new Float64Array(tile.w);
  const quarter=t.angle%90===0&&Math.abs(t.sx)===1&&Math.abs(t.sy)===1&&!t.shear;
  for(let y=0;y<tile.h;y++){
    for(let x=0;x<tile.w;x++){
      const p=inverse(tile.x+x+.5,tile.y+y+.5);
      xx[x]=p.x-crop.x;yy[x]=p.y-crop.y;
    }
    mixRow(words,crop.w,crop.h,crop.w,0,xx,yy,0,tile.w,dst,y*tile.w,quarter);
  }
  return new Uint8ClampedArray(dst.buffer);
}

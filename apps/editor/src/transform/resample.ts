import type {Point,Transform} from './geometry';

export type Tile={x:number;y:number;w:number;h:number};
type Inverse=(x:number,y:number)=>Point;
// Exact double-precision values used by every premultiplied sample.
const opacity=Float64Array.from({length:256},(_,i)=>i/255);

// Only the *index* is crop-relative. Subtracting the crop offset before
// computing the interpolation weights would change rounding at half bytes.
function sampler(source:Uint8Array,out:Uint8ClampedArray,width:number,height:number,crop:Tile){
  const words=new Uint32Array(source.buffer,source.byteOffset,source.length/4);
  const dst=new Uint32Array(out.buffer);
  const stride=crop.w,bias=-crop.x-crop.y*stride;
  function bilinear(x:number,y:number,p:number){
    if(!(x>-.5&&x<width+.5&&y>-.5&&y<height+.5))return;
    const l=Math.floor(x-.5),j=Math.floor(y-.5),fx=x-l-.5,fy=y-j-.5;
    const pos=j*stride+l+bias,a=pos*4,b=a+4,c=a+4*stride,d=c+4,i=p*4;
    const interior=l>=0&&j>=0&&l+1<width&&j+1<height;
    if(interior){
      const value=words[pos]!;
      if(value===words[pos+1]&&value===words[pos+stride]&&value===words[pos+stride+1]){
        if(source[a+3])dst[p]=value;
        return;
      }
      const A=source[a+3]!,B=source[b+3]!,C=source[c+3]!,D=source[d+3]!;
      if((A&B&C&D)===255){
        for(let k=0;k<3;k++)out[i+k]=(source[a+k]!*(1-fx)+source[b+k]!*fx)*(1-fy)
          +(source[c+k]!*(1-fx)+source[d+k]!*fx)*fy;
        out[i+3]=255;
        return;
      }
      const aa=opacity[A]!,ab=opacity[B]!,ac=opacity[C]!,ad=opacity[D]!;
      const alpha=(aa*(1-fx)+ab*fx)*(1-fy)+(ac*(1-fx)+ad*fx)*fy;
      if(!alpha)return;
      for(let k=0;k<3;k++){
        out[i+k]=((source[a+k]!*aa*(1-fx)+source[b+k]!*ab*fx)*(1-fy)
          +(source[c+k]!*ac*(1-fx)+source[d+k]!*ad*fx)*fy)/alpha;
      }
      out[i+3]=alpha*255;
      return;
    }
    const aa=l>=0&&j>=0?source[a+3]!/255:0,ab=l+1<width&&j>=0?source[b+3]!/255:0;
    const ac=l>=0&&j+1<height?source[c+3]!/255:0,ad=l+1<width&&j+1<height?source[d+3]!/255:0;
    const alpha=(aa*(1-fx)+ab*fx)*(1-fy)+(ac*(1-fx)+ad*fx)*fy;
    if(!alpha)return;
    out[i+3]=alpha*255;
    for(let k=0;k<3;k++){
      const upper=(aa?source[a+k]!*aa*(1-fx):0)+(ab?source[b+k]!*ab*fx:0);
      const lower=(ac?source[c+k]!*ac*(1-fx):0)+(ad?source[d+k]!*ad*fx:0);
      out[i+k]=(upper*(1-fy)+lower*fy)/alpha;
    }
  }
  return {words,dst,bilinear};
}

// A block can be painted in one operation only if *all* its source texels
// (including neighbours used by interpolation) have exactly the same RGBA.
// The table costs one byte per 32x32 pixels and is local to a single render.
function classifyBlocks(words:Uint32Array,source:Uint8Array,crop:Tile){
  const {w,h}=crop,cols=Math.ceil(w/32),rows=Math.ceil(h/32);
  const flags=new Uint8Array(cols*rows);
  for(let by=0;by<h;by+=32)for(let bx=0;bx<w;bx+=32){
    const right=Math.min(w,bx+32),bottom=Math.min(h,by+32),color=words[by*w+bx]!;
    let flag=3;
    test:for(let y=by;y<bottom;y++)for(let i=y*w+bx,end=y*w+right;i<end;i++){
      if(words[i]!==color)flag&=1;
      if(source[i*4+3]!==255)flag&=2;
      if(!flag)break test;
    }
    flags[(by>>5)*cols+(bx>>5)]=flag;
  }
  return (x0:number,y0:number,x1:number,y1:number)=>{
    const left=(Math.floor(x0-.5)-crop.x)>>5,top=(Math.floor(y0-.5)-crop.y)>>5;
    const right=(Math.floor(x1-.5)+1-crop.x)>>5,bottom=(Math.floor(y1-.5)+1-crop.y)>>5;
    const first=(top*w+left)*32;
    let flag=3;
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      flag&=flags[y*cols+x]!;
      if(words[(y*w+x)*32]!==words[first])flag&=1;
      if(!flag)return -2;
    }
    // Solid returns the first source position, opaque returns -1,
    // other interior blocks return -2.
    return (flag&2)?first:-1;
  };
}

export function resampleAffine(source:Uint8Array,out:Uint8ClampedArray,width:number,height:number,
  inverse:Inverse,t:Transform,tile:Tile={x:0,y:0,w:width,h:height},crop:Tile=tile){
  const {words,dst,bilinear}=sampler(source,out,width,height,crop);
  const quarter=t.angle%90===0&&Math.abs(t.sx)===1&&Math.abs(t.sy)===1&&!t.shear;
  const classify=tile.w*tile.h>=65536?classifyBlocks(words,source,crop):undefined;
  const cos=Math.cos(t.angle*Math.PI/180),sin=Math.sin(t.angle*Math.PI/180);
  // Resolve column and row contributions independently, preserving the
  // order of operations in inverseTransform (no cumulative stepping error).
  const xx=new Float64Array(tile.w),yx=new Float64Array(tile.w);
  for(let x=0;x<tile.w;x++){
    const dx=tile.x+x+.5-t.cx-t.dx;
    xx[x]=dx*cos;yx[x]=-dx*sin;
  }
  for(let y0=0;y0<tile.h;y0+=32)for(let x0=0;x0<tile.w;x0+=32){
    const x1=Math.min(tile.w,x0+32),y1=Math.min(tile.h,y0+32);
    // Outside or constant areas need no per-pixel interpolation. A guard
    // texel around the inverse corners also covers floating-point ties.
    const a=inverse(tile.x+x0,tile.y+y0),b=inverse(tile.x+x1,tile.y+y0);
    const c=inverse(tile.x+x0,tile.y+y1),d=inverse(tile.x+x1,tile.y+y1);
    const left=Math.min(a.x,b.x,c.x,d.x)-1,right=Math.max(a.x,b.x,c.x,d.x)+1;
    const top=Math.min(a.y,b.y,c.y,d.y)-1,bottom=Math.max(a.y,b.y,c.y,d.y)+1;
    if(right<0||bottom<0||left>width||top>height)continue;
    let opaque=false,interior=false;
    if(classify&&left>=.5&&top>=.5&&right<width-.5&&bottom<height-.5){
      const pos=classify(left,top,right,bottom);
      opaque=pos===-1;interior=true;
      if(pos>=0){
        if(source[pos*4+3])for(let y=y0;y<y1;y++)dst.fill(words[pos]!,y*tile.w+x0,y*tile.w+x1);
        continue;
      }
    }
    for(let y=y0;y<y1;y++){
      const dy=tile.y+y+.5-t.cy-t.dy,xy=dy*sin,yy=dy*cos;
      for(let x=x0;x<x1;x++){
        const v=(yx[x]!+yy)/t.sy,u=(xx[x]!+xy-t.shear*v)/t.sx;
        const qx=u+t.cx,qy=v+t.cy,p=y*tile.w+x;
        if(quarter){
          const l=Math.floor(qx),j=Math.floor(qy),at=(j-crop.y)*crop.w+l-crop.x;
          if(l>=0&&l<width&&j>=0&&j<height&&source[at*4+3]&&
            Math.abs(qx-l-.5)<1e-10&&Math.abs(qy-j-.5)<1e-10){
            dst[p]=words[at]!;continue;
          }
        }
        if(!interior){bilinear(qx,qy,p);continue;}
        const l=Math.floor(qx-.5),j=Math.floor(qy-.5),fx=qx-l-.5,fy=qy-j-.5;
        const i=p*4,A=((j-crop.y)*crop.w+l-crop.x)*4,B=A+4,C=A+4*crop.w,D=C+4;
        if(opaque){
          for(let k=0;k<3;k++)out[i+k]=(source[A+k]!*(1-fx)+source[B+k]!*fx)*(1-fy)
            +(source[C+k]!*(1-fx)+source[D+k]!*fx)*fy;
          out[i+3]=255;
        }else{
          const aa=opacity[source[A+3]!]!,ab=opacity[source[B+3]!]!;
          const ac=opacity[source[C+3]!]!,ad=opacity[source[D+3]!]!;
          const alpha=(aa*(1-fx)+ab*fx)*(1-fy)+(ac*(1-fx)+ad*fx)*fy;
          if(!alpha)continue;
          for(let k=0;k<3;k++)out[i+k]=((source[A+k]!*aa*(1-fx)+source[B+k]!*ab*fx)*(1-fy)
            +(source[C+k]!*ac*(1-fx)+source[D+k]!*ad*fx)*fy)/alpha;
          out[i+3]=alpha*255;
        }
      }
    }
  }
  return out;
}

export function resampleMapped(source:Uint8Array,out:Uint8ClampedArray,width:number,height:number,
  w:number,h:number,inverse:Inverse,nearest:boolean,x0:number,y0:number,x1:number,y1:number,
  mappedSample?:(p:number,x:number,y:number)=>void){
  const {words,dst,bilinear}=sampler(source,out,width,height,{x:0,y:0,w:width,h:height});
  const sx=width/w,sy=height/h;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const q=inverse((x+.5)*sx,(y+.5)*sy),p=y*w+x;
    mappedSample?.(p,q.x,q.y);
    if(!nearest)bilinear(q.x,q.y,p);
    else if(q.x>=0&&q.x<width&&q.y>=0&&q.y<height){
      const i=Math.floor(q.y)*width+Math.floor(q.x);
      if(source[i*4+3])dst[p]=words[i]!;
    }
  }
  return out;
}

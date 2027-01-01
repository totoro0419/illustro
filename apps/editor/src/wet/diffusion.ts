import {broad} from './broad';
import type {Area,Patch} from './paint';

type Lookup=(x:number,y:number)=>Patch|undefined;

// Separable tent kernel on immutable, premultiplied pigment. Store the sum
// and its first difference, then move a window in constant time per pixel:
// the second difference of the tent is +1 at both ends and -2 at the centre.
// An absent neighbour is outside the image, a clear sample still has weight.
export class WetDiffusion {
  private columns=new Int32Array(0);
  private delta=new Int32Array(0);
  private row=new Float64Array(0);
  private first=0;
  private end=0;
  private radius=0;
  private clip:Area|undefined;
  constructor(private readonly lookup:Lookup,private readonly bounds?:Area,private readonly grid=0){}

  private update(y:number,weight:number,change:number){
    const {columns,delta,first,end}=this;
    const clip=this.clip;
    if(clip&&(y<clip.y||y>=clip.y+clip.height))return;
    const right=clip?Math.min(end,clip.x+clip.width):end;
    for(let x=clip?Math.max(clip.x,first):first;x<right;){
      const source=this.lookup(x,y);
      // A pending live page is missing across its entire width.
      if(!source){x=this.grid?(Math.floor(x/this.grid)+1)*this.grid:x+1;continue;}
      const {area,pixels}=source;
      const limit=Math.min(right,area.x+area.width);
      let i=4*((y-area.y)*area.width+x-area.x),k=5*(x-first);
      for(;x<limit;x++,i+=4,k+=5){
        const a=pixels[i+3]!,r=pixels[i]!*a,g=pixels[i+1]!*a,b=pixels[i+2]!*a;
        if(weight){
          columns[k]!+=r*weight;columns[k+1]!+=g*weight;
          columns[k+2]!+=b*weight;columns[k+3]!+=a*weight;
          columns[k+4]!+=weight;
        }
        delta[k]!+=r*change;delta[k+1]!+=g*change;
        delta[k+2]!+=b*change;delta[k+3]!+=a*change;
        delta[k+4]!+=change;
      }
    }
  }
  // Reuse computed pigment only inside the immutable resident rectangle. A neighbouring preview can change its source between frames.
  private cached:Area|undefined;
  private stable=0;
  private values=new Float64Array(0);
  private flat=false;
  private top=0;
  private left=0;
  begin(left:number,right:number,top:number,bottom:number,radius:number,dx:number,dy:number,page?:Area,clip?:Area,capacity=65536){
    // Reserve room for the shared 704 KiB row ring inside the existing
    // 2 MiB filter budget. Individual preview windows retain their cap.
    if(broad)capacity=Math.min(capacity,43008);
    this.clip=clip;
    this.interior=false;
    // With a wide kernel, confirm the pressure has settled before
    // spending work ahead of the pen on an otherwise short-lived cache.
    this.stable=this.radius===radius?this.stable+1:0;
    const old=this.cached,oldFlat=this.flat;
    this.top=top;this.left=left;
    if(page&&old&&this.radius===radius&&left>=old.x&&top>=old.y&&right<=old.x+old.width&&bottom<=old.y+old.height)return;
    this.cached=undefined;this.flat=false;
    if(page&&this.stable>=(radius>20?2:1)&&(dx||dy)){
      const extra=Math.min(96,right-left)/Math.hypot(dx,dy);
      const ax=Math.ceil(Math.abs(dx)*extra),ay=Math.ceil(Math.abs(dy)*extra);
      const x=Math.max(page.x+(clip?.x===page.x?0:radius),left-(dx<0?ax:2));
      const y=Math.max(page.y+(clip?.y===page.y?0:radius),top-(dy<0?ay:2));
      const x1=page.x+page.width,y1=page.y+page.height;
      const width=Math.min(clip&&x1===clip.x+clip.width?x1:x1-radius,right+(dx>0?ax:2))-x;
      const height=Math.min(clip&&y1===clip.y+clip.height?y1:y1-radius,bottom+(dy>0?ay:2))-y;
      if(width*height<=capacity){
        this.cached={x,y,width,height};
        this.flat=this.uniform(x,y,width,height,radius,page);
        if(this.flat)return;
        const size=width*height*4;
        if(this.values.length<size){
          const step=size<32768?2048:8192;
          const grown=new Float64Array(Math.ceil(size/step)*step);
          if(old&&!oldFlat)grown.set(this.values);
          this.values=grown;
        }
        const right=x+width,bottom=y+height;
        // Borrow the overlapping samples before rebuilding the two exposed
        // strips. Each strip still includes the complete original halo.
        // No overlap may survive a radius change or a mutable neighbour.
        if(old&&!oldFlat){
          const l=Math.max(x,old.x),r=Math.min(right,old.x+old.width);
          const t=Math.max(y,old.y),b=Math.min(bottom,old.y+old.height);
          if(r-l>2*radius&&b-t>2*radius){
            // Strides can change after clipping. Copy upward-moving rows
            // from the top, then downward-moving rows from the bottom.
            const n=(r-l)*4;
            for(let j=t;j<b;j++){
              const src=((j-old.y)*old.width+l-old.x)*4,dst=((j-y)*width+l-x)*4;
              if(dst<src)this.values.copyWithin(dst,src,src+n);
            }
            for(let j=b-1;j>=t;j--){
              const src=((j-old.y)*old.width+l-old.x)*4,dst=((j-y)*width+l-x)*4;
              if(dst>src)this.values.copyWithin(dst,src,src+n);
            }
            if(y<t)this.fill(x,right,y,t);
            if(b<bottom)this.fill(x,right,b,bottom);
            if(x<l)this.fill(x,l,t,b);
            if(r<right)this.fill(r,right,t,b);
            return;
          }
        }
        this.fill(x,right,y,bottom);
        return;
      }
    }
    this.prepare(left,right,top,bottom,radius);
  }
  private fill(left:number,right:number,top:number,bottom:number){
    const {x,y,width}=this.cached!;
    this.prepare(left,right,top,bottom,this.radius);
    for(let j=top;j<bottom;j++)this.scan(j,top,this.values,((j-y)*width+left-x)*4);
  }
  // A flat patch stays constant under the full kernel. Check the
  // entire halo too, and retain the exact premultiplied rounding.
  private uniform(x:number,y:number,width:number,height:number,r:number,page:Area){
    if(x-r<page.x||y-r<page.y||x+width+r>page.x+page.width||y+height+r>page.y+page.height)return false;
    const source=this.lookup(x,y);
    if(!source||source.area!==page||source.pixels.byteOffset%4)return false;
    const pixels=source.pixels;
    const packed=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.length/4);
    const start=(y-r-page.y)*page.width+x-r-page.x;
    const first=packed[start];
    for(let j=0;j<height+2*r;j++){
      const from=start+j*page.width;
      for(let i=from;i<from+width+2*r;i++)if(packed[i]!==first)return false;
    }
    const weight=(r+1)**4,factor=1/(255*weight),a=pixels[start*4+3]!*weight;
    if(this.row.length<4*width)this.row=new Float64Array(4*width);
    const v=this.row;
    v[0]=pixels[start*4]!*a*factor;v[1]=pixels[start*4+1]!*a*factor;
    v[2]=pixels[start*4+2]!*a*factor;v[3]=a*factor;
    for(let i=4;i<width*4;i*=2)v.copyWithin(i,0,i);
    return true;
  }
  offset=0;
  line(y:number){
    const c=this.cached;
    this.offset=c?((y-c.y)*c.width+this.left-c.x)*4:0;
    if(c){
      if(this.flat){this.offset=(this.left-c.x)*4;return this.row;}
      return this.values;
    }
    if(this.fast)return broad!.line(y,this.top,this.grid,this.lookup);
    this.scan(y,this.top,this.row,0);
    return this.row;
  }
  private fast=false;
  private prepare(left:number,right:number,top:number,bottom:number,radius:number){
    const c=this.clip;
    this.interior=!!c&&left-radius>=c.x&&right+radius<=c.x+c.width&&top-radius>=c.y&&bottom+radius<=c.y+c.height;
    this.radius=radius;
    this.first=left-radius;
    this.end=right+radius;
    this.fast=!!this.bounds&&!!broad?.begin(left,right,top,bottom,radius,c,this.grid,this.lookup);
    if(this.fast)return;
    const width=this.end-this.first;
    if(this.columns.length<width*5){
      this.columns=new Int32Array(width*5);
      this.delta=new Int32Array(width*5);
      this.row=new Float64Array(width*4);
    }else{
      this.columns.fill(0,0,width*5);
      this.delta.fill(0,0,width*5);
    }
    // The row above top-radius cancels on the first step. Never fetch it.
    for(let d=-radius;d<=radius;d++)this.update(top+d,radius+1-Math.abs(d),d<0?-1:1);
  }
  // The second difference has only three non-zero rows. Read all three
  // together and integrate in the same pass. Interior pixels have constant
  // kernel mass, including transparent neighbours. Near canvas edges or a
  // missing preview neighbour, retain the weighted-count recurrence below.
  private interior=false;
  private advance(y:number,top:number){
    const {columns,delta,first,end,radius}=this;
    const a=y-2-radius,b=y-1,c=y+radius;
    for(let x=first;x<end;){
      const mid=this.lookup(x,b)!,last=this.lookup(x,c)!;
      // On the first step the outgoing row was never part of the window.
      const head=y>top+1?this.lookup(x,a)!:undefined;
      const limit=Math.min(end,mid.area.x+mid.area.width);
      const h=head?.pixels,m=mid.pixels,l=last.pixels;
      let i=head?4*((a-head.area.y)*head.area.width+x-head.area.x):0;
      let j=4*((b-mid.area.y)*mid.area.width+x-mid.area.x);
      let k=4*((c-last.area.y)*last.area.width+x-last.area.x);
      for(let n=(x-first)*5;x<limit;x++,i+=4,j+=4,k+=4,n+=5){
        const ma=m[j+3]!*2,la=l[k+3]!,ha=h?h[i+3]!:0;
        columns[n]!+=(delta[n]!+=l[k]!*la-m[j]!*ma+(ha?h![i]!*ha:0));
        columns[n+1]!+=(delta[n+1]!+=l[k+1]!*la-m[j+1]!*ma+(ha?h![i+1]!*ha:0));
        columns[n+2]!+=(delta[n+2]!+=l[k+2]!*la-m[j+2]!*ma+(ha?h![i+2]!*ha:0));
        columns[n+3]!+=(delta[n+3]!+=la-ma+ha);
      }
    }
  }
  private scan(y:number,top:number,row:Float64Array,at:number){
    if(this.fast){
      row.set(broad!.line(y,top,this.grid,this.lookup).subarray(0,(this.end-this.first-2*this.radius)*4),at);
      return;
    }
    const {columns,delta,end,first,radius}=this;
    const n=(end-first)*5,reach=(radius+1)*5;
    if(y>top&&this.interior)this.advance(y,top);
    else if(y>top){
      if(y>top+1)this.update(y-2-radius,0,1);
      this.update(y-1,0,-2);
      this.update(y+radius,0,1);
      for(let i=0;i<n;i++)columns[i]!+=delta[i]!;
    }
    // Feed the leading half through the same recurrence with zero padding.
    let r=0,g=0,b=0,a=0,count=0,dr=0,dg=0,db=0,da=0,dc=0;
    const scale=this.interior?1/(255*(radius+1)**4):0;
    for(let i=0;i<n;i+=5){
      dr+=columns[i]!;dg+=columns[i+1]!;db+=columns[i+2]!;
      da+=columns[i+3]!;dc+=columns[i+4]!;
      if(i>=reach){
        const j=i-reach;
        dr-=2*columns[j]!;dg-=2*columns[j+1]!;db-=2*columns[j+2]!;
        da-=2*columns[j+3]!;dc-=2*columns[j+4]!;
      }
      if(i>=2*reach){
        const k=i-2*reach;
        dr+=columns[k]!;dg+=columns[k+1]!;db+=columns[k+2]!;
        da+=columns[k+3]!;dc+=columns[k+4]!;
      }
      r+=dr;g+=dg;b+=db;a+=da;count+=dc;
      if(i<radius*10)continue;
      const f=scale||(count?1/(255*count):0);
      row[at++]=r*f;row[at++]=g*f;row[at++]=b*f;row[at++]=a*f;
    }
  }
}

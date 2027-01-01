import type {Region,Runs} from './lineIndex';
import type {FillSettings} from './pixels';
import {previewPalette,type LiveFillContext} from './liveExactPreview';

// Keep exact area sums. Adding/removing an island only touches its projected
// rectangles. Pixel bins use the same floor boundaries as ExactColorFillPreview.
export class RunPreview{
 private sums:Int32Array;
 private width:number;
 private height:number;
 private xCuts:Uint32Array;
 private yCuts:Uint32Array;
 private prior=new Set<Region>();
 constructor(private context:LiveFillContext){
  const {width,height}=context,k=Math.min(1,512/Math.max(width,height));
  this.width=Math.max(1,Math.round(width*k));this.height=Math.max(1,Math.round(height*k));
  this.sums=new Int32Array(this.width*this.height);
  const cuts=(pixels:number,bins:number)=>Uint32Array.from({length:bins+1},(_,i)=>Math.floor(i*pixels/bins));
  this.xCuts=cuts(width,this.width);this.yCuts=cuts(height,this.height);
 }
 render(s:FillSettings,regions:Set<Region>,runs?:Runs){
  const {width:w,height:h,xCuts:X,yCuts:Y}=this,{width:W,height:H,target,alphaLocked,asSelection}=this.context;
  const test=!asSelection&&(s.erase||alphaLocked);
  const add=(a:Runs,sign:number)=>{
   for(let i=0;i<a.length;i+=5){
    const x=a[i]!,y=a[i+1]!,end=x+a[i+2]!,bottom=y+a[i+3]!;
    const first=Math.floor(x*w/W),last=Math.ceil(end*w/W),value=sign*a[i+4]!;
    for(let j=Math.floor(y*h/H);j<h&&Y[j]!<bottom;j++){
     const top=Math.max(y,Y[j]!),b=Math.min(bottom,Y[j+1]!);
     if(!test){
      const weight=(b-top)*value;
      for(let k=first;k<last;k++)this.sums[j*w+k]!+=(Math.min(end,X[k+1]!)-Math.max(x,X[k]!))*weight;
      continue;
     }
     for(let k=first;k<last;k++){
      const l=Math.max(x,X[k]!),r=Math.min(end,X[k+1]!);
      let count=0;
      if(!(s.erase&&alphaLocked))for(let v=top;v<b;v++)for(let u=l;u<r;u++)if(target?.[(v*W+u)*4+3])count++;
      this.sums[j*w+k]!+=count*value;
     }
    }
   }
  };
  if(runs){this.sums.fill(0);this.prior.clear();add(runs,1);}
  else{
   for(const r of this.prior)if(!regions.has(r))for(const p of r.parts)add(p.rects,-1);
   for(const r of regions)if(!this.prior.has(r))for(const p of r.parts)add(p.rects,1);
   this.prior=regions;
  }
  const pixels=new Uint8ClampedArray(w*h*4);
  const words=new Uint32Array(pixels.buffer),palette=previewPalette(this.context,s);
  const opacity=asSelection?1:s.opacity,full=palette[Math.round(112*opacity)]!;
  for(let j=0,p=0;j<h;j++){
   const rows=Y[j+1]!-Y[j]!;
   for(let i=0;i<w;i++,p++){
    const sum=this.sums[p]!;
    if(!sum){words[p]=palette[0]!;continue;}
    const count=rows*(X[i+1]!-X[i]!);
    words[p]=sum===255*count?full:palette[Math.round(sum/count*112/255*opacity)]!;
   }
  }
  if(runs)this.sums.fill(0);
  return {pixels,width:w,height:h};
 }
}

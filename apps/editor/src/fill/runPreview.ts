import type {Region,Runs} from './lineIndex';
import type {FillSettings} from './pixels';
import type {LiveFillContext} from './liveExactPreview';

// Keep exact area sums. Adding/removing an island only touches its projected
// rectangles. Pixel bins use the same floor boundaries as ExactColorFillPreview.
export class RunPreview{
 private sums:Int32Array;
 private width:number;
 private height:number;
 private prior=new Set<Region>();
 constructor(private context:LiveFillContext){
  const {width,height}=context,k=Math.min(1,512/Math.max(width,height));
  this.width=Math.max(1,Math.round(width*k));this.height=Math.max(1,Math.round(height*k));
  this.sums=new Int32Array(this.width*this.height);
 }
 render(s:FillSettings,regions:Set<Region>,runs?:Runs){
  const {width:w,height:h}=this,{width:W,height:H,target,alphaLocked,asSelection}=this.context;
  const test=!asSelection&&(s.erase||alphaLocked);
  const add=(a:Runs,sign:number)=>{
   for(let i=0;i<a.length;i+=5){
    const x=a[i]!,y=a[i+1]!,end=x+a[i+2]!,bottom=y+a[i+3]!;
    for(let j=Math.floor(y*h/H);j<h&&Math.floor(j*H/h)<bottom;j++){
     const top=Math.max(y,Math.floor(j*H/h)),b=Math.min(bottom,Math.floor((j+1)*H/h));
     for(let k=Math.floor(x*w/W);k<w&&Math.floor(k*W/w)<end;k++){
      const l=Math.max(x,Math.floor(k*W/w)),r=Math.min(end,Math.floor((k+1)*W/w));
      let count=(r-l)*(b-top);
      if(test){
       count=0;
       if(!(s.erase&&alphaLocked))for(let v=top;v<b;v++)for(let u=l;u<r;u++)if(target?.[(v*W+u)*4+3])count++;
      }
      this.sums[j*w+k]!+=sign*count*a[i+4]!;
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
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
   const p=j*w+i,count=(Math.floor((j+1)*H/h)-Math.floor(j*H/h))*(Math.floor((i+1)*W/w)-Math.floor(i*W/w));
   pixels[p*4]=43;pixels[p*4+1]=161;pixels[p*4+2]=238;
   pixels[p*4+3]=Math.round(this.sums[p]!/count*112/255*(asSelection?1:s.opacity));
  }
  if(runs)this.sums.fill(0);
  return {pixels,width:w,height:h};
 }
}

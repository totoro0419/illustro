import type {Area,Patch} from './paint';
import {kernel} from './kernel';
type ABI={
  memory:WebAssembly.Memory;
  prepare:(width:number,radius:number,clipped:number)=>void;
  blur:(y:number,width:number,radius:number,clipped:number)=>void;
}&Record<'source'|'present'|'row',WebAssembly.Global>;

export let broad:BroadBrush|undefined;
let ready:Promise<void>|undefined;
export function prepareBroad(){
  return ready??=(async()=>{
    try{
      const bytes=Uint8Array.from(atob(kernel),character=>character.charCodeAt(0));
      const {instance}=await WebAssembly.instantiate(bytes);
      broad=new BroadBrush(instance.exports as ABI);
    }catch{
      // CSP, older browsers or unavailable SIMD: the TypeScript renderer
      // owns the identical stroke state and can always take the next dab.
    }
  })();
}
// Each WetRaster stamp finishes synchronously before yielding. The ring
// therefore needs no per-stroke storage and never retains a source page.
type Lookup=(x:number,y:number)=>Patch|undefined;
class BroadBrush{
  private readonly source:Uint8ClampedArray;
  private readonly present:Uint8Array;
  private readonly row:Float64Array;
  private width=0;
  private first=0;
  private validStart=0;
  private validEnd=0;
  private validTop=0;
  private validBottom=0;
  private clipped=0;
  private radius=0;
  constructor(private readonly abi:ABI){
    const buffer=abi.memory.buffer;
    this.source=new Uint8ClampedArray(buffer,abi.source.value,512*256*4);
    this.present=new Uint8Array(buffer,abi.present.value,512*256);
    this.row=new Float64Array(buffer,abi.row.value,512*4);
  }
  begin(left:number,right:number,top:number,bottom:number,r:number,clip:Area|undefined,bounds:Area,read:Lookup){
    left-=r;right+=r;top-=r;bottom+=r;
    // The vertical filter consumes two pixels at once. A final padding
    // column contributes only to the unused result after the right edge.
    const width=right-left+((right-left)&1);
    if(width>512||r>120||width*(bottom-top)<4096)return false;
    this.width=width;this.first=left;this.radius=r;
    this.validStart=clip?Math.max(left,clip.x):Math.max(0,left);
    this.validEnd=clip?Math.min(right,clip.x+clip.width):right;
    this.validTop=clip?Math.max(top,clip.y):Math.max(0,top);
    this.validBottom=clip?Math.min(bottom,clip.y+clip.height):bottom;
    this.clipped=Number(!clip||left<clip.x||top<clip.y||right>clip.x+clip.width||bottom>clip.y+clip.height);
    for(let i=0;i<=2*r;i++)this.copy(i,top+i,bounds,read);
    this.abi.prepare(width,r,this.clipped);
    return true;
  }
  private copy(i:number,y:number,b:Area,read:Lookup){
    const {source,present,width,first,validEnd:end,clipped}=this,offset=(i&255)*width;
    // Transparent pixels still have weight. Missing neighbours have none.
    if(clipped){
      source.fill(0,4*offset,4*(offset+width));present.fill(0,offset,offset+width);
      if(y<this.validTop||y>=this.validBottom)return;
    }
    for(let x=this.validStart;x<end;){
      const src=read(x,y);
      if(!src){
        // A preview block may not own the adjacent block yet. Each halo
        // spans at most one neighbour of the standard 256 px live page.
        if(b.width===256){
          if(x<b.x){x=b.x;continue;}
          if(x<b.x+b.width){x=b.x+b.width;continue;}
          break;
        }
        x++;continue;
      }
      const {area,pixels}=src,right=Math.min(end,area.x+area.width);
      const from=(y-area.y)*area.width+x-area.x,to=offset+x-first;
      source.set(pixels.subarray(4*from,4*(from+right-x)),4*to);
      if(clipped)present.fill(1,to,to+right-x);
      x=right;
    }
  }
  line(y:number,top:number,bounds:Area,read:Lookup){
    const {width,radius,clipped}=this;
    if(y>top)this.copy(y-top+2*radius,y+radius,bounds,read);
    this.abi.blur(y-top,width,radius,clipped);
    return this.row;
  }
}

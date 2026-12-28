import type {Area,Patch,WetSettings} from './paint';
import type {WetDab} from './dynamics';
import {kernel} from './kernel';
type ABI={
  memory:WebAssembly.Memory;
  configure:(...args:number[])=>void;
  wet:(square:number,water:number,rim:number,weight:number,flow:number,deposit:number,soak:number)=>void;
  wash:(start:number,y:number,width:number,from:number,edge:number)=>number;
  draw:(start:number,y:number,width:number)=>number;
  prepare:(width:number,radius:number,clipped:number)=>void;
  blur:(y:number,width:number,radius:number,clipped:number)=>void;
}&Record<'source'|'present'|'row'|'paint'|'paper'|'strand'|'carried'|'pool',WebAssembly.Global>;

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
  private readonly paint:Uint32Array;
  // Worker-owned views, at most 512 per row kind. Reuse the return
  // spans instead of allocating two temporary views per washed row.
  private readonly colours:Uint32Array[]=[];
  private readonly edges:Uint16Array[]=[];
  private readonly paper:Float64Array;
  private readonly pool:Uint16Array;
  private readonly strand:Float64Array;
  private readonly carried:Float64Array;
  private strandsSet=false;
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
    this.paint=new Uint32Array(buffer,abi.paint.value,512);
    this.pool=new Uint16Array(buffer,abi.pool.value,512);
    this.paper=new Float64Array(buffer,abi.paper.value,512);
    this.strand=new Float64Array(buffer,abi.strand.value,201);
    this.carried=new Float64Array(buffer,abi.carried.value,192);
    this.source=new Uint8ClampedArray(buffer,abi.source.value,512*256*4);
    this.present=new Uint8Array(buffer,abi.present.value,512*256);
    this.row=new Float64Array(buffer,abi.row.value,512*4);
  }
  beginTip(carried:Float64Array,hairs:Float64Array,dab:WetDab,
    contact:{ir:number;iu:number;spread:number;groove:number},settings:WetSettings,ink:Float64Array){
    const {x,y,tx,ty,pigment}=dab,{ir,iu,spread,groove}=contact;
    const {strength,grain,absorb,thickness}=settings;
    this.carried.set(carried);
    if(!this.strandsSet){this.strand.set(hairs);this.strandsSet=true;}
    this.abi.configure(carried.length/4,x,y,tx,ty,ir,iu,spread,groove,strength,grain,pigment,absorb,thickness,
      ink[0]!,ink[1]!,ink[2]!);
  }
  beginWash(square:boolean,water:boolean,contact:{wetWeight:number;flow:number;deposit:number;soak:number;rim:number}){
    this.abi.wet(Number(square),Number(water),contact.rim,contact.wetWeight,contact.flow,contact.deposit,contact.soak);
  }
  draw(start:number,end:number,index:number,y:number,words:Uint32Array,row:Float64Array){
    const n=end-start;
    this.paint.set(words.subarray(index,index+n));
    this.paper.set(row.subarray(start&511,(start&511)+n));
    const changed=this.abi.draw(start,y,n);
    if(changed>=0)words.set(this.colours[n]??=this.paint.subarray(0,n),index);
    return changed;
  }
  wash(start:number,end:number,index:number,y:number,words:Uint32Array,paper:Float64Array|null,
    row:Float64Array|null,from:number,page:{pool:Uint16Array|null},rim:number){
    const n=end-start,edge=!!page.pool||!!rim;
    this.paint.set(words.subarray(index,index+n));
    if(paper)this.paper.set(paper.subarray(start&511,(start&511)+n));
    // Read a filtered row in place. A cached or CPU-filtered result
    // requires one copy. A transparent donor has no contribution.
    if(!row)from=-1;
    else if(row===this.row)from/=4;
    else{this.row.set(row.subarray(from,from+n*4));from=0;}
    if(page.pool)this.pool.set(page.pool.subarray(index,index+n));
    else if(edge)this.pool.fill(0,0,n);
    const changed=this.abi.wash(start,y,n,from,Number(edge));
    if(changed>=0){
      words.set(this.colours[n]??=this.paint.subarray(0,n),index);
      if(edge){
        page.pool??=new Uint16Array(words.length);
        page.pool.set(this.edges[n]??=this.pool.subarray(0,n),index);
      }
    }
    return changed;
  }
  begin(left:number,right:number,top:number,bottom:number,r:number,clip:Area|undefined,grid:number,read:Lookup){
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
    for(let i=0;i<=2*r;i++)this.copy(i,top+i,grid,read);
    this.abi.prepare(width,r,this.clipped);
    return true;
  }
  private copy(i:number,y:number,grid:number,read:Lookup){
    const {source,present,width,first,validEnd:end,clipped}=this,offset=(i&255)*width;
    // Transparent pixels still have weight. Missing neighbours have none.
    if(clipped){
      source.fill(0,4*offset,4*(offset+width));present.fill(0,offset,offset+width);
      if(y<this.validTop||y>=this.validBottom)return;
    }
    for(let x=this.validStart;x<end;){
      const src=read(x,y);
      if(!src){
        // An unavailable live page has no samples until the next dab.
        // Other callers may supply sparse, per-pixel lookups.
        x=grid?(Math.floor(x/grid)+1)*grid:x+1;
        continue;
      }
      const {area,pixels}=src,right=Math.min(end,area.x+area.width);
      const from=(y-area.y)*area.width+x-area.x,to=offset+x-first;
      source.set(pixels.subarray(4*from,4*(from+right-x)),4*to);
      if(clipped)present.fill(1,to,to+right-x);
      x=right;
    }
  }
  line(y:number,top:number,grid:number,read:Lookup){
    const {width,radius,clipped}=this;
    if(y>top)this.copy(y-top+2*radius,y+radius,grid,read);
    this.abi.blur(y-top,width,radius,clipped);
    return this.row;
  }
}

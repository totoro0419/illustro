import type {Area,Patch,WetSettings} from './paint';
import type {WetDab} from './dynamics';
import {WetDiffusion} from './diffusion';

export type WetInput={destination:Patch;reference:Patch|null;selection:Uint8Array|null};
export type WetResume={area:Area;pixels:Uint8ClampedArray;pool:Uint16Array|null};
export type WetBlock={key:number;input:WetInput;resume?:WetResume};
type Page={
  area:Area;out:Uint8ClampedArray;source:Uint8ClampedArray;selection:Uint8Array|null;
  empty?:boolean;pool:Uint16Array|null;separate:boolean;left:number;top:number;right:number;bottom:number;
  // Full painted extent for eviction, separate from this packet's damage.
  saved?:Area;sent?:boolean;
};

const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const channel=(n:number)=>Math.max(0,Math.min(255,Math.round(n)));
function noiseValue(x:number,y:number){
  let code=Math.imul(x+731,0x753d0bf9)^Math.imul(y-417,0x37d3937b);
  code=Math.imul(code^(code>>>16),0x45d9f3b);
  return ((code^(code>>>16))>>>0)/4294967295;
}

// Coarse deposits broken up by finer fibres. Anchor both in document
// space so a pressure change or a page boundary never shifts the paper.
function tooth(x:number,y:number,scale:number){
  const fine=noiseValue(x,y);
  if(scale<=1)return fine;
  const jitter=(fine-.5)*scale;
  const coarse=noiseValue(Math.floor((x+.375*y+.45*jitter)/scale),Math.floor((y-.375*x-.35*jitter)/scale));
  return clamp(.76*fine+.62*coarse-.19);
}

// Include immutable neighbours for diffusion and the mutable neighbourhood
// behind a smudge. A long diagonal touches a band, never its bounding box.
export function touchedBlocks(dabs:readonly WetDab[],width:number,height:number,span:number){
  const result=new Set<number>(),columns=Math.ceil(width/span);
  for(const dab of dabs){
    const p=dab.r*1.2+dab.halo+1;
    const x0=Math.max(0,Math.floor((dab.x-p)/span)),y0=Math.max(0,Math.floor((dab.y-p)/span));
    const x1=Math.floor(Math.min(width-1,dab.x+p)/span),y1=Math.floor(Math.min(height-1,dab.y+p)/span);
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)result.add(y*columns+x);
  }
  return result;
}

function damage(page:Page):Area{
  return {x:page.left,y:page.top,width:page.right-page.left,height:page.bottom-page.top};
}
function clearDamage(page:Page){
  const {area}=page;
  page.left=area.x+area.width;page.top=area.y+area.height;
  page.right=area.x;page.bottom=area.y;
}

function expand(page:Page,x:number,y:number){
  if(x<page.left)page.left=x;
  if(y<page.top)page.top=y;
  if(x>=page.right)page.right=x+1;
  if(y>=page.bottom)page.bottom=y+1;
}

// Values stay in premultiplied space while mixing. RGB spans 0..255 and
// alpha spans 0..1. A single scratch sample replaces millions of small arrays.
function accumulate(pixels:Uint8ClampedArray,i:number,out:Float64Array){
  const alpha=pixels[i+3]!/255;
  out[0]=out[0]!+pixels[i]!*alpha;
  out[1]=out[1]!+pixels[i+1]!*alpha;
  out[2]=out[2]!+pixels[i+2]!*alpha;
  out[3]=out[3]!+alpha;
}

type Reader=(x:number,y:number,rgba:Float64Array)=>void;

// The brush load depends only on immutable source pixels and path geometry.
// A preview can therefore carry it between blocks without replaying any paint.
export class WetLoad {
  readonly carried:Float64Array;
  readonly count:number;
  private readonly picked:Float64Array;
  private readonly sample=new Float64Array(4);
  private initialized=false;
  constructor(private readonly settings:WetSettings){
    const {mode,fibres=0,size}=settings;
    this.count=mode==='oil'&&fibres?Math.max(3,Math.min(48,Math.round(size*.74))):1;
    this.carried=new Float64Array(4*this.count);
    this.picked=new Float64Array(4*this.count);
  }
  sampleAt(dab:WetDab,read:Reader,seed?:Float64Array){
    const {x,y,tx,ty,r}=dab,{count,sample,picked,carried}=this;
    const {mode,pickup=.3}=this.settings;
    if(mode==='blur')return;
    for(let k=0;k<count;k++){
      const side=((k+.5)*2/count-1)*r;
      sample.fill(0);read(Math.floor(x-ty*side),Math.floor(y+tx*side),sample);
      picked.set(sample,4*k);
    }
    if(seed){
      carried.set(seed);this.initialized=true;
    }else if(!this.initialized){
      carried.set(picked);
      if(mode!=='water'&&mode!=='smudge'&&pickup<.25){
        for(let k=0;k<carried.length;k++)carried[k]!*=pickup*4;
      }
      this.initialized=true;
    }
  }
  // Read a source patch when available. Missing canvas neighbours are clear.
  static reader(lookup:(x:number,y:number,current:boolean)=>Patch|undefined):Reader{
    return (x,y,rgba)=>{
      const patch=lookup(x,y,false);
      if(patch)accumulate(patch.pixels,4*((y-patch.area.y)*patch.area.width+x-patch.area.x),rgba);
    };
  }
  advance(take:number){
    const {carried,picked,settings:{retention=.5}}=this;
    for(let slot=0;slot<carried.length;slot+=4){
      const amount=take*(picked[slot+3]!||(.2*(1-retention)));
      for(let k=slot;k<slot+4;k++)carried[k]=carried[k]!+(picked[k]!-carried[k]!)*amount;
    }
  }
}

export class WetRaster {
  private readonly pages=new Map<number,Page>();
  private readonly dirty=new Set<number>();
  private readonly columns:number;
  private readonly sample=new Float64Array(4);
  private readonly pigment:Float64Array;
  private readonly load:WetLoad;
  constructor(private readonly settings:WetSettings,private readonly lock:boolean,
    private readonly bounds:Area,private readonly span:number){
    this.columns=Math.ceil(bounds.width/span);
    const {color}=settings;
    this.pigment=new Float64Array([color[0]??0,color[1]??0,color[2]??0]);
    this.load=new WetLoad(settings);
  }

  // The live block owns its scratch output. Never write to the source or
  // feed the contour pass back into pigment calculations.
  static preview(settings:WetSettings,lock:boolean,area:Area,out:Uint8ClampedArray,
    source:Uint8ClampedArray,selection:Uint8Array|null,separate:boolean,
    neighbour?:(x:number,y:number,current:boolean)=>Patch|undefined){
    const r=new WetRaster(settings,lock,area,Math.max(area.width,area.height));
    if(neighbour)r.neighbour=neighbour;
    const page:Page={area,source,out,selection,separate,pool:null,
      left:area.x+area.width,top:area.y+area.height,right:area.x,bottom:area.y};
    r.pages.set(0,page);
    // This is a borrowed display buffer. The receiver copies its tiles or
    // calls putImageData synchronously. Worker replies still own their crops.
    let display:Uint8ClampedArray|undefined;
    return {
      stamp:(dab:WetDab,seed?:Float64Array)=>r.stamp(dab,seed),
      damage:()=>page.left<page.right?damage(page):null,
      pixels:()=>{
        if(!page.pool){clearDamage(page);return out;}
        if(!display||page.left<page.right)display=r.snapshot(page,display).pixels;
        return display;
      }
    };
  }
  private neighbour?: (x:number,y:number,current:boolean)=>Patch|undefined;

  add({key,input,resume}:WetBlock){
    const {destination,reference,selection}=input;
    const {area,pixels}=destination;
    if(pixels.length!==area.width*area.height*4||selection&&selection.length*4!==pixels.length||
      reference&&reference.pixels.length!==pixels.length)throw Error('描画範囲と画素が一致しません。');
    const page:Page={area,selection,source:(reference??destination).pixels,separate:!!reference,
      out:new Uint8ClampedArray(pixels),pool:null,
      left:area.x+area.width,top:area.y+area.height,right:area.x,bottom:area.y};
    if(resume){
      const {x,y,width,height}=resume.area;
      if(resume.pool)page.pool=new Uint16Array(pixels.length/4);
      for(let row=0;row<height;row++){
        const i=row*width,j=(row+y-area.y)*area.width+x-area.x;
        page.out.set(resume.pixels.subarray(4*i,4*(i+width)),4*j);
        if(resume.pool)page.pool!.set(resume.pool.subarray(i,i+width),j);
      }
      page.saved=resume.area;
    }
    this.pages.set(key,page);
  }

  // Only a tight crop of modified data survives cache eviction. The immutable
  // source and the selection can be fetched again if the stroke doubles back.
  release(key:number):WetResume|null{
    const page=this.pages.get(key)!;
    this.pages.delete(key);
    this.includeDamage(page);
    if(!page.saved)return null;
    const {area,saved:{x,y,width,height}}=page;
    const pixels=new Uint8ClampedArray(width*height*4),pool=page.pool?new Uint16Array(width*height):null;
    for(let row=0;row<height;row++){
      const i=row*width,j=(row+y-area.y)*area.width+x-area.x;
      pixels.set(page.out.subarray(4*j,4*(j+width)),4*i);
      if(pool)pool.set(page.pool!.subarray(j,j+width),i);
    }
    return {area:{x,y,width,height},pixels,pool};
  }

  private key(x:number,y:number){
    return Math.floor((y-this.bounds.y)/this.span)*this.columns+Math.floor((x-this.bounds.x)/this.span);
  }
  private collect(x:number,y:number,current=false,sample:Float64Array=this.sample){
    const {bounds:b}=this;
    if(x<b.x||y<b.y||x>=b.x+b.width||y>=b.y+b.height){
      const other=this.neighbour?.(x,y,current);
      if(other)accumulate(other.pixels,4*((y-other.area.y)*other.area.width+x-other.area.x),sample);
      return;
    }
    const page=this.pages.get(this.key(x,y))!,{area:a}=page;
    accumulate(current&&!page.separate?page.out:page.source,4*((y-a.y)*a.width+x-a.x),sample);
  }
  private readonly diffusion=new WetDiffusion((x,y)=>{
    const {bounds:b}=this;
    if(x<b.x||y<b.y||x>=b.x+b.width||y>=b.y+b.height)return this.neighbour?.(x,y,false);
    const page=this.pages.get(this.key(x,y))!;
    return {area:page.area,pixels:page.source};
  });

  private readLoad:Reader=(x,y,sample)=>this.collect(x,y,false,sample);

  stamp(dab:WetDab,seed?:Float64Array){
    const {x:cx,y:cy,r,tx,ty,dx,dy,take,pigment,water,sampleStep}=dab;
    const {mode,edge,strength,flat=0,fibres=0,thickness,grain,paperScale,absorb,
      diffusion,retention=.5,pickup=.3,size}=this.settings;
    const {bounds:b,sample,load}=this,{carried,count}=load;
    const ax=tx,ay=ty;
    load.sampleAt(dab,this.readLoad,seed);
    if(mode==='smudge'&&!dx&&!dy)return;
    // A rotated superellipse can extend beyond r along the canvas axes.
    const extent=flat>.45?r*1.2:r;
    const left=Math.max(b.x,Math.floor(cx-extent)),right=Math.min(b.x+b.width,Math.ceil(cx+extent));
    const top=Math.max(b.y,Math.floor(cy-extent)),bottom=Math.min(b.y+b.height,Math.ceil(cy+extent));
    const ir=1/r,iu=1/Math.max(.8,r*(1-flat*.78)),dragX=-Math.sign(dx)*Math.round(Math.abs(dx)*(.6+retention)),dragY=-Math.sign(dy)*Math.round(Math.abs(dy)*(.6+retention));
    const inkR=this.pigment[0]!,inkG=this.pigment[1]!,inkB=this.pigment[2]!;
    const wetWeight=water*pickup*(.8-.28*pickup);
    const smudgeWeight=Math.min(1,4*pickup)*(.15+.68*retention);
    // The rim follows the actual brush charge, including pressure and speed.
    // Store [maximum coverage, pigment at that contact] together. A tie
    // retains the more saturated contact without accumulating overlapping dabs.
    const rim=mode==='water'&&edge>0?channel(255*pigment):0;
    if(left>=right||top>=bottom){load.advance(take);return;}
    let diffuse=sampleStep>0,cache:Area|undefined;
    if(diffuse){
      const x0=left-sampleStep,y0=top-sampleStep,x1=right+sampleStep,y1=bottom+sampleStep;
      const key=this.key(Math.max(b.x,x0),Math.max(b.y,y0));
      const inside=x0>=b.x&&x1<=b.x+b.width&&y0>=b.y&&y1<=b.y+b.height;
      if((!this.neighbour||inside)&&key===this.key(Math.min(b.x+b.width,x1)-1,Math.min(b.y+b.height,y1)-1)){
        const page=this.pages.get(key)!;
        cache=page.area;
        if(page.empty===undefined&&r>=8){
          page.empty=true;
          for(let i=3;i<page.source.length;i+=4)if(page.source[i]){page.empty=false;break;}
        }
        diffuse=!page.empty;
      }
    }
    if(diffuse)this.diffusion.begin(left,right,top,bottom,sampleStep,dx,dy,cache,this.neighbour?undefined:b);
    // In-place drag must visit the destination before its donor. This is
    // equivalent to reading the previous dab, without copying the document.
    const sy=mode==='smudge'&&dragY<0?-1:1;
    const sx=mode==='smudge'&&dragY===0&&dragX<0?-1:1;
    for(let y=sy===1?top:bottom-1;y>=top&&y<bottom;y+=sy){
      const py=y+.5-cy;
      const row=diffuse?this.diffusion.line(y):null,rowBase=this.diffusion.offset-4*left;
      for(let start=sx===1?left:right-1;start>=left&&start<right;){
        const key=this.key(start,y),page=this.pages.get(key)!;
        const {area,out,selection}=page,end=sx===1?Math.min(right,area.x+area.width):Math.max(left,area.x)-1;
        let index=(y-area.y)*area.width+start-area.x;
        let changed=false;
        for(let x=start;x!==end;x+=sx,index+=sx){
          const px=x+.5-cx,u=(px*ax+py*ay)*iu,v=(py*ax-px*ay)*ir;
          const norm=flat>.45?u*u*u*u+v*v*v*v:u*u+v*v;
          if(norm>=1)continue;
          const at=index*4,mask=(selection?.[index]??255)/255,alpha=out[at+3]!/255;
          if(!mask||this.lock&&!alpha)continue;
          const distance=flat>.45?Math.sqrt(Math.sqrt(norm)):Math.sqrt(norm);
          let bristle=1,relief=0;
          if(fibres){
            const strand=v*Math.min(size*.37,r*1.2),f=noiseValue(Math.floor(strand),0);
            bristle=1-fibres*Math.min(.98,.62+r*.08)*(1-f*f);
            relief=f-noiseValue(Math.floor(strand-1),0);
          }
          const weight=strength*Math.min(1,(1-distance)/.6)*mask*bristle;
          if(!weight)continue;
          const slot=count===1?0:Math.min(count-1,Math.floor((v+1)*.5*count))*4;
          let red=carried[slot]!,green=carried[slot+1]!,blue=carried[slot+2]!,a=carried[slot+3]!;
          let amount=weight,rest=1-weight;
          if(mode==='blur'){
            if(!row)continue;
            const i=rowBase+x*4;
            red=row[i]!;green=row[i+1]!;blue=row[i+2]!;a=row[i+3]!;
          }else if(mode==='smudge'){
            const xx=x+dragX-area.x,yy=y+dragY-area.y;
            sample.fill(0);
            if(xx>=0&&yy>=0&&xx<area.width&&yy<area.height)
              accumulate(page.separate?page.source:out,4*(yy*area.width+xx),sample);
            else this.collect(x+dragX,y+dragY,true);
            red=sample[0]!*(1-smudgeWeight)+red*smudgeWeight;
            green=sample[1]!*(1-smudgeWeight)+green*smudgeWeight;
            blue=sample[2]!*(1-smudgeWeight)+blue*smudgeWeight;
            a=sample[3]!*(1-smudgeWeight)+a*smudgeWeight;
          }else{
            const noise=mode==='mix'||!grain&&mode!=='pastel'?.5:tooth(x,y,paperScale);
            const dry=mode==='pastel'?clamp((noise-absorb*.78)*2):1;
            const texture=mode==='mix'?1:(1-grain+grain*noise)*dry;
            let dye=pigment*texture,light=0;
            if(mode==='water'){
              if(row){
                const i=rowBase+x*4,factor=1-wetWeight;
                red=row[i]!*factor+red*wetWeight;
                green=row[i+1]!*factor+green*wetWeight;
                blue=row[i+2]!*factor+blue*wetWeight;
                a=row[i+3]!*factor+a*wetWeight;
              }else{
                red*=wetWeight;green*=wetWeight;blue*=wetWeight;a*=wetWeight;
              }
              dye*=clamp((1-distance)*(1+2*diffusion+water*.8))*(1-water*.45);
              amount*=.62-.25*absorb;
              if(rim||page.pool){
                page.pool??=new Uint16Array(out.length/4);
                const value=(Math.round(255*(1-distance))<<8)|rim;
                if(value>page.pool[index]!){
                  page.pool[index]=value;expand(page,x,y);changed=true;
                }
              }
            }else{
              if(mode==='oil')light=thickness*(.22*relief+.19*(.45-distance));
              amount*=.65*dry*(mode==='oil'?1-grain*absorb*(1-noise):1);
            }
            const tint=1-Math.abs(light),white=Math.max(0,light)*255;
            red=red*(1-dye)+(inkR*tint+white)*dye;
            green=green*(1-dye)+(inkG*tint+white)*dye;
            blue=blue*(1-dye)+(inkB*tint+white)*dye;
            a=a*(1-dye)+dye;
            rest=mode==='water'?1-amount:1-amount*a;
          }
          const base=alpha*rest,nextAlpha=base+a*amount;
          if(this.lock&&!nextAlpha)continue;
          const oa=this.lock?out[at+3]!:channel(nextAlpha*255);
          const ratio=oa?1/nextAlpha:0;
          const or=channel((out[at]!*base+red*amount)*ratio);
          const og=channel((out[at+1]!*base+green*amount)*ratio);
          const ob=channel((out[at+2]!*base+blue*amount)*ratio);
          if(out[at]===or&&out[at+1]===og&&out[at+2]===ob&&out[at+3]===oa)continue;
          out[at]=or;out[at+1]=og;out[at+2]=ob;out[at+3]=oa;
          expand(page,x,y);changed=true;
        }
        if(changed)this.dirty.add(key);
        start=end;
      }
    }
    load.advance(take);
  }

  private includeDamage(page:Page){
    if(page.left>=page.right)return;
    const {saved,left,top,right,bottom}=page;
    const x=saved?Math.min(left,saved.x):left,y=saved?Math.min(top,saved.y):top;
    page.saved={x,y,width:Math.max(right,saved?saved.x+saved.width:0)-x,
      height:Math.max(bottom,saved?saved.y+saved.height:0)-y};
  }

  // Wet edges are a display pass over maximum coverage, never input for
  // subsequent dabs. A loop crossing its own contour leaves no interior ring.
  private snapshot(page:Page,display?:Uint8ClampedArray):Patch{
    this.includeDamage(page);
    // A newly loaded page seeds the receiver (including restored contours).
    // Subsequent packets own only the rectangle whose output may differ.
    const {area,pool,selection,saved}=page;
    const crop=page.sent?damage(page):area;
    const frame=display?area:crop;
    const pixels=display??(crop===area?page.out.slice():new Uint8ClampedArray(crop.width*crop.height*4));
    // Restore the raw pigment under a moved contour before drawing its new
    // edge. Reuse all other display pixels without feeding them into paint.
    if(crop!==area)for(let row=0;row<crop.height;row++){
      const start=((row+crop.y-area.y)*area.width+crop.x-area.x)*4;
      pixels.set(page.out.subarray(start,start+crop.width*4),display?start:row*crop.width*4);
    }
    if(pool&&saved){
      const {edge,strength,grain,paperScale}=this.settings;
      const target=page.sent?crop:saved;
      for(let y=target.y;y<target.y+target.height;y++){
        let i=(y-area.y)*area.width+target.x-area.x;
        for(let x=target.x;x<target.x+target.width;x++,i++){
          const depth=pool[i]!>>>8,pigment=(pool[i]!&255)/255;
          if(!depth||depth>=92||!pigment)continue;
          const at=((y-frame.y)*frame.width+x-frame.x)*4,alpha=pixels[at+3]!/255;
          if(this.lock&&!alpha)continue;
          const amount=(1-Math.abs(depth-46)/46)*edge*strength*pigment*(selection?.[i]??255)/255*(1-grain*.5*tooth(x,y,paperScale));
          const rest=alpha*(1-amount),sum=rest+amount;
          if(!sum)continue;
          if(!this.lock)pixels[at+3]=channel(sum*255);
          for(let k=0;k<3;k++)pixels[at+k]=pixels[at+3]?channel((pixels[at+k]!*rest+this.pigment[k]!*amount)/sum):0;
        }
      }
    }
    page.sent=true;
    clearDamage(page);
    return {area:frame,pixels};
  }
  patches(){
    const result=Array.from(this.dirty,key=>this.snapshot(this.pages.get(key)!));
    this.dirty.clear();
    return result;
  }
}

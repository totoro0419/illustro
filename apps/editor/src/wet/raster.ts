import type {Area,Patch,WetSettings} from './paint';
import type {WetDab} from './dynamics';
import {broad} from './broad';
import {WetDiffusion} from './diffusion';

// A missing page is distinct from a known transparent page. Only the latter
// can cross the worker boundary as coordinates without a pixel buffer.
type Seed={area:Area;pixels:Uint8ClampedArray|null;firstRow?:number};
export type WetInput={seeded?:boolean;destination:Seed;reference:Seed|null;selection:Uint8Array|null};
export type WetResume={area:Area;pixels:Uint8ClampedArray;pool:Uint16Array|null};
export type WetBlock={key:number;input:WetInput;resume?:WetResume};
type Page={
  area:Area;out:Uint8ClampedArray;source:Uint8ClampedArray;read:Patch;selection:Uint8Array|null;
  packed:Uint32Array|null|undefined;copyOnWrite:boolean;empty:boolean|undefined;pool:Uint16Array|null;separate:boolean;left:number;top:number;right:number;bottom:number;
  // Full painted extent for eviction, separate from this packet's damage.
  saved:Area|undefined;sent:boolean;
  sealed?:boolean;
  blur:{words:Uint32Array;stride:number;cells:Uint8Array}|undefined;
};

// LivePaint resolves neighbours in whole, origin-aligned pages. Its last
// page may be shorter than the grid, or its read may still be pending.
type PreviewGrid={span:number;bounds:Area};
type BlurSource=Pick<Page,'area'|'source'|'out'|'left'|'right'|'top'|'bottom'|'saved'|'blur'>;

const littleEndian=new Uint8Array(Uint32Array.of(1).buffer)[0]===1;
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
// Clamp the half-open end bins explicitly. The lower guard also handles
// 0.49999999999999994, for which adding 0.5 alone would round up to 1.
const channel=(n:number)=>n<.5?0:n>=254.5?255:(n+.5)|0;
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

// Paper depends only on its document coordinates and scale. A lazy ring
// of short scanlines reuses exact samples across overlapping stamps and
// contour passes, even across strokes. At most 1 MiB per JS realm.
const paperRows:{y:number;scale:number;left:number;right:number;data:Float64Array}[]=[];
function paperRow(y:number,left:number,right:number,scale:number){
  const key=y&255;
  const row=paperRows[key]??={y,scale,left,right:left,data:new Float64Array(512)};
  if(row.y!==y||row.scale!==scale||left>row.right||right<row.left){
    row.y=y;row.scale=scale;row.left=left;row.right=left;
  }
  const values=row.data;
  for(let x=left;x<row.left;x++)values[x&511]=tooth(x,y,scale);
  for(let x=row.right;x<right;x++)values[x&511]=tooth(x,y,scale);
  if(left<row.left){row.left=left;row.right=Math.min(row.right,left+512);}
  if(right>row.right){row.right=right;row.left=Math.max(row.left,right-512);}
  return values;
}

// For a flat tip the fibres are fixed in brush space. The largest supported
// 256px brush reaches <95 strands on either side. Share exact samples
// across strokes and keep arbitrary imported widths on the formula path.
const hairNoise=Float64Array.from({length:201},(_,i)=>noiseValue(i-100,0));

// Include immutable neighbours for diffusion and the mutable neighbourhood
// behind a smudge. A long diagonal touches a band, never its bounding box.
export function touchedBlocks(dabs:readonly WetDab[],width:number,height:number,span:number,flat:number){
  const result=new Set<number>(),columns=Math.ceil(width/span);
  for(const dab of dabs){
    // Diffusion checks the complete square halo before filtering.
    // Other modes only sample their projected tip and the drag offset.
    const radius=flat>.45?dab.r*1.2:dab.r;
    const px=(dab.sampleStep?radius:dab.extentX)+dab.halo+1;
    const py=(dab.sampleStep?radius:dab.extentY)+dab.halo+1;
    const x0=Math.max(0,Math.floor((dab.x-px)/span)),y0=Math.max(0,Math.floor((dab.y-py)/span));
    const x1=Math.floor(Math.min(width-1,dab.x+px)/span),y1=Math.floor(Math.min(height-1,dab.y+py)/span);
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)result.add(y*columns+x);
  }
  return result;
}

// A selection is immutable for a stroke. Keep feathered masks as bytes,
// but treat a whole interior page as unmasked and skip disjoint output.
// The brush still picks up colour from its entire donor neighbourhood.
function classify(page:Page){
  const m=page.selection;
  if(!m?.length)return;
  const value=m[0]!;
  if(value!==0&&value!==255)return;
  let at=0;
  if(!(m.byteOffset&3)){
    const words=new Uint32Array(m.buffer,m.byteOffset,m.length>>>2),same=value?0xffffffff:0;
    for(let i=0;i<words.length;i++)if(words[i]!==same)return;
    at=words.length*4;
  }
  for(;at<m.length;at++)if(m[at]!==value)return;
  page.selection=null;
  if(!value)page.sealed=true;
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
function accumulate(pixels:Uint8ClampedArray,i:number,out:Float64Array,slot:number){
  const alpha=pixels[i+3]!/255;
  out[slot]=out[slot]!+pixels[i]!*alpha;
  out[slot+1]=out[slot+1]!+pixels[i+1]!*alpha;
  out[slot+2]=out[slot+2]!+pixels[i+2]!*alpha;
  out[slot+3]=out[slot+3]!+alpha;
}

type Reader=(x:number,y:number,rgba:Float64Array,slot:number)=>void;

// The brush load depends only on immutable source pixels and path geometry.
// A preview can therefore carry it between blocks without replaying any paint.
export class WetLoad {
  readonly carried:Float64Array;
  readonly count:number;
  private readonly picked:Float64Array;
  private initialized=false;
  constructor(private readonly settings:WetSettings){
    const {mode,fibres=0,size}=settings;
    this.count=mode==='oil'&&fibres?Math.max(3,Math.min(48,Math.round(size*.74))):1;
    this.carried=new Float64Array(4*this.count);
    this.picked=new Float64Array(4*this.count);
  }
  sampleAt(dab:WetDab,read:Reader,seed?:Float64Array){
    const {x,y,tx,ty,r}=dab,{count,picked,carried}=this;
    const {mode,pickup=.3}=this.settings;
    if(mode==='blur')return;
    picked.fill(0);
    for(let k=0;k<count;k++){
      const side=((k+.5)*2/count-1)*r;
      read(Math.floor(x-ty*side),Math.floor(y+tx*side),picked,4*k);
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
    return (x,y,rgba,slot)=>{
      const patch=lookup(x,y,false);
      if(patch)accumulate(patch.pixels,4*((y-patch.area.y)*patch.area.width+x-patch.area.x),rgba,slot);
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
  private clear?:Uint8ClampedArray;
  private expandSeed({area,pixels,firstRow}:Seed):Patch{
    if(pixels&&firstRow===undefined)return {area,pixels};
    const length=area.width*area.height*4;
    if(firstRow!==undefined){
      const stride=area.width*4;
      if(!pixels||!Number.isInteger(firstRow)||firstRow<0||pixels.length%stride||
        firstRow*stride+pixels.length>length)throw Error('描画範囲と画素が一致しません。');
      const full=new Uint8ClampedArray(length);
      full.set(pixels,firstRow*stride);
      return {area,pixels:full};
    }
    if(!this.clear||this.clear.length<length)this.clear=new Uint8ClampedArray(length);
    return {area,pixels:this.clear.length===length?this.clear:this.clear.subarray(0,length)};
  }
  constructor(private readonly settings:WetSettings,private readonly lock:boolean,
    private readonly bounds:Area,private readonly span:number,private readonly grid?:PreviewGrid){
    this.columns=Math.ceil(bounds.width/span);
    const {color}=settings;
    this.pigment=new Float64Array([color[0]??0,color[1]??0,color[2]??0]);
    this.load=new WetLoad(settings);
    this.diffusion=new WetDiffusion(this.donor,bounds,grid?.span);
  }

  // The live block owns its scratch output. Never write to the source or
  // feed the contour pass back into pigment calculations.
  static preview(settings:WetSettings,lock:boolean,area:Area,out:Uint8ClampedArray,
    source:Uint8ClampedArray,selection:Uint8Array|null,separate:boolean,
    neighbour?:(x:number,y:number,current:boolean)=>Patch|undefined,grid?:PreviewGrid){
    const r=new WetRaster(settings,lock,area,Math.max(area.width,area.height),grid);
    // Record the first cross-block read, including a missing donor. Once
    // dependent, subsequent reads can use the original callback directly.
    let local=true;
    if(neighbour)r.neighbour=(x,y,current)=>{
      local=false;r.neighbour=neighbour;
      return neighbour(x,y,current);
    };
    const page:Page={area,selection,source,read:{area,pixels:source},separate,
      out,copyOnWrite:false,pool:null,sent:false,packed:undefined,saved:undefined,empty:undefined,blur:undefined,
      left:area.x+area.width,top:area.y+area.height,right:area.x,bottom:area.y};
    classify(page);r.pages.set(0,page);
    // This is a borrowed display buffer. The receiver copies its tiles or
    // calls putImageData synchronously. Worker replies still own their crops.
    let display:Uint8ClampedArray|undefined;
    return {
      stamp:(dab:WetDab,seed?:Float64Array)=>r.stamp(dab,seed),
      local:()=>local,
      damage:()=>page.left<page.right?damage(page):null,
      pixels:()=>{
        if(!page.pool){
          if(page.blur)r.includeDamage(page);
          clearDamage(page);return out;
        }
        if(!display||page.left<page.right)display=r.snapshot(page,display).pixels;
        return display;
      },
    };
  }
  charge(){return this.load.carried.slice();}
  private neighbour?: (x:number,y:number,current:boolean)=>Patch|undefined;

  add({key,input,resume}:WetBlock){
    const destination=this.expandSeed(input.destination),reference=input.reference?this.expandSeed(input.reference):null;
    const {selection}=input;
    const {area,pixels}=destination;
    if(pixels.length!==area.width*area.height*4||selection&&selection.length*4!==pixels.length||
      reference&&reference.pixels.length!==pixels.length)throw Error('描画範囲と画素が一致しません。');
    const page:Page={area,selection,source:(reference??destination).pixels,
      read:reference?{area,pixels:reference.pixels}:destination,separate:!!reference,
      // Source-only neighbours need no duplicate output. Detach a mutable
      // destination only on entry into the footprint or when restoring it.
      out:resume?pixels.slice():pixels,copyOnWrite:!resume,pool:null,sent:!!input.seeded,packed:undefined,saved:undefined,empty:undefined,blur:undefined,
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
    if(this.settings.mode==='water'&&!(input.reference??input.destination).pixels)page.empty=true;
    classify(page);this.pages.set(key,page);
  }

  // Only a tight crop of modified data survives cache eviction. The immutable
  // source and the selection can be fetched again if the stroke doubles back.
  release(key:number,retain=true):WetResume|null{
    const page=this.pages.get(key)!;
    this.pages.delete(key);
    if(!retain)return null;
    this.includeDamage(page);
    if(!page.saved)return null;
    return this.save(page,page.saved);
  }
  private save(page:Page,{x,y,width,height}:Area):WetResume{
    const {area}=page;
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
  private collect(x:number,y:number,current=false,sample:Float64Array=this.sample,slot=0){
    const {bounds:b}=this;
    if(x<b.x||y<b.y||x>=b.x+b.width||y>=b.y+b.height){
      const other=this.neighbour?.(x,y,current);
      if(other)accumulate(other.pixels,4*((y-other.area.y)*other.area.width+x-other.area.x),sample,slot);
      return;
    }
    const page=this.pages.get(this.key(x,y))!,{area:a}=page;
    accumulate(current&&!page.separate?page.out:page.source,4*((y-a.y)*a.width+x-a.x),sample,slot);
  }
  // Ink elsewhere on the same page need not trigger diffusion. With
  // zero alpha in this entire halo, all four premultiplied channels are
  // zero. A blur can erase earlier paint and must keep its own rules.
  private hasPigment(page:Patch,x0:number,y0:number,x1:number,y1:number){
    const {area,pixels:source}=page;
    if(x0<=area.x&&y0<=area.y&&x1>=area.x+area.width&&y1>=area.y+area.height)return true;
    const left=Math.max(0,x0-area.x),right=Math.min(area.width,x1-area.x);
    const top=Math.max(0,y0-area.y),bottom=Math.min(area.height,y1-area.y);
    for(let y=top;y<bottom;y++){
      const end=4*(y*area.width+right);
      for(let i=4*(y*area.width+left)+3;i<end;i+=4)if(source[i])return true;
    }
    return false;
  }

  private readonly diffusion:WetDiffusion;
  private readonly donor=(x:number,y:number)=>{
    const {bounds:b}=this;
    if(x<b.x||y<b.y||x>=b.x+b.width||y>=b.y+b.height)return this.neighbour?.(x,y,false);
    return this.pages.get(this.key(x,y))!.read;
  };

  private readLoad:Reader=(x,y,sample,slot)=>this.collect(x,y,false,sample,slot);

  // A normalized blur of a single colour cannot change it. For each
  // immutable donor, remember which 16×16 cells started with matching,
  // uniform destination pixels (0 unknown, 1 uniform, 2 mixed). A mixed
  // cell conservatively expands the work rectangle by the full halo.
  private blurCells(page:BlurSource){
    if(page.blur)return page.blur;
    const {source,area}=page,stride=Math.ceil(area.width/16);
    const words=new Uint32Array(source.buffer,source.byteOffset,source.length/4);
    return page.blur={words,stride,cells:new Uint8Array(stride*Math.ceil(area.height/16))};
  }

  private readonly blurBox={left:0,right:0,top:0,bottom:0};
  private clipBlur(x0:number,y0:number,x1:number,y1:number,sx:number,sy:number,ex:number,ey:number,r:number,
    pages:ReadonlyMap<number,BlurSource>=this.pages,b=this.bounds,columns=this.columns){
    x0=Math.max(x0,b.x);x1=Math.min(x1,b.x+b.width);
    y0=Math.max(y0,b.y);y1=Math.min(y1,b.y+b.height);
    const start=pages.get(sy*columns+sx)!,end=pages.get(ey*columns+ex)!;
    if((start.source.byteOffset|end.source.byteOffset)&3)return;
    const a=start.area,z=end.area;
    const u=(y0-a.y)*a.width+x0-a.x,v=(y1-1-z.y)*z.width+x1-1-z.x;
    const p=this.blurCells(start).words,q=this.blurCells(end).words;
    const first=p[u]!,last=q[v]!;
    // On textured input none of the four sides may be removable.
    if(first!==p[u+1]&&first!==p[u+a.width]&&last!==q[v-1]&&last!==q[v-z.width])return;
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(let y=sy;y<=ey;y++)for(let x=sx;x<=ex;x++){
      const page=pages.get(y*columns+x)!,{source,out,area,saved}=page;
      if((source.byteOffset|out.byteOffset)&3)return;
      const l=Math.max(x0-area.x,0),h=Math.min(x1-area.x,area.width);
      const t=Math.max(y0-area.y,0),e=Math.min(y1-area.y,area.height);
      const {words,stride,cells}=this.blurCells(page);
      const dst=out!==source?new Uint32Array(out.buffer,out.byteOffset,out.length/4):null;
      for(let j=t&~15;j<e;j+=16)for(let i=l&~15;i<h;i+=16){
        const k=(j>>4)*stride+(i>>4),value=words[j*area.width+i]!;
        let state=cells[k]!;
        if(!state){
          // Hidden RGB under transparent alpha may still be canonicalized.
          state=value&&!(value>>>24)?2:1;
          const end=Math.min(j+16,area.height),width=Math.min(16,area.width-i);
          for(let row=j;state===1&&row<end;row++){
            const from=row*area.width+i;
            for(let at=from;at<from+width;at++)if(words[at]!==value||dst&&dst[at]!==value){state=2;break;}
          }
          cells[k]=state;
        }
        if(state!==1||value!==first){
          left=Math.min(left,area.x+i-r);top=Math.min(top,area.y+j-r);
        }
        if(state!==1||value!==last){
          right=Math.max(right,area.x+i+16+r);bottom=Math.max(bottom,area.y+j+16+r);
        }
      }
      // Previously painted pixels can still be changed by a smaller
      // or transparent donor. They are output only, not part of the halo.
      if(saved){
        left=Math.min(left,saved.x);top=Math.min(top,saved.y);
        right=Math.max(right,saved.x+saved.width);bottom=Math.max(bottom,saved.y+saved.height);
      }
      if(page.left<page.right){
        left=Math.min(left,page.left);top=Math.min(top,page.top);
        right=Math.max(right,page.right);bottom=Math.max(bottom,page.bottom);
      }
    }
    const box=this.blurBox;
    box.left=left;box.right=right;box.top=top;box.bottom=bottom;
    return box;
  }

  // Donors outside the current page can arrive between frames. Scope
  // each lookup to one synchronous dab and never reuse a cross-page
  // filtered result. Only a fully resident halo has constant interior mass.
  private halo?:Map<number,BlurSource>;
  private previewHalo(grid:PreviewGrid,x0:number,y0:number,x1:number,y1:number,r:number,isBlur:boolean){
    const {span,bounds}=grid;
    const sx=Math.max(0,Math.floor(x0/span)),sy=Math.max(0,Math.floor(y0/span));
    const ex=Math.floor((Math.min(bounds.width,x1)-1)/span),ey=Math.floor((Math.min(bounds.height,y1)-1)/span);
    const columns=Math.ceil(bounds.width/span);
    const halo=isBlur&&littleEndian?(this.halo??=new Map<number,BlurSource>()):null;
    const local=this.pages.get(0)!;
    let complete=true;
    let diffuse=isBlur;
    for(let y=sy;y<=ey;y++)for(let x=sx;x<=ex;x++){
      const src=this.donor(x*span,y*span);
      if(!src)complete=false;
      else if(halo){
        const page=src===local.read?local:{area:src.area,source:src.pixels,out:src.pixels,
          left:0,top:0,right:0,bottom:0,saved:undefined,blur:undefined};
        halo.set(y*columns+x,page);
      }else if(!diffuse)diffuse=this.hasPigment(src,x0,y0,x1,y1);
    }
    const box=halo&&complete?this.clipBlur(x0,y0,x1,y1,sx,sy,ex,ey,r,halo,bounds,columns):undefined;
    halo?.clear();
    return {box,diffuse,complete};
  }

  // One reusable set of coefficients per raster. A pressure or speed
  // change updates it once per dab, independent of page or row count.
  private readonly contact={ir:0,iu:0,spread:0,groove:0,dragX:0,dragY:0,
    wetWeight:0,flow:0,deposit:0,soak:0,smudgeWeight:0,rim:0};

  // Oil paint has neither a diffusion pass nor a contour buffer.
  // Keeping its pigment and bristle math in a separate scanline loop
  // lets a cold brush switch optimise it without invalidating the large
  // water/blur loop in the middle of a stamp.
  private oilRow(page:Page,words:Uint32Array|null,paper:Float64Array|null,dab:WetDab,
    start:number,end:number,index:number,y:number){
    const {out,selection}=page,{x:cx,y:cy,tx,ty,pigment}=dab;
    const {ir,iu,spread,groove}=this.contact;
    const {strength,flat=0,fibres=0,grain,absorb,thickness,paperScale}=this.settings;
    const {carried,count}=this.load,locked=this.lock,py=y+.5-cy,squared=flat>.45;
    const inkR=this.pigment[0]!,inkG=this.pigment[1]!,inkB=this.pigment[2]!;
    let first=end,last=end;
    for(let x=start;x<end;x++,index++){
      const px=x+.5-cx,u=(px*tx+py*ty)*iu,v=(py*tx-px*ty)*ir;
      const norm=squared?u*u*u*u+v*v*v*v:u*u+v*v;
      if(norm>=1)continue;
      const at=index*4,mask=(selection?.[index]??255)/255;
      const old=words?words[index]!:(out[at]!|out[at+1]!<<8|out[at+2]!<<16|out[at+3]!<<24)>>>0;
      const alpha=(old>>>24)/255;
      if(!mask||locked&&!alpha)continue;
      const distance=squared?Math.sqrt(Math.sqrt(norm)):Math.sqrt(norm);
      let bristle=1,relief=0;
      if(fibres){
        const strand=v*spread,n=Math.floor(strand),f=hairNoise[100+n]??noiseValue(n,0);
        bristle=1-groove*(1-f*f);
        const prior=Math.floor(strand-1);
        relief=f-(hairNoise[100+prior]??noiseValue(prior,0));
      }
      const weight=strength*Math.min(1,(1-distance)/.6)*mask*bristle;
      if(!weight)continue;
      const slot=count===1?0:Math.min(count-1,Math.floor((v+1)*.5*count))*4;
      const noise=paper?paper[x&511]!:grain?tooth(x,y,paperScale):.5;
      const dye=pigment*(1-grain+grain*noise);
      const amount=weight*(.65*(1-grain*absorb*(1-noise)));
      const light=thickness*(.22*relief+.19*(.45-distance));
      const tint=1-Math.abs(light),white=Math.max(0,light)*255;
      const red=carried[slot]!*(1-dye)+(inkR*tint+white)*dye;
      const green=carried[slot+1]!*(1-dye)+(inkG*tint+white)*dye;
      const blue=carried[slot+2]!*(1-dye)+(inkB*tint+white)*dye;
      const a=carried[slot+3]!*(1-dye)+dye;
      const base=alpha*(1-amount*a),nextAlpha=base+a*amount;
      if(locked&&!nextAlpha)continue;
      const oa=locked?old>>>24:channel(nextAlpha*255),ratio=oa?1/nextAlpha:0;
      const or=channel(((old&255)*base+red*amount)*ratio);
      const og=channel((((old>>>8)&255)*base+green*amount)*ratio);
      const ob=channel((((old>>>16)&255)*base+blue*amount)*ratio);
      const word=(or|og<<8|ob<<16|oa<<24)>>>0;
      if(old===word)continue;
      if(words)words[index]=word;
      else{
        out[at]=or;out[at+1]=og;out[at+2]=ob;out[at+3]=oa;
      }
      if(first===end)first=x;
      last=x;
    }
    if(first===end)return false;
    expand(page,first,y);expand(page,last,y);
    return true;
  }

  private blendRow(page:Page,words:Uint32Array|null,paper:Float64Array|null,dab:WetDab,
    start:number,end:number,index:number,y:number,
    sx:number,row:Float64Array|null,rowBase:number){
    const {x:cx,y:cy,tx:ax,ty:ay,pigment}=dab;
    const {mode,strength,flat=0,fibres=0,grain,paperScale,absorb}=this.settings;
    const {ir,iu,spread,groove,dragX,dragY,wetWeight,flow,deposit,soak,smudgeWeight,rim}=this.contact;
    const {sample,load:{carried},lock:locked}=this,{area,out,selection}=page;
    const isWater=mode==='water',isMix=mode==='mix',isPastel=mode==='pastel';
    const isBlur=mode==='blur',isSmudge=mode==='smudge',squared=flat>.45;
    const textured=isPastel||!!grain&&isWater,py=y+.5-cy;
    const contribution=isWater?wetWeight:1,factor=1-wetWeight;
    const heldR=carried[0]!*contribution,heldG=carried[1]!*contribution;
    const heldB=carried[2]!*contribution,heldA=carried[3]!*contribution;
    const inkR=this.pigment[0]!,inkG=this.pigment[1]!,inkB=this.pigment[2]!;
    let first=end,last=end;
    for(let x=start;x!==end;x+=sx,index+=sx){
      const px=x+.5-cx,u=(px*ax+py*ay)*iu,v=(py*ax-px*ay)*ir;
      const norm=squared?u*u*u*u+v*v*v*v:u*u+v*v;
      if(norm>=1)continue;
      const at=index*4,mask=(selection?.[index]??255)/255;
      const old=words?words[index]!:(out[at]!|out[at+1]!<<8|out[at+2]!<<16|out[at+3]!<<24)>>>0;
      const alpha=(old>>>24)/255;
      if(!mask||locked&&!alpha)continue;
      const distance=squared?Math.sqrt(Math.sqrt(norm)):Math.sqrt(norm);
      let bristle=1;
      if(fibres){
        const strand=v*spread,n=Math.floor(strand),f=hairNoise[100+n]??noiseValue(n,0);
        bristle=1-groove*(1-f*f);
      }
      const weight=strength*Math.min(1,(1-distance)/.6)*mask*bristle;
      if(!weight)continue;
      let red=heldR,green=heldG,blue=heldB,a=heldA;
      let amount=weight,rest=1-weight;
      if(isBlur){
        if(!row)continue;
        const i=rowBase+x*4;
        red=row[i]!;green=row[i+1]!;blue=row[i+2]!;a=row[i+3]!;
      }else if(isSmudge){
        const xx=x+dragX-area.x,yy=y+dragY-area.y;
        let dr:number,dg:number,db:number,da:number;
        if(xx>=0&&yy>=0&&xx<area.width&&yy<area.height){
          const src=page.separate?page.source:out,i=4*(yy*area.width+xx);
          da=src[i+3]!/255;dr=src[i]!*da;dg=src[i+1]!*da;db=src[i+2]!*da;
        }else{
          sample.fill(0);this.collect(x+dragX,y+dragY,true);
          dr=sample[0]!;dg=sample[1]!;db=sample[2]!;da=sample[3]!;
        }
        red=dr*(1-smudgeWeight)+red*smudgeWeight;
        green=dg*(1-smudgeWeight)+green*smudgeWeight;
        blue=db*(1-smudgeWeight)+blue*smudgeWeight;
        a=da*(1-smudgeWeight)+a*smudgeWeight;
      }else{
        const noise=paper?paper[x&511]!:textured?tooth(x,y,paperScale):.5;
        const dry=isPastel?clamp((noise-absorb*.78)*2):1;
        const texture=isMix?1:(1-grain+grain*noise)*dry;
        let dye=pigment*texture;
        if(isWater){
          if(row){
            const i=rowBase+x*4;
            red=row[i]!*factor+heldR;
            green=row[i+1]!*factor+heldG;
            blue=row[i+2]!*factor+heldB;
            a=row[i+3]!*factor+heldA;
          }
          dye*=clamp((1-distance)*flow)*deposit;
          amount*=soak;
          if(rim||page.pool){
            page.pool??=new Uint16Array(out.length/4);
            const value=(channel(255*(1-distance))<<8)|rim;
            if(value>page.pool[index]!){
              page.pool[index]=value;
              if(first===end)first=x;
              last=x;
            }
          }
        }else amount*=.65*dry;
        red=red*(1-dye)+inkR*dye;
        green=green*(1-dye)+inkG*dye;
        blue=blue*(1-dye)+inkB*dye;
        a=a*(1-dye)+dye;
        rest=isWater?1-amount:1-amount*a;
      }
      const base=alpha*rest,nextAlpha=base+a*amount;
      if(locked&&!nextAlpha)continue;
      const oa=locked?old>>>24:channel(nextAlpha*255);
      const ratio=oa?1/nextAlpha:0;
      const or=channel(((old&255)*base+red*amount)*ratio);
      const og=channel((((old>>>8)&255)*base+green*amount)*ratio);
      const ob=channel((((old>>>16)&255)*base+blue*amount)*ratio);
      const word=(or|og<<8|ob<<16|oa<<24)>>>0;
      if(old===word)continue;
      if(words)words[index]=word;
      else{
        out[at]=or;out[at+1]=og;out[at+2]=ob;out[at+3]=oa;
      }
      if(first===end)first=x;
      last=x;
    }
    if(first===end)return false;
    expand(page,first,y);expand(page,last,y);
    return true;
  }

  stamp(dab:WetDab,seed?:Float64Array){
    const {x:cx,y:cy,r,tx,ty,dx,dy,take,sampleStep,water,pigment}=dab;
    const {mode,flat=0,fibres=0,grain,paperScale,retention=.5,size,pickup=.3,edge,diffusion,absorb}=this.settings;
    const {bounds:b,load}=this;
    const isOil=mode==='oil',isBlur=mode==='blur',isSmudge=mode==='smudge',squared=flat>.45;
    const textured=mode==='pastel'||!!grain&&(mode==='water'||isOil);
    const ax=tx,ay=ty;
    load.sampleAt(dab,this.readLoad,seed);
    if(mode==='smudge'&&!dx&&!dy)return;
    // A rotated superellipse can extend beyond r along the canvas axes.
    const extent=squared?r*1.2:r;
    let left=Math.max(b.x,Math.floor(cx-extent)),right=Math.min(b.x+b.width,Math.ceil(cx+extent));
    let top=Math.max(b.y,Math.floor(cy-extent)),bottom=Math.min(b.y+b.height,Math.ceil(cy+extent));
    const ir=1/r,iu=1/Math.max(.8,r*(1-flat*.78)),dragX=-Math.sign(dx)*Math.round(Math.abs(dx)*(.6+retention)),dragY=-Math.sign(dy)*Math.round(Math.abs(dy)*(.6+retention));
    if(left>=right||top>=bottom){load.advance(take);return;}
    // An entirely excluded footprint still carries pigment to the next
    // stamp. Skip its halo filter, but never the load and pressure steps.
    if(this.pages.size===1&&this.pages.get(this.key(left,top))?.sealed){
      load.advance(take);return;
    }
    let diffuse=sampleStep>0,cache:Area|undefined,clip:Area|undefined;
    if(diffuse){
      const x0=left-sampleStep,y0=top-sampleStep,x1=right+sampleStep,y1=bottom+sampleStep;
      const inside=x0>=b.x&&x1<=b.x+b.width&&y0>=b.y&&y1<=b.y+b.height;
      if(!this.neighbour||inside){
        // The entire halo is resident for this dab. Worker pages share the
        // same immutable generation, including across their boundaries.
        const sx=Math.floor((Math.max(b.x,x0)-b.x)/this.span),sy=Math.floor((Math.max(b.y,y0)-b.y)/this.span);
        const ex=Math.floor((Math.min(b.x+b.width,x1)-1-b.x)/this.span),ey=Math.floor((Math.min(b.y+b.height,y1)-1-b.y)/this.span);
        if(isBlur&&r>=8&&littleEndian){
          const box=this.clipBlur(x0,y0,x1,y1,sx,sy,ex,ey,sampleStep);
          if(box){
            left=Math.max(left,box.left);right=Math.min(right,box.right);
            top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);
            if(left>=right||top>=bottom)return;
          }
        }
        const first=this.pages.get(sy*this.columns+sx)!.area;
        if(sx===ex&&sy===ey)cache=first;
        else{
          const last=this.pages.get(ey*this.columns+ex)!.area;
          cache={x:first.x,y:first.y,width:last.x+last.width-first.x,height:last.y+last.height-first.y};
        }
        // A transparent donor may still erase a previous blur. Preserve
        // the old blur behaviour on page crossings and on small dabs.
        if(cache===first||!isBlur&&r>=8){
          diffuse=false;
          for(let y=sy;y<=ey&&!diffuse;y++)for(let x=sx;x<=ex;x++){
            const page=this.pages.get(y*this.columns+x)!;
            if(r>=8&&page.empty===undefined){
              page.empty=true;
              for(let i=3;i<page.source.length;i+=4)if(page.source[i]){page.empty=false;break;}
            }
            if(!page.empty&&(isBlur||this.hasPigment(page.read,x0,y0,x1,y1))){diffuse=true;break;}
          }
        }
        clip=b;
      }else if(this.grid&&r>=8){
        const live=this.previewHalo(this.grid,x0,y0,x1,y1,sampleStep,isBlur);
        if(live.complete)clip=this.grid.bounds;
        diffuse=live.diffuse;
        if(live.box){
          left=Math.max(left,live.box.left);right=Math.min(right,live.box.right);
          top=Math.max(top,live.box.top);bottom=Math.min(bottom,live.box.bottom);
          if(left>=right||top>=bottom)return;
        }
      }
    }
    // Keep the original page test above (clear-donor blur at page seams).
    if(flat>.25&&r>8){
      const {extentX,extentY}=dab;
      left=Math.max(left,Math.floor(cx-extentX));right=Math.min(right,Math.ceil(cx+extentX));
      top=Math.max(top,Math.floor(cy-extentY));bottom=Math.min(bottom,Math.ceil(cy+extentY));
      if(left>=right||top>=bottom){load.advance(take);return;}
    }
    if(diffuse)this.diffusion.begin(left,right,top,bottom,sampleStep,dx,dy,cache,clip,this.neighbour?16384:65536);
    else if(isBlur)return;
    const c=this.contact;
    c.ir=ir;c.iu=iu;
    c.spread=Math.min(size*.37,r*1.2);c.groove=fibres*Math.min(.98,.62+r*.08);
    if(isSmudge){
      c.dragX=dragX;c.dragY=dragY;c.smudgeWeight=Math.min(1,4*pickup)*(.15+.68*retention);
    }else if(mode==='water'){
      c.wetWeight=water*pickup*(.8-.28*pickup);
      c.flow=1+2*diffusion+water*.8;c.deposit=1-water*.45;c.soak=.62-.25*absorb;
      // A tied coverage retains the more saturated contact.
      c.rim=edge>0?channel(255*pigment):0;
    }
    // Keep small tips, non-standard sizes and alpha locks on the scalar
    // path. The SIMD kernel borrows bounded row buffers only for this dab.
    const supported=isOil?squared&&r>=20&&fibres>0&&!!grain:
      r>=28&&(isBlur||mode==='water'&&!!grain&&c.flow>=0);
    const paired=supported&&size>0&&size<=256&&fibres>=0&&fibres<=1&&
      this.settings.strength>0&&!this.lock&&littleEndian?broad:undefined;
    if(paired){
      paired.beginTip(load.carried,hairNoise,dab,c,this.settings,this.pigment);
      if(!isOil)paired.beginWash(squared,!isBlur,c);
    }
    // In-place drag must visit the destination before its donor. This is
    // equivalent to reading the previous dab, without copying the document.
    const sy=isSmudge&&dragY<0?-1:1;
    const sx=isSmudge&&dragY===0&&dragX<0?-1:1;
    for(let y=sy===1?top:bottom-1;y>=top&&y<bottom;y+=sy){
      const py=y+.5-cy;
      const row=diffuse?this.diffusion.line(y):null,rowBase=this.diffusion.offset-4*left;
      // |u| and |v| must both be below one. Clip long empty wedges
      // before doing texture, mask and pigment work on a rotated flat tip.
      let lo=left,hi=right;
      if(flat>.25&&r>8){
        if(Math.abs(ax)>.001){
          const center=cx-py*ay/ax,dx=1/(iu*Math.abs(ax));
          lo=Math.max(lo,Math.floor(center-dx));hi=Math.min(hi,Math.ceil(center+dx));
        }
        if(Math.abs(ay)>.001){
          const center=cx+py*ax/ay,dx=r/Math.abs(ay);
          lo=Math.max(lo,Math.floor(center-dx));hi=Math.min(hi,Math.ceil(center+dx));
        }
      }
      // In brush space a rounded tip has u²+v² < 1. Its short axis
      // never exceeds r. Bound that disc before looking up paper or
      // copying scanlines, keeping an extra half pixel at either side.
      if(!squared&&r>8&&flat>=0){
        const radius=Math.sqrt(Math.max(0,r*r/(ax*ax+ay*ay)-py*py));
        lo=Math.max(lo,Math.floor(cx-radius));hi=Math.min(hi,Math.ceil(cx+radius));
      }
      const paper=textured&&r>=8&&hi>lo&&hi-lo<=512?paperRow(y,lo,hi,paperScale):null;
      for(let start=sx===1?lo:hi-1;start>=lo&&start<hi;){
        const key=this.key(start,y),page=this.pages.get(key)!;
        if(page.sealed){
          start=sx===1?Math.min(hi,page.area.x+page.area.width):Math.max(lo,page.area.x)-1;
          continue;
        }
        if(page.copyOnWrite){
          page.out=page.out.buffer===this.clear?.buffer?new Uint8ClampedArray(page.out.length):page.out.slice();
          page.copyOnWrite=false;
        }
        const {area,out}=page,end=sx===1?Math.min(hi,area.x+area.width):Math.max(lo,area.x)-1;
        const index=(y-area.y)*area.width+start-area.x;
        if(page.packed===undefined)page.packed=littleEndian&&!(out.byteOffset&3)
          ?new Uint32Array(out.buffer,out.byteOffset,out.length/4):null;
        const words=page.packed;
        if(isOil){
          // The borrowed paper ring may wrap on a custom-width page.
          if(paired&&words&&paper&&!page.selection&&(start&511)+end-start<=512){
            const changed=paired.draw(start,end,index,y,words,paper);
            if(changed>=0){
              expand(page,start+(changed&65535),y);expand(page,start+(changed>>>16),y);
              this.dirty.add(key);
            }
          }else if(this.oilRow(page,words,paper,dab,start,end,index,y))this.dirty.add(key);
          start=end;continue;
        }
        if(paired&&words&&!page.selection&&end-start<=512&&(isBlur||paper&&(start&511)+end-start<=512)){
          const changed=paired.wash(start,end,index,y,words,paper,row,rowBase+start*4,page,c.rim);
          if(changed>=0){
            expand(page,start+(changed&65535),y);expand(page,start+(changed>>>16),y);
            this.dirty.add(key);
          }
        }else if(this.blendRow(page,words,paper,dab,start,end,index,y,sx,row,rowBase))this.dirty.add(key);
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
    // Seed an unknown receiver (including restored contours). If the caller
    // kept the base, even the first reply can return only damaged pixels.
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
        const paper=paperRows[y&255];
        let i=(y-area.y)*area.width+target.x-area.x;
        for(let x=target.x;x<target.x+target.width;x++,i++){
          const value=pool[i]!;
          if(value<256||value>=92*256||!(value&255))continue;
          const depth=value>>>8,pigment=(value&255)/255;
          const at=((y-frame.y)*frame.width+x-frame.x)*4,alpha=pixels[at+3]!/255;
          if(this.lock&&!alpha)continue;
          const noise=paper&&paper.y===y&&paper.scale===paperScale&&x>=paper.left&&x<paper.right
            ?paper.data[x&511]!:tooth(x,y,paperScale);
          const amount=(1-Math.abs(depth-46)/46)*edge*strength*pigment*(selection?.[i]??255)/255*(1-grain*.5*noise);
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
  // Final-only, no continuation or eviction. Unseeded replies already
  // require the complete page. Transfer its private mutable output after
  // applying the display edge in place. Seeded replies stay tight crops.
  finish(){
    const result=Array.from(this.dirty,key=>{
      const page=this.pages.get(key)!;
      return this.snapshot(page,page.sent?undefined:page.out);
    });
    this.dirty.clear();this.pages.clear();
    return result;
  }
  patches(borrow?:(area:Area)=>Uint8ClampedArray|undefined){
    const result=Array.from(this.dirty,key=>{
      const page=this.pages.get(key)!;
      if(!borrow)return this.snapshot(page);
      // A synchronous live owner can draw the page directly. Keep the
      // damage rectangle even when the payload is the full shared page.
      const changed=damage(page);
      if(page.pool){
        const prior=borrow(page.area);
        // A rim may first appear partway through a stroke. Never paint
        // this display-only pass back into the raw pigment.
        const view=prior&&prior!==page.out?prior:page.out.slice();
        return {...this.snapshot(page,view),damage:changed};
      }
      this.includeDamage(page);page.sent=true;clearDamage(page);
      return {area:page.area,pixels:page.out,damage:changed};
    });
    this.dirty.clear();
    return result;
  }
}

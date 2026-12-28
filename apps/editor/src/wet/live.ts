import {TILE} from '@illustro/brush-rt';
import type {CoreDocument,LayerId,RevisionId} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import type {Delta,Tile} from '../fill/paintRuns';
import {captureExportLayers,compositeArtworkRegion} from '../export/basicExport';
import {cropSelectionMask,type MaskData} from '../selection/mask';
import {symmetryCopies,symmetryPoint} from '../strokeSymmetry';
import {WetPath,type WetDab,type DabBatch} from './dynamics';
import {wetClearTiles,wetPatchTiles,wetPreviewTiles} from './edit';
import {WetLoad,WetRaster} from './raster';
import type {Area,Patch,Point} from './paint';
import type {WetStroke} from './panel';
import {initialWetBudget,startWetStream} from './run';

const span=TILE*2;
const keyOf=(a:Area)=>a.x+','+a.y;
function union(previous:Area|undefined,area:Area):Area{
  if(!previous)return area;
  const x=Math.min(previous.x,area.x),y=Math.min(previous.y,area.y);
  const width=Math.max(previous.x+previous.width,area.x+area.width)-x;
  const height=Math.max(previous.y+previous.height,area.y+area.height)-y;
  return x===previous.x&&y===previous.y&&width===previous.width&&height===previous.height
    ?previous:{x,y,width,height};
}
type Path={
  path:WetPath;direct:boolean;load?:WetLoad;count:number;done:number;blocks:Set<Block>;
  pending:DabBatch[];stream?:ReturnType<typeof startWetStream>;
};
type Mark={path:Path;index:number;seed?:Float64Array;dab:WetDab;line:Line};
type Line={
  stroke:WetStroke;paths:Path[];release:()=>void;released:Promise<void>;
  selection:MaskData|null;lock:boolean;separate:boolean;finished:boolean;
};
type Block={
  area:Area;baseTiles?:Tile[];original:Promise<Uint8ClampedArray>;base?:Uint8ClampedArray;
  // Only for pages which started with known transparent black pixels.
  // Never infer these bounds from a preview, mask or user-visible alpha.
  rows?:{top:number;bottom:number};
  exact?:Uint8ClampedArray;exactShown?:boolean;damage?:Area;marks:Mark[];quick?:Uint8ClampedArray;
  preview?:{path:Path;single:boolean;last?:number;ink:ReturnType<typeof WetRaster.preview>;sent?:boolean};
  visible?:number;applied:number;mask:Map<Line,Uint8Array|null>;
};
type Commit=(layer:LayerId,head:RevisionId,delta:Delta,line:WetStroke,separate:boolean)=>{target:LayerId;shown:()=>void};
export type LivePen={append:(points:readonly Point[])=>void;finish:()=>Promise<void>};

// A short queue owns a pinned document and one target. Incoming lines can
// draw contact marks immediately, but *only* its head samples physical paint.
// On release, its exact blocks become the immutable base of the next line.
export class LivePaint{
  private head:RevisionId;
  private projected:RevisionId;
  private readonly blocks=new Map<string,Block>();
  // A replacement must also erase an earlier preview outside the exact
  // footprint. Keep their union even when keepLive outlives a paint block.
  private readonly coverage=new Map<string,Area>();
  private cover(block:Block,area:Area){
    const key=keyOf(block.area),old=this.coverage.get(key);
    const covered=union(old,area);
    if(covered!==old)this.coverage.set(key,covered);
    return covered;
  }
  private readonly dirty=new Set<Block>();
  // At most four caught-up blocks retain raw pigment near the tip. A
  // precision patch includes the wet outline and cannot seed the next dab
  // without baking that outline into the stroke.
  private readonly tips=new Set<Block>();
  private discardPreview(b:Block){
    this.tips.delete(b);delete b.quick;delete b.preview;b.applied=0;
  }
  private tail=Promise.resolve();
  private readonly lines=new Set<Line>();
  private contact?:Block;
  private frame=0;
  private flushing=false;
  private readonly grid:{span:number;bounds:Area};
  private readonly width:number;
  private readonly height:number;
  private surfaceId:string;
  private presenting=false;
  private paper:boolean;
  private pending=new Map<string,Tile>();
  private afterDisplay?:()=>void;
  private failed=false;
  constructor(readonly drawing:BrushSurface,readonly doc:CoreDocument,private layer:LayerId,private commit:Commit){
    this.width=doc.root.width;this.height=doc.root.height;this.head=this.projected=doc.head;
    this.grid={span,bounds:{x:0,y:0,width:this.width,height:this.height}};
    const root=doc.root,target=root.getLayer(layer);
    this.surfaceId=target.surface.descriptor.surfaceId;
    this.paper=!target.vectorMask?.enabled&&!target.blend&&target.opacity===1&&!root.clippingSource(layer)&&
      !root.groupsForLayer(layer).length&&root.rootLayerIds.every(id=>{
        const l=root.getLayer(id);
        return id===layer||!root.isLayerVisible(id)||l.baseColor==='white'&&l.opacity===1&&
          root.rootLayerIds.indexOf(id)<root.rootLayerIds.indexOf(layer)&&!l.vectorMask?.enabled&&!l.blend;
      });
  }
  get busy(){return !!this.lines.size;}
  private check(signal:AbortSignal){
    signal.throwIfAborted();
    if(this.failed||this.doc.head!==this.head||!this.doc.root.hasLayer(this.layer))
      throw Error('描画先が変わったため処理を中止しました。');
  }
  private clear?:Uint8ClampedArray;
  private empty(area:Area){
    const pixels=this.clear??=new Uint8ClampedArray(span*span*4);
    const length=area.width*area.height*4;
    return length===pixels.length?pixels:pixels.subarray(0,length);
  }
  private resolved(area:Area){
    const layer=this.doc.root.getLayer(this.layer),u=area.x/span,v=area.y/span;
    // This manifest entry covers both materialized pixels and pending
    // semantic strokes. Only an absent entry on a clear layer is blank.
    if(!layer.baseColor&&layer.surface.descriptor.sampleEncoding==='rgba.unorm8.v1'&&
      !layer.surface.getValue(u,v))return this.empty(area);
    return this.doc.readResolvedBlock(this.layer,u,v);
  }
  private transferCopy(pixels:Uint8ClampedArray|null){
    return !pixels||pixels.buffer===this.clear?.buffer?null:pixels.slice();
  }
  private destination(area:Area,base:Uint8ClampedArray|null,b:Block|undefined){
    // Consecutive contacts on a fresh layer need just the rows painted
    // so far. Keep the complete immutable page here for previews and Undo.
    const rows=b?.rows;
    if(base&&base.buffer!==this.clear?.buffer&&rows&&rows.bottom>rows.top&&
      (rows.bottom-rows.top)*2<=area.height){
      const stride=area.width*4;
      return {area,pixels:base.slice(rows.top*stride,rows.bottom*stride),firstRow:rows.top};
    }
    return {area,pixels:this.transferCopy(base)};
  }
  private block(area:Area){
    const key=keyOf(area);
    const b=this.blocks.get(key);
    if(b)return b;
    const resolved=this.resolved(area);
    const original=resolved?Promise.resolve(resolved):this.drawing.readPaintBlock(this.surfaceId,area);
    const block:Block={area,original,marks:[],applied:0,mask:new Map()};
    if(resolved&&resolved.buffer===this.clear?.buffer)block.rows={top:area.height,bottom:0};
    this.blocks.set(key,block);
    if(resolved)block.base=resolved;
    else void original.then(pixels=>{
      if(this.blocks.get(key)!==block)return;
      block.base??=pixels;
      if(block.marks.length)this.invalidate(block,true);
    },()=>{/* The exact read reports any failure through the stroke promise. */});
    return block;
  }
  private mask(block:Block,line:Line){
    if(!line.selection)return null;
    let mask=block.mask.get(line);
    if(!mask){mask=cropSelectionMask(line.selection,block.area).alpha;block.mask.set(line,mask);}
    return mask;
  }
  private invalidate(block:Block,urgent=false){
    if(urgent&&this.dirty.size&&!this.dirty.has(block)){
      const earlier=[...this.dirty];
      this.dirty.clear();this.dirty.add(block);
      for(const b of earlier)this.dirty.add(b);
    }else this.dirty.add(block);
    if(this.flushing)return;
    if(this.frame){
      if(!urgent)return;
      // The first dab must not inherit a prior line's next-frame delay.
      cancelAnimationFrame(this.frame);this.frame=0;
    }
    if(urgent){
      this.flushing=true;
      queueMicrotask(()=>{this.flushing=false;this.flush();});
    }else this.frame=requestAnimationFrame(()=>{this.frame=0;this.flush();});
  }
  // Neighbour reads can run several times per pixel along a seam.
  // Cache only for one synchronous flush, never across revisions.
  private readonly samples=new Map<number,Patch|null>();
  private neighbour=(x:number,y:number,current:boolean):Patch|undefined=>{
    if(x<0||y<0||x>=this.width||y>=this.height)return;
    const col=Math.floor(x/span),row=Math.floor(y/span);
    const key=(row*Math.ceil(this.width/span)+col)*2+Number(current);
    const previous=this.samples.get(key);
    if(previous!==undefined)return previous??undefined;
    const b=this.blocks.get(col*span+','+row*span);
    const result=b?.base?{area:b.area,pixels:current?b.quick??b.exact??b.base:b.base}:null;
    this.samples.set(key,result);
    return result??undefined;
  };
  private dab(b:Block,mark:Mark){
    const {line,dab,path,index,seed}=mark;
    if(line.stroke.signal.aborted)return;
    if(b.preview?.path!==path){
      b.preview={path,single:!b.preview,ink:WetRaster.preview(line.stroke.settings,line.lock,b.area,b.quick!,
        b.base!,this.mask(b,line),line.separate,this.neighbour,this.grid)};
    }
    b.preview.ink.stamp(dab,seed);b.preview.last=index;
  }
  // A smudge reads the mutable result of the previous contact. Visit its
  // receiving blocks before their donors, in path order, as the worker does.
  // Other brushes read an immutable base and can finish one block at a time.
  private advanceSmudge(line:Line,start:number){
    if(line.stroke.settings.mode!=='smudge'||this.lines.size!==1||line.paths.length!==1||line.separate)return false;
    const path=line.paths[0]!;
    if(!path.load||path.blocks.size<2)return false;
    const active=[...path.blocks].filter(b=>b.applied<b.marks.length);
    const group:Block[]=[];
    for(let i=0;active.length;i++){
      let index=Infinity;
      group.length=0;
      for(const b of active){
        const n=b.marks[b.applied]!.index;
        if(n<index){index=n;group.length=0;}
        if(n===index)group.push(b);
      }
      const {dx,dy,r}=group[0]!.marks[group[0]!.applied]!.dab;
      if(group.length>1)group.sort((a,b)=>(b.area.y-a.area.y)*dy||(b.area.x-a.area.x)*dx);
      this.samples.clear();
      for(const b of group){
        b.quick??=(b.exact??b.base!).slice();
        this.dab(b,b.marks[b.applied++]!);
        if(b.applied===b.marks.length)active.splice(active.indexOf(b),1);
      }
      if((r>12||i%16===15)&&performance.now()-start>5)break;
    }
    return true;
  }
  private flush(queued=false){
    if(!this.busy||this.failed||!this.dirty.size||(this.presenting&&this.lines.size===1))return;
    const first=this.lines.values().next().value!;
    const start=performance.now(),tiles:Delta['next']=[];
    const ordered=this.advanceSmudge(first,start);
    // Check before visiting another block, including when a transparent
    // or masked preview changed no pixels but used its time slice.
    let visited=false;
    for(const b of this.dirty){
      // A queued commit immediately rebases these later contacts and
      // flushes them below. Do not replay them on the obsolete base too.
      if(queued&&b.exact&&b.marks.length)continue;
      if(visited&&performance.now()-start>5){this.invalidate(b);break;}
      visited=true;
      // Let an unfinished queued tip keep its place for one more
      // frame at most. Other blocks still rotate on the usual budget.
      const resume=this.contact===b&&!!b.base&&!!b.marks.length&&!ordered;
      if(this.contact===b)delete this.contact;
      if(!resume)this.dirty.delete(b);
      if(!b.base)continue;
      // A complete later contact is already visible. Do not replay it on
      // each intermediate base. New marks or the final exact page wake it.
      if(!resume&&this.paper&&(this.lines.size>1||this.pending.size)&&!b.preview&&b.marks.length&&b.visible===b.marks.length&&
        b.marks.at(-1)!.line.finished&&b.marks.at(-1)!.line.stroke.settings.mode==='oil')continue;
      this.samples.clear();
      const base=b.exact??(first.separate?undefined:b.base);
      let pixels=base,damage:Area|undefined;
      if(b.marks.length){
        b.exactShown=false;delete b.damage;
        if(ordered&&!b.applied)continue;
        pixels=b.quick??=base?.slice()??new Uint8ClampedArray(b.base.length);
        if(!ordered)for(;b.applied<b.marks.length;b.applied++){
          const mark=b.marks[b.applied]!,{dab}=mark;
          this.dab(b,mark);
          // Preserve the remaining contact marks for the next frame. The
          // precise worker may have already covered them by then.
          if(b.applied+1<b.marks.length&&(dab.r>12||b.applied%16===15)&&performance.now()-start>5){
            b.applied++;this.invalidate(b);break;
          }
        }
        // Never replace a later visible tip with a partially replayed prefix.
        if(b.applied<(b.visible??0))break;
        if(resume&&b.applied===b.marks.length)this.dirty.delete(b);
        b.visible=b.applied;
        if(b.preview){
          // Include prior coverage on a replacement. A mixed preview's
          // current ink only tracks its last path, so seed that block in full.
          const changed=b.preview.ink.damage();
          // A padded contact on an untouched block has nothing to show.
          // Keep the first real change responsible for seeding the display.
          if(!changed&&(b.preview.sent||b.preview.single&&!this.coverage.has(keyOf(b.area))))continue;
          if(changed&&(b.preview.sent||b.preview.single)){
            const covered=this.cover(b,changed);
            damage=b.preview.sent?changed:covered;
          }
          pixels=b.preview.ink.pixels();
          b.preview.sent=true;
        }
      }else{
        if(b.preview)b.preview.sent=false;
        damage=b.damage??this.coverage.get(keyOf(b.area));
        if(!damage&&!b.exact)continue;
        if(b.exact){b.exactShown=true;delete b.damage;}
      }
      pixels??=new Uint8ClampedArray(b.base.length);
      if(!damage)this.cover(b,b.area);
      if(!this.paper||first.separate||!this.drawing.showPaperBlock(b.area,pixels,damage))
        tiles.push(...wetPreviewTiles(b.area,pixels,damage));
    }
    this.samples.clear();
    if(ordered)for(const b of first.paths[0]!.blocks)if(b.applied<b.marks.length)this.invalidate(b);
    if(tiles.length)this.drawing.showPaintTiles(this.surfaceId,tiles,first.separate);
  }
  private readonly readLoad=WetLoad.reader(this.neighbour);
  private mark(line:Line,path:Path,points:readonly Point[],final=false){
    this.samples.clear();
    for(const batch of path.path.batches(points,final)){
      if(!batch.dabs.length)continue;
      // A burst already too large for one initial work packet goes
      // directly into the usual frame-budgeted preview/worker path.
      if(path.direct&&!path.count&&batch.dabs.reduce((n,d)=>n+4*d.r*d.r,0)>initialWetBudget)path.direct=false;
      for(const dab of batch.dabs){
        const index=++path.count;
        let seed:Float64Array|undefined;
        // The carried oil load already seeds each page on re-entry.
        // Its sideways samples are also inside the projected tip.
        const narrow=path.load&&line.stroke.settings.mode==='oil';
        const px=(narrow?dab.extentX:dab.r*1.2)+1,py=(narrow?dab.extentY:dab.r*1.2)+1;
        const left=Math.max(0,Math.floor((dab.x-px)/span)*span);
        const top=Math.max(0,Math.floor((dab.y-py)/span)*span);
        for(let y=top;y<Math.min(this.height,dab.y+py);y+=span)
          for(let x=left;x<Math.min(this.width,dab.x+px);x+=span){
            const b=this.block({x,y,width:Math.min(span,this.width-x),height:Math.min(span,this.height-y)});
            if(this.tips.delete(b)&&b.preview?.path!==path)this.discardPreview(b);
            const last=b.marks.at(-1);
            const previous=last?(last.path===path?last.index:0):b.preview?.path===path?b.preview.last:0;
            const mark:Mark={path,index,dab,line};
            // Store one state per entry into a block, never one per dab.
            // If the immutable base has yet to arrive, keep the existing
            // local approximation until the worker supplies exact pigment.
            if(!b.base)delete path.load;
            if(path.load&&index>1&&previous!==index-1)mark.seed=seed??=path.load.carried.slice();
            b.marks.push(mark);path.blocks.add(b);
            if(b.base&&!path.direct)this.invalidate(b,index===1);
          }
        if(path.load){
          path.load.sampleAt(dab,this.readLoad);
          path.load.advance(dab.take);
        }
      }
      if(path.stream)path.stream.appendBatch(batch);
      else path.pending.push(batch);
    }
    this.samples.clear();
  }
  private retire(line:Line,path:Path,through:number,patches:(Patch&{damage?:Area})[],changed?:Set<Block>){
    path.done=through;
    const affected=new Set<Block>();
    for(const patch of patches){
      const {area,pixels}=patch;
      const x=Math.floor(area.x/span)*span,y=Math.floor(area.y/span)*span;
      const b=this.block({x,y,width:Math.min(span,this.width-x),height:Math.min(span,this.height-y)});
      if(b.rows){
        const extent=patch.damage??area,top=extent.y-y;
        b.rows.top=Math.min(b.rows.top,top);
        b.rows.bottom=Math.max(b.rows.bottom,top+extent.height);
      }
      // Several exact replies can arrive between frames. Accumulate
      // changes since the last displayed exact block. An intervening
      // preview still requires replacing the entire previous coverage.
      this.cover(b,patch.damage??area);
      if(!b.preview?.sent&&b.exact&&(b.exactShown||b.damage))b.damage=union(b.damage,patch.damage??area);
      else delete b.damage;
      b.exactShown=false;
      // Each symmetry pass starts with its own complete seed. Later packets
      // can update that private buffer without mutating the prior pass.
      if(area.width===b.area.width&&area.height===b.area.height)b.exact=pixels;
      else{
        if(!b.exact){
          if(!b.base||line.paths.length!==1)throw Error('筆の描画データが不足しています。');
          b.exact=line.separate?new Uint8ClampedArray(b.base.length):b.base.slice();
        }
        for(let row=0;row<area.height;row++)
          b.exact.set(pixels.subarray(row*area.width*4,(row+1)*area.width*4),
            ((row+area.y-y)*b.area.width+area.x-x)*4);
      }
      changed?.add(b);affected.add(b);
    }
    for(const b of path.blocks){
      const marks=b.marks;
      let prefix=0;
      while(prefix<marks.length){
        const m=marks[prefix]!;
        if(m.path!==path||m.index>through)break;
        prefix++;
      }
      let removed=prefix;
      if(prefix===marks.length||marks[prefix]!.path===path){
        // Per-path indices increase strictly. A later pending mark in
        // this path rules out any more completions in the whole suffix.
        if(!prefix)continue;
        if(prefix===marks.length){marks.length=0;path.blocks.delete(b);}
        else marks.splice(0,prefix);
        b.visible=Math.max(0,(b.visible??0)-prefix);
      }else{
        // Symmetry copies or overlapping lines can be interleaved.
        let visible=0,kept=0,same=false;
        for(let i=prefix;i<marks.length;i++){
          const m=marks[i]!;
          if(m.path===path){
            if(m.index<=through)continue;
            same=true;
          }
          if(i<(b.visible??0))visible++;
          if(kept!==i)marks[kept]=m;
          kept++;
        }
        if(kept===marks.length)continue;
        removed=marks.length-kept;
        marks.length=kept;b.visible=visible;
        if(!same)path.blocks.delete(b);
      }
      // Only a contiguous prefix from this path may be reused.
      if(prefix===removed&&b.preview?.path===path&&b.applied>=removed){
        b.applied-=removed;
        if(b.marks[0]?.path===path){
          affected.delete(b);
          continue;
        }
        if(!b.marks.length&&!line.finished){
          this.tips.add(b);
          if(this.tips.size>4)this.discardPreview(this.tips.values().next().value!);
          // Show the exact result, but keep the uncomposited pigment.
          affected.delete(b);this.invalidate(b);
          continue;
        }
      }
      affected.add(b);
    }
    for(const b of affected){this.discardPreview(b);this.invalidate(b);}
  }
  // When several lines have already ended on the same layer, keep a
  // separate Core revision for each but submit only the newest tile values
  // to the display. A cancelled or empty last line still drains the batch.
  private async deliver(keepLive:boolean){
    if(!this.pending.size)return;
    const tiles=[...this.pending.values()];
    this.pending.clear();
    await this.drawing.restoreDocumentProjection(undefined,undefined,undefined,{
      base:this.projected,surfaceId:this.surfaceId,tiles,keepLive});
    this.projected=this.head;
    this.afterDisplay?.();delete this.afterDisplay;
  }
  // An independent queued contact can finish in the same WetRaster as
  // the worker before its turn to commit. Accept only a whole, unmixed
  // pass which never read (or missed) another page. A changed source,
  // a separate layer or an interrupted replay always needs a fresh pass.
  private adopt(line:Line,path:Path,changed:Set<Block>){
    if(!line.finished||line.separate||line.stroke.reference!=='active'||line.paths.length!==1||path.blocks.size!==1)return false;
    const {mode}=line.stroke.settings;
    if(mode!=='oil'&&mode!=='water'&&mode!=='blur')return false;
    const b=path.blocks.values().next().value!,p=b.preview;
    if(!p?.single||p.path!==path||!p.sent||!p.ink.local()||b.exact||b.applied!==path.count||
      b.marks.length!==path.count||p.last!==path.count||b.visible!==b.applied)return false;
    const damage=this.coverage.get(keyOf(b.area));
    if(!damage)return false;
    this.retire(line,path,Infinity,[{area:b.area,pixels:p.ink.pixels(),damage}],changed);
    this.dirty.delete(b);
    path.pending=[];
    return true;
  }
  private async run(line:Line){
    const {signal,settings,reference}=line.stroke;
    this.check(signal);
    const root=this.doc.root,merged=reference==='merged';
    const layers=merged?captureExportLayers(root):[];
    const tables=new Map<object,Uint8Array>();
    const changed=new Set<Block>();
    if(merged&&[...this.lines][0]===line&&this.layer!==line.stroke.targetLayerId)line.separate=false;
    for(const path of line.paths){
      if(this.adopt(line,path,changed))continue;
      // The source of a symmetry copy includes all earlier copies, but
      // remains immutable during the copy, even after worker page eviction.
      const prior=new Map<Block,Uint8ClampedArray>();
      for(const b of changed)if(b.exact)prior.set(b,b.exact);
      const stream=path.stream=startWetStream(settings,this.width,this.height,line.lock,signal,async area=>{
        // Read-only neighbours stay in the worker's bounded page cache.
        // Never retain a second main-thread copy of the entire halo.
        const b=this.blocks.get(keyOf(area));
        const halo=b?null:this.resolved(area);
        const original=b?(b.base??await b.original):
          halo??await this.drawing.readPaintBlock(this.surfaceId,area);
        this.check(signal);
        const base=(b&&prior.get(b))??(line.separate?null:original);
        const source=merged?await compositeArtworkRegion(layers,area,async id=>
          id===this.surfaceId?original:this.drawing.readPaintBlock(id,area),signal,tables):null;
        this.check(signal);
        if(merged&&!source)throw Error('混色する画像を取得できません。');
        // A synchronous halo is an owned copy of the pinned Core page
        // (or known clear). It can move directly into the worker. A later
        // tip entering that page has the identical seed, so the worker
        // need not send the entire page back on first contact either.
        const owned=halo&&halo.buffer!==this.clear?.buffer?halo:null;
        return {seeded:!!(b?.base||halo)&&line.paths.length===1,
          destination:owned&&base===owned?{area,pixels:owned}:this.destination(area,base,b),
          reference:source?{area,pixels:source}:line.separate?{area,pixels:owned??this.transferCopy(original)}:null,
          selection:b?this.mask(b,line)?.slice()??null:line.selection?cropSelectionMask(line.selection,area).alpha:null};
      },(patches,_points,dabs)=>{
        this.check(signal);
        this.retire(line,path,dabs,patches,changed);
      },path.direct?{
        accepts:through=>{
          if(!path.direct||this.lines.size!==1||path.count!==through)return false;
          // Retiring a crop also needs a UI-side seed if the raster
          // already cached this page as an untouched neighbour.
          for(const block of path.blocks)if(!block.base)return false;
          return true;
        },
        read:area=>{
          const b=this.blocks.get(keyOf(area));
          const pixels=b?b.base:this.resolved(area);
          if(!pixels)return;
          return {seeded:true,destination:{area,pixels},reference:null,
            selection:b?this.mask(b,line):line.selection?cropSelectionMask(line.selection,area).alpha:null};
        },
        borrow:area=>this.blocks.get(keyOf(area))?.exact,
        show:()=>this.flush(),
        handOff:()=>{
          path.direct=false;
          for(const b of path.blocks)if(b.base&&b.marks.length)this.invalidate(b,!path.done);
        }
      }:undefined);
      for(const batch of path.pending)stream.appendBatch(batch);
      path.pending=[];
      if(!line.finished)await line.released;
      await stream.finish();
      this.check(signal);
      this.retire(line,path,Infinity,[]);
    }
    if(!changed.size)return;
    const delta:Delta={previous:[],next:[],blocks:[],changed:[]};
    let blank:Uint8Array|undefined;
    for(const b of changed){
      // Consecutive strokes on this block can use the exact immutable
      // tiles just handed to Core as their before image.
      const previous=!line.separate&&b.baseTiles;
      const before=previous&&previous.every(t=>t.pixels.byteLength===TILE*TILE*4)
        ?previous:line.separate||b.base!.buffer===this.clear?.buffer
          ?wetClearTiles(b.area,blank??=new Uint8Array(TILE*TILE*4)):wetPatchTiles(b.area,b.base!).tiles;
      const {blocks,tiles}=wetPatchTiles(b.area,b.exact!,before);
      if(b.marks.length)b.baseTiles=tiles;
      else delete b.baseTiles;
      const different=tiles.filter((tile,i)=>tile!==before[i]);
      if(!different.length)continue;
      delta.previous.push(...before);delta.next.push(...tiles);delta.blocks.push(...blocks);
      delta.changed!.push(...different.map(tile=>tile.key));
    }
    if(!delta.changed!.length)return;
    this.check(signal);
    const next=[...this.lines][1];
    const batch=this.paper&&!line.separate&&!!next?.finished&&!next.separate&&next.stroke.reference==='active';
    this.flush(batch&&this.pending.size+delta.changed!.length<96);
    this.presenting=true;
    try{
      const {target,shown}=this.commit(this.layer,this.head,delta,line.stroke,line.separate);
      this.head=this.doc.head;
      this.layer=target;
      this.surfaceId=this.doc.root.getLayer(target).surface.descriptor.surfaceId;
      this.afterDisplay=shown;
      const keys=new Set(delta.changed);
      for(const tile of delta.next)if(keys.has(tile.key))this.pending.set(tile.key,tile);
      if(line.separate)this.paper=false;
      if(!batch||this.pending.size>=96)
        await this.deliver(!!next&&!line.separate);
      for(const b of changed){
        // Keep the final precision image on paper during a queued transfer.
        if(this.pending.size&&!b.marks.length)this.drawing.showPaperBlock(b.area,b.exact!);
        b.base=b.exact!;b.original=Promise.resolve(b.base);
      }
      if(line.separate){
        // The new layer is transparent outside the stroke, not a copy of
        // the layer sampled underneath it.
        for(const b of this.blocks.values())if(!changed.has(b)){
          delete b.baseTiles;b.base=this.empty(b.area);b.original=Promise.resolve(b.base);
        }
      }
    }finally{this.presenting=false;}
  }
  begin(stroke:WetStroke,selection:MaskData|null,separate:boolean):LivePen{
    if(this.lines.size>=64)throw Error('筆跡の処理が混み合っています。少し待ってください。');
    const symmetry=this.drawing.paintSymmetry,copies=symmetryCopies(symmetry);
    const paths:Path[]=Array.from({length:copies.length+1},()=>({
      direct:!this.busy&&!separate&&!copies.length&&stroke.reference==='active',
      path:new WetPath(stroke.settings),blocks:new Set(),count:0,done:0,pending:[],
      ...(stroke.settings.mode!=='blur'&&stroke.reference==='active'&&!this.busy?{load:new WetLoad(stroke.settings)}:{}),
    }));
    let release!:()=>void;
    const released=new Promise<void>(resolve=>{release=resolve;});
    const line:Line={stroke,selection,separate,lock:!separate&&!!this.doc.root.getLayer(this.layer).alphaLocked,
      paths,release,released,finished:false};
    this.lines.add(line);
    const abort=()=>{
      release();
      delete this.contact;
      // Even a queued line can already have visible contact marks.
      for(const path of paths)for(const b of path.blocks){
        b.marks=b.marks.filter(m=>m.line!==line);b.visible=0;this.discardPreview(b);
        this.invalidate(b,true);
      }
    };
    stroke.signal.addEventListener('abort',abort,{once:true});
    const work=this.tail.then(async()=>{
      try{await this.run(line);}
      finally{
        const next=[...this.lines][1];
        if(this.pending.size&&(!next?.finished||next.separate||next.stroke.reference!=='active'||stroke.signal.aborted)){
          if(this.doc.head!==this.head)throw Error('描画先が変わりました。');
          await this.deliver(!!next);
        }
      }
    }).catch(error=>{
      if(stroke.signal.aborted)return;
      this.failed=true;throw error;
    }).finally(()=>{
      stroke.signal.removeEventListener('abort',abort);
      this.lines.delete(line);
      if(!this.busy){
        cancelAnimationFrame(this.frame);this.frame=0;
        this.drawing.showPaintTiles(this.surfaceId,[],false,true);
        delete this.contact;this.tips.clear();this.dirty.clear();this.blocks.clear();this.coverage.clear();
      }else{
        const next=this.lines.values().next().value!;
        const sameLayer=!this.failed&&!stroke.signal.aborted&&!line.separate&&!next.separate;
        for(const [key,b] of this.blocks){
          b.mask.delete(line);
          // A queued contact in an untouched block can remain on screen.
          // A mixed preview or one that looked outside the block may have
          // sampled the previous stroke, so it must be rebuilt from Core.
          if(sameLayer&&!b.exact&&b.marks.length&&b.preview?.single&&b.preview.ink.local()&&
            b.marks[0]!.line!==line)continue;
          delete b.exact;this.discardPreview(b);
          // Retire already subtracted the committed marks. The remaining
          // prefix stays visible even while its raw pigment is rebuilt.
          if(!sameLayer||!this.paper)b.visible=0;
          b.marks=b.marks.filter(m=>m.line!==line);
          if(!b.marks.length){this.dirty.delete(b);this.blocks.delete(key);}
          else this.invalidate(b,!sameLayer||!next.finished);
        }
        if(stroke.signal.aborted)this.drawing.showPaintTiles(this.surfaceId,[],false,true);
        // An urgent microtask or the next frame already owns the redraw.
        // Running it here too could consume two time slices before paint.
        if(!this.flushing&&!this.frame)this.flush();
      }
    });
    this.tail=work.catch(()=>{});
    this.drawing.trackPaint(work);
    let closed=false;
    return {
      append:points=>{
        if(closed||stroke.signal.aborted||!points.length)return;
        paths.forEach((path,i)=>{
          const batch=i?points.map(p=>({...p,...symmetryPoint(p,symmetry,copies[i-1]!)})):points;
          this.mark(line,path,batch);
        });
      },
      finish:()=>{
        if(!closed){
          closed=true;line.finished=true;
          // A cancelled stroke has already released its marks. A late
          // pointer-up must not queue an end cap on the next stroke.
          if(!stroke.signal.aborted)for(const path of paths)this.mark(line,path,[],true);
          // Several completed oils can overlap while the first is being
          // committed. Prioritize the last pen position, never a newer dab
          // ahead of an earlier one within its block.
          if(!stroke.signal.aborted&&this.paper&&this.lines.size>1&&[...this.lines].every(l=>
            l.finished&&!l.separate&&l.paths.length===1&&l.stroke.reference==='active'&&l.stroke.settings.mode==='oil')){
            const dab=paths[0]!.pending.at(-1)?.dabs.at(-1);
            if(dab){
              const tip=this.blocks.get(Math.floor(dab.x/span)*span+','+Math.floor(dab.y/span)*span);
              if(tip?.base&&this.dirty.delete(tip)){
                this.contact=tip;
                this.invalidate(tip,true);
              }
            }
          }
          release();
        }
        return work;
      }
    };
  }
}

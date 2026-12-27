import {TILE} from '@illustro/brush-rt';
import type {CoreDocument,LayerId,RevisionId} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import type {Delta,Tile} from '../fill/paintRuns';
import {captureExportLayers,compositeArtworkRegion} from '../export/basicExport';
import {cropSelectionMask,type MaskData} from '../selection/mask';
import {symmetryCopies,symmetryPoint} from '../strokeSymmetry';
import {WetPath,type WetDab,type DabBatch} from './dynamics';
import {wetPatchTiles,wetPreviewTiles} from './edit';
import {WetLoad,WetRaster} from './raster';
import type {Area,Patch,Point} from './paint';
import type {WetStroke} from './panel';
import {startWetStream} from './run';

const span=TILE*2;
const keyOf=(a:Area)=>a.x+','+a.y;
type Path={
  path:WetPath;load?:WetLoad;count:number;done:number;blocks:Set<Block>;
  pending:DabBatch[];stream?:ReturnType<typeof startWetStream>;
};
type Mark={path:Path;index:number;seed?:Float64Array;dab:WetDab;line:Line};
type Line={
  stroke:WetStroke;paths:Path[];release:()=>void;released:Promise<void>;
  selection:MaskData|null;lock:boolean;separate:boolean;finished:boolean;
};
type Block={
  area:Area;baseTiles?:Tile[];original:Promise<Uint8ClampedArray>;base?:Uint8ClampedArray;
  exact?:Uint8ClampedArray;marks:Mark[];quick?:Uint8ClampedArray;
  preview?:{path:Path;last?:number;ink:ReturnType<typeof WetRaster.preview>;sent?:boolean};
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
  private frame=0;
  private flushing=false;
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
  private block(area:Area){
    const key=keyOf(area);
    const b=this.blocks.get(key);
    if(b)return b;
    const resolved=this.doc.readResolvedBlock(this.layer,area.x/span,area.y/span);
    const original=resolved?Promise.resolve(resolved):this.drawing.readPaintBlock(this.surfaceId,area);
    const block:Block={area,original,marks:[],applied:0,mask:new Map()};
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
      b.preview={path,ink:WetRaster.preview(line.stroke.settings,line.lock,b.area,b.quick!,
        b.base!,this.mask(b,line),line.separate,this.neighbour)};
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
      if((r>40||i%16===15)&&performance.now()-start>5)break;
    }
    return true;
  }
  private flush(){
    if(!this.busy||this.failed||!this.dirty.size||(this.presenting&&this.lines.size===1))return;
    const first=this.lines.values().next().value!;
    const start=performance.now(),tiles:Delta['next']=[];
    const ordered=this.advanceSmudge(first,start);
    // Only outstanding dabs are ever replayed after a precision update.
    for(const b of this.dirty){
      this.dirty.delete(b);
      if(!b.base)continue;
      this.samples.clear();
      const base=b.exact??(first.separate?undefined:b.base);
      let pixels=base,damage:Area|undefined;
      if(b.marks.length){
        if(ordered&&!b.applied)continue;
        pixels=b.quick??=base?.slice()??new Uint8ClampedArray(b.base.length);
        if(!ordered)for(;b.applied<b.marks.length;b.applied++){
          const mark=b.marks[b.applied]!,{dab}=mark;
          this.dab(b,mark);
          // Preserve the remaining contact marks for the next frame. The
          // precise worker may have already covered them by then.
          if(b.applied+1<b.marks.length&&(dab.r>40||b.applied%16===15)&&performance.now()-start>5){
            b.applied++;this.invalidate(b);break;
          }
        }
        // Never replace a later visible tip with a partially replayed prefix.
        if(b.applied<(b.visible??0))break;
        b.visible=b.applied;
        if(b.preview){
          // A different path, cancelled input or precision replacement must
          // seed a full block again before we can send isolated tile updates.
          if(b.preview.sent){
            const changed=b.preview.ink.damage();
            if(!changed)continue;
            damage=changed;
          }
          pixels=b.preview.ink.pixels();
          b.preview.sent=true;
        }
      }else if(b.preview)b.preview.sent=false;
      pixels??=new Uint8ClampedArray(b.base.length);
      if(!this.paper||first.separate||!this.drawing.showPaperBlock(b.area,pixels,damage))
        tiles.push(...wetPreviewTiles(b.area,pixels,damage));
      if(performance.now()-start>5&&this.dirty.size){
        this.invalidate(this.dirty.values().next().value!);break;
      }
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
      for(const dab of batch.dabs){
        const index=++path.count;
        let seed:Float64Array|undefined;
        const pad=dab.r*1.2+1;
        const left=Math.max(0,Math.floor((dab.x-pad)/span)*span);
        const top=Math.max(0,Math.floor((dab.y-pad)/span)*span);
        for(let y=top;y<Math.min(this.height,dab.y+pad);y+=span)
          for(let x=left;x<Math.min(this.width,dab.x+pad);x+=span){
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
            if(b.base)this.invalidate(b,index===1);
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
  // Only accept the same layer, same selection and the entire initial
  // packet. A missing neighbour, symmetry pass, or incomplete preview
  // continues down the normal worker path.
  private firstContact(line:Line,path:Path,dabs:readonly WetDab[]){
    if(this.lines.size!==1||line.paths.length!==1||line.separate||line.stroke.reference!=='active'||
      path.blocks.size!==1||path.done||path.count!==dabs.length)return null;
    const block=path.blocks.values().next().value!;
    const {preview,area}=block;
    if(!block.base||block.exact||!preview?.sent||preview.path!==path||
      preview.last!==dabs.length||block.applied!==dabs.length)return null;
    for(const dab of dabs){
      const pad=dab.r*1.2+dab.halo+1;
      if(dab.x-pad<area.x||dab.y-pad<area.y||dab.x+pad>area.x+area.width||dab.y+pad>area.y+area.height)return null;
    }
    return preview.ink.checkpoint(line.finished);
  }
  private retire(line:Line,path:Path,through:number,patches:Patch[],changed?:Set<Block>){
    path.done=through;
    const affected=new Set<Block>();
    for(const patch of patches){
      const {area,pixels}=patch;
      const x=Math.floor(area.x/span)*span,y=Math.floor(area.y/span)*span;
      const b=this.block({x,y,width:Math.min(span,this.width-x),height:Math.min(span,this.height-y)});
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
      if(!b.marks.some(m=>m.path===path&&m.index<=through))continue;
      const old=b.marks;
      let visible=0;
      b.marks=old.filter((m,i)=>{
        if(m.path===path&&m.index<=through)return false;
        if(i<(b.visible??0))visible++;
        return true;
      });
      b.visible=visible;
      const removed=old.length-b.marks.length;
      if(!b.marks.some(m=>m.path===path))path.blocks.delete(b);
      // Only a contiguous prefix from this path may be reused.
      if(b.preview?.path===path&&b.applied>=removed&&
        old.slice(0,removed).every(m=>m.path===path&&m.index<=through)){
        b.applied-=removed;
        if(b.marks[0]?.path===path){
          affected.delete(b);
          continue;
        }
        if(!b.marks.length&&!old[0]!.line.finished){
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
  private async run(line:Line){
    const {signal,settings,reference}=line.stroke;
    this.check(signal);
    const root=this.doc.root,merged=reference==='merged';
    const layers=merged?captureExportLayers(root):[];
    const tables=new Map<object,Uint8Array>();
    const changed=new Set<Block>();
    if(merged&&[...this.lines][0]===line&&this.layer!==line.stroke.targetLayerId)line.separate=false;
    for(const path of line.paths){
      // The source of a symmetry copy includes all earlier copies, but
      // remains immutable during the copy, even after worker page eviction.
      const prior=new Map<Block,Uint8ClampedArray>();
      for(const b of changed)if(b.exact)prior.set(b,b.exact);
      const stream=path.stream=startWetStream(settings,this.width,this.height,line.lock,signal,async area=>{
        // Read-only neighbours stay in the worker's bounded page cache.
        // Never retain a second main-thread copy of the entire halo.
        const b=this.blocks.get(keyOf(area));
        const original=b?(b.base??await b.original):
          this.doc.readResolvedBlock(this.layer,area.x/span,area.y/span)??await this.drawing.readPaintBlock(this.surfaceId,area);
        this.check(signal);
        const base=(b&&prior.get(b))??(line.separate?null:original);
        const source=merged?await compositeArtworkRegion(layers,area,async id=>
          id===this.surfaceId?original:this.drawing.readPaintBlock(id,area),signal,tables):line.separate?original.slice():null;
        this.check(signal);
        if(merged&&!source)throw Error('混色する画像を取得できません。');
        // We already hold this page on the UI thread. Only the first pass
        // can borrow it. Further symmetry passes must preserve their prior.
        return {seeded:!!b?.base&&line.paths.length===1,
          destination:{area,pixels:base?.slice()??new Uint8ClampedArray(original.length)},reference:source?{area,pixels:source}:null,
          selection:b?this.mask(b,line)?.slice()??null:line.selection?cropSelectionMask(line.selection,area).alpha:null};
      },(patches,_points,dabs)=>{
        this.check(signal);
        this.retire(line,path,dabs,patches,changed);
      },dabs=>this.firstContact(line,path,dabs));
      for(const batch of path.pending)stream.appendBatch(batch);
      path.pending=[];
      await line.released;
      await stream.finish();
      this.check(signal);
      this.retire(line,path,Infinity,[]);
    }
    if(!changed.size)return;
    const delta:Delta={previous:[],next:[],blocks:[],changed:[]};
    for(const b of changed){
      // Consecutive strokes on this block can use the exact immutable
      // tiles just handed to Core as their before image.
      const previous=!line.separate&&b.baseTiles;
      const before=previous&&previous.every(t=>t.pixels.byteLength===TILE*TILE*4)
        ?previous:wetPatchTiles(b.area,line.separate?new Uint8ClampedArray(b.base!.length):b.base!).tiles;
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
    this.flush();
    this.presenting=true;
    try{
      const {target,shown}=this.commit(this.layer,this.head,delta,line.stroke,line.separate);
      this.head=this.doc.head;
      this.layer=target;
      this.surfaceId=this.doc.root.getLayer(target).surface.descriptor.surfaceId;
      this.afterDisplay=shown;
      const keys=new Set(delta.changed);
      for(const tile of delta.next)if(keys.has(tile.key))this.pending.set(tile.key,tile);
      const next=[...this.lines][1];
      if(line.separate)this.paper=false;
      if(!this.paper||!next?.finished||next.separate||next.stroke.reference!=='active'||this.pending.size>=96)
        await this.deliver(!!next&&!line.separate);
      for(const b of changed){
        // Keep the final precision image on paper during a queued transfer.
        if(this.pending.size&&!b.marks.length)this.drawing.showPaperBlock(b.area,b.exact!);
        b.base=b.exact!;b.original=Promise.resolve(b.base);delete b.exact;
      }
      if(line.separate){
        // The new layer is transparent outside the stroke, not a copy of
        // the layer sampled underneath it.
        for(const b of this.blocks.values())if(!changed.has(b)){
          delete b.baseTiles;b.base=new Uint8ClampedArray(b.area.width*b.area.height*4);b.original=Promise.resolve(b.base);
        }
      }
    }finally{this.presenting=false;}
  }
  begin(stroke:WetStroke,selection:MaskData|null,separate:boolean):LivePen{
    if(this.lines.size>=64)throw Error('筆跡の処理が混み合っています。少し待ってください。');
    const symmetry=this.drawing.paintSymmetry,copies=symmetryCopies(symmetry);
    const paths:Path[]=Array.from({length:copies.length+1},()=>({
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
        this.tips.clear();this.dirty.clear();this.blocks.clear();
      }else{
        for(const [key,b] of this.blocks){
          delete b.exact;this.discardPreview(b);b.visible=0;b.mask.delete(line);
          b.marks=b.marks.filter(m=>m.line!==line);
          if(!b.marks.length){this.dirty.delete(b);this.blocks.delete(key);}
          else this.invalidate(b,true);
        }
        if(stroke.signal.aborted)this.drawing.showPaintTiles(this.surfaceId,[],false,true);
        this.flush();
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
          for(const path of paths)this.mark(line,path,[],true);
          release();
        }
        return work;
      }
    };
  }
}

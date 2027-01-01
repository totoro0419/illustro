import {CanonicalBuilder,cpuReference,TILE,type DerivedHistoryStep,type FoundationPreset,type Sample,type StrokeContext,type StrokeRecord} from '@illustro/brush-rt';
import {CANONICAL_TILE_SIZE,type LayerBlend,type LayerMask} from '@illustro/core';
import {compositeArtworkRegion,type FrozenExport} from './export/basicExport';
import type {MaskData} from './selection/mask';
import type {ProjectionCache} from './persistence/projectionCache';
import {CpuTilePresentation} from './cpuTilePresentation';
import {strokeTilesForCanvas} from './strokeCommit';

type Tile=Readonly<{surfaceKey:string;key:string;x:number;y:number;pixels:Uint8Array<ArrayBuffer>}>;
type TileChange={id:string;before:Tile|undefined;after:Tile};
const MAX_CHANGES=8*1024*1024/(2*TILE*TILE*4);
const transparent=new Uint8Array(TILE*TILE*4);
type Request=Readonly<{surfaceId:string;key:string}>;
type Style=Readonly<{surfaceKey:string;visible:boolean;opacity:number;clipKey?:string;white?:boolean;
  blend?:LayerBlend;mask?:LayerMask;isolation?:readonly string[]}>;
type Entry=Readonly<{record:StrokeRecord;surfaceKey:string;keys:readonly string[];cached?:boolean}>;
const keyOf=(surfaceKey:string,key:string)=>surfaceKey+'\0'+key;
const chunk=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

/** Retains canonical tiles and uses Canvas2D for devices without a GPU renderer. */
export class CpuDrawingHost{
  readonly info={backend:'canvas2d',alpha:true,premultipliedAlpha:false,artworkAlpha:true};
  readonly errors:string[]=[];
  readonly completions:unknown[]=[];
  readonly document={count:0,jobs:[]};
  readonly session=new CpuStrokeSession(this);
  readonly backend={
    tiles:new Map<string,Tile>(),viewTransform:null as Float32Array|null,
    readTiles:async (requests:readonly Request[])=>{
      await this.work;
      return requests.map(request=>({...request,
        pixels:this.backend.tiles.get(keyOf(request.surfaceId,request.key))?.pixels.slice()??new Uint8Array(TILE*TILE*4)}));
    },
  };
  onPresentation:(()=>void)|null=null;

  private disposed=false;
  private frameId=0;
  private restoring=false;
  private work=Promise.resolve();
  // Published tiles are immutable. A small window of references accelerates
  // navigation without owning or truncating any part of Core history.
  private patches=new Map<StrokeRecord,{surface:string;changes:TileChange[]}>();
  private patchSize=0;
  private waiting=new Map<number,Promise<void>>();
  private layers:FrozenExport['layers']=[];
  private completed=new CpuTilePresentation();
  private dirty=new Set<string>();
  private readonly target:HTMLCanvasElement;
  private readonly context:CanvasRenderingContext2D;
  private readonly bitmap:ImageBitmapRenderingContext|null;
  private readonly viewTables=new Map<object,Uint8Array>();

  constructor(private canvas:HTMLCanvasElement,readonly width:number,readonly height:number,private startup=false){
    this.bitmap=startup?null:canvas.getContext('bitmaprenderer');
    this.target=this.bitmap?document.createElement('canvas'):canvas;
    const context=this.target.getContext('2d',{willReadFrequently:startup});
    if(!context)throw Error('この端末で基本の2Dキャンバスを開けません。');
    this.context=context;
  }

  private schedule(){
    if(!this.frameId&&!this.disposed&&!this.restoring)this.frameId=requestAnimationFrame(()=>{
      this.frameId=0;
      void this.present().catch(error=>this.errors.push(String(error)));
    });
  }
  setViewTransform(view:Float32Array){this.backend.viewTransform=view;this.schedule();}
  setSurfaceStack(_keys:readonly string[]){}
  setSurfaceStyles(styles:readonly Style[]){
    this.layers=styles.map(({surfaceKey,clipKey,white,...rest})=>({
      ...rest,surfaceId:surfaceKey,...(clipKey?{clipSurfaceId:clipKey}:{}),...(white?{baseColor:'white' as const}:{}),
    }));
    this.viewTables.clear();
    for(const tile of this.backend.tiles.values())this.dirty.add(tile.key);
    this.schedule();
  }
  private livePaint=new Map<string,Uint8Array>();
  private paintAbove:string|null=null;
  paintTiles(surfaceId:string,tiles:readonly {key:string;pixels:Uint8Array}[],above:boolean,clear:boolean){
    if(clear){
      for(const id of this.livePaint.keys())this.dirty.add(id.split('\0')[1]!);
      this.livePaint.clear();
    }
    this.paintAbove=above?surfaceId:null;
    for(const {key,pixels} of tiles){
      this.livePaint.set(keyOf(surfaceId,key),pixels);this.dirty.add(key);
    }
    this.schedule();
  }
  private presentSerial=0;
  private async present(){
    const view=this.backend.viewTransform;
    if(!view||this.disposed)return;
    const serial=++this.presentSerial;
    this.session.updatePreview(this.dirty);
    for(const key of [...this.dirty]){
      const preview=this.session.previewLayers(key);
      let tile:Uint8ClampedArray<ArrayBuffer>;
      if(preview){
        const [tx=0,ty=0]=key.split(',').map(Number);
        const result=await compositeArtworkRegion(this.layers,{x:tx*TILE,y:ty*TILE,width:TILE,height:TILE},async id=>
          preview.get(id)??this.backend.tiles.get(keyOf(id,key))?.pixels??transparent,undefined,this.viewTables);
        if(!result)throw Error('描画中の区画を合成できません。');
        tile=result;
      }else tile=await this.composite(key,true);
      if(serial!==this.presentSerial||this.disposed)return;
      this.dirty.delete(key);
      this.completed.update(key,new ImageData(tile,TILE,TILE));
      if(this.dirty.size>24&&this.dirty.size%12===0)await chunk();
    }
    if(this.disposed||serial!==this.presentSerial)return;
    const [width,height,cssWidth,cssHeight,docWidth,docHeight,zoom,rotation,panX,panY,flipX,flipY,repeat,nearest]=view as unknown as
      [number,number,number,number,number,number,number,number,number,number,number,number,number,number];
    const ctx=this.context,sx=width/cssWidth,sy=height/cssHeight;
    if(this.target.width!==width)this.target.width=width;
    if(this.target.height!==height)this.target.height=height;
    ctx.setTransform(sx,0,0,sy,0,0);ctx.clearRect(0,0,cssWidth,cssHeight);
    ctx.translate(cssWidth/2+panX,cssHeight/2+panY);ctx.rotate(rotation);
    ctx.scale(zoom*flipX,zoom*flipY);ctx.translate(-docWidth/2,-docHeight/2);
    ctx.imageSmoothingEnabled=!nearest;
    const radius=repeat?Math.min(repeat-1,4):0;
    const paper=this.layers.find(layer=>layer.baseColor&&layer.visible);
    this.completed.draw(ctx,docWidth,docHeight,radius,paper?.opacity??0);
    if(this.startup){
      // Match the ordinary paper shown beneath transparent pixels.
      ctx.save();ctx.globalCompositeOperation='destination-over';ctx.fillStyle='white';
      ctx.fillRect(-radius*docWidth,-radius*docHeight,(2*radius+1)*docWidth,(2*radius+1)*docHeight);
      ctx.restore();
    }
    if(this.bitmap){
      const image=await createImageBitmap(this.target);
      if(serial!==this.presentSerial||this.disposed){image.close();return;}
      if(this.canvas.width!==width)this.canvas.width=width;
      if(this.canvas.height!==height)this.canvas.height=height;
      this.bitmap.transferFromImageBitmap(image);
    }
    this.onPresentation?.();
  }

  private async composite(key:string,includeWhite:boolean){
    const [tx,ty]=key.split(',').map(Number);
    const above=includeWhite?this.paintAbove:null;
    const layers=above?this.layers.flatMap(layer=>layer.surfaceId===above
      ?[layer,{surfaceId:'@paint',visible:true,opacity:1,isolation:layer.isolation??[]}]:[layer]):this.layers;
    const result=await compositeArtworkRegion(includeWhite?layers:layers.filter(layer=>!layer.baseColor),
      {x:tx!*TILE,y:ty!*TILE,width:TILE,height:TILE},async id=>
        (includeWhite&&(!above||id==='@paint')?this.livePaint.get(keyOf(above??id,key)):undefined)??
        this.backend.tiles.get(keyOf(id,key))?.pixels??transparent,undefined,this.viewTables);
    if(!result)throw Error('合成に必要な画素がありません。');
    return result;
  }
  private write(surfaceKey:string,key:string,pixels:Uint8Array<ArrayBuffer>){
    const [tx,ty]=key.split(',').map(Number);
    this.backend.tiles.set(keyOf(surfaceKey,key),{surfaceKey,key,x:tx!*TILE,y:ty!*TILE,pixels});
    this.dirty.add(key);
  }
  async paint(record:StrokeRecord,surfaceKey:string,keys?:readonly string[]){
    const changes:TileChange[]=[];
    const allowed=keys?new Set(keys):null,hints=await strokeTilesForCanvas(record,this.width,this.height);
    let started=performance.now();
    for(const {tileX,tileY,bounds,commandIndices} of hints){
      if(this.restoring&&performance.now()-started>=12){
        await chunk();started=performance.now();
      }
      if(this.disposed)throw Error('描画を中止しました。');
      const x=tileX*CANONICAL_TILE_SIZE,y=tileY*CANONICAL_TILE_SIZE;
      const left=Math.floor((x+bounds.x0)/TILE),right=Math.min(Math.ceil(this.width/TILE)-1,Math.floor((x+bounds.x1-1)/TILE));
      const top=Math.floor((y+bounds.y0)/TILE),bottom=Math.min(Math.ceil(this.height/TILE)-1,Math.floor((y+bounds.y1-1)/TILE));
      const commands=commandIndices!.map(index=>record.commands[index]!);
      for(let ty=top;ty<=bottom;ty++)for(let tx=left;tx<=right;tx++){
        const key=tx+','+ty;
        if(allowed&&!allowed.has(key))continue;
        const id=keyOf(surfaceKey,key),before=this.backend.tiles.get(id);
        const source=before?.pixels??transparent;
        const base=new Uint8ClampedArray(source.buffer,source.byteOffset,source.length);
        // cpuReference copies its base. Take ownership of its independent result.
        const pixels=cpuReference({...record,commands},TILE,TILE,base,undefined,tx*TILE,ty*TILE);
        this.write(surfaceKey,key,new Uint8Array(pixels.buffer as ArrayBuffer,pixels.byteOffset,pixels.length));
        if(changes.length<=MAX_CHANGES)changes.push({id,before,after:this.backend.tiles.get(id)!});
      }
    }
    if(!changes.length||changes.length>MAX_CHANGES)return;
    this.patchSize-=this.patches.get(record)?.changes.length??0;
    this.patches.set(record,{surface:surfaceKey,changes});
    this.patchSize+=changes.length;
    while(this.patchSize>MAX_CHANGES){
      const oldest=this.patches.keys().next().value!;
      this.patchSize-=this.patches.get(oldest)!.changes.length;
      this.patches.delete(oldest);
    }
  }
  async navigate(steps:readonly DerivedHistoryStep[]){
    if(!steps.length)return;
    await this.work;
    // Prove the whole chain before updating even one tile. A miss takes the
    // existing authoritative replay path, including after a work replacement.
    const next=new Map<string,Tile|undefined>();
    for(const step of steps){
      const patch=this.patches.get(step.record),undo=step.direction==='undo';
      if(!patch||patch.surface!==step.surfaceKey)throw Error('Raster baseline restore required');
      for(const {id,before,after} of patch.changes){
        const current=next.has(id)?next.get(id):this.backend.tiles.get(id);
        if(current!==(undo?after:before))throw Error('Raster baseline restore required');
        next.set(id,undo?before:after);
      }
    }
    for(const [id,tile] of next){
      const current=this.backend.tiles.get(id);
      if(current===tile)continue;
      this.dirty.add((tile??current)!.key);
      if(tile)this.backend.tiles.set(id,tile);else this.backend.tiles.delete(id);
    }
    cancelAnimationFrame(this.frameId);this.frameId=0;
    await this.present();
  }
  enqueue(id:number,action:()=>Promise<void>){
    const job=this.work.then(async()=>{if(!this.disposed)await action();});
    this.work=job.catch(error=>{this.errors.push(String(error));});
    this.waiting.set(id,job);
    void job.finally(()=>this.schedule()).catch(()=>{});
  }
  async waitStroke(ids:readonly number[]){
    try{await Promise.all(ids.map(id=>this.waiting.get(id)));}
    finally{for(const id of ids)this.waiting.delete(id);}
    return {superseded:this.disposed};
  }
  async restore(entries:readonly Entry[],cache?:ProjectionCache,patch?:{surfaceId:string;keepLive?:boolean;tiles:readonly {key:string;pixels:Uint8Array}[]},ownSeed=false){
    await this.work;
    // The preview is removed as soon as restore resolves. Never publish a
    // partially replayed layer, or release it before the bitmap is installed.
    this.restoring=true;this.presentSerial++;
    cancelAnimationFrame(this.frameId);this.frameId=0;
    try{
      await this.rebuild(entries,cache,patch,ownSeed);
      await this.present();
    }finally{this.restoring=false;}
  }
  private async rebuild(entries:readonly Entry[],cache:ProjectionCache|undefined,patch:Parameters<CpuDrawingHost['restore']>[2],ownSeed:boolean){
    this.patches.clear();this.patchSize=0;
    if(!patch?.keepLive)this.paintTiles('',[],false,true);
    if(patch){
      for(const tile of patch.tiles)this.write(patch.surfaceId,tile.key,new Uint8Array(tile.pixels));
      return;
    }
    this.backend.tiles.clear();this.completed.clear();this.dirty.clear();
    for(const layer of cache?.layers??[]){
      // Fresh recovery tiles have a sole owner. Incoming edits publish new
      // arrays, so one set of decoded pixels is sufficient even for Undo.
      if('tiles' in layer)for(const {key,pixels} of layer.tiles)this.write(layer.surfaceId,key,
        ownSeed&&pixels.buffer instanceof ArrayBuffer
          ?new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength):new Uint8Array(pixels));
      else for(let y=0;y<this.height;y+=TILE)for(let x=0;x<this.width;x+=TILE){
        const w=Math.min(TILE,this.width-x),h=Math.min(TILE,this.height-y),pixels=new Uint8Array(TILE*TILE*4);
        for(let row=0;row<h;row++){
          const start=((y+row)*this.width+x)*4;
          pixels.set(layer.pixels.subarray(start,start+w*4),row*TILE*4);
        }
        if(pixels.some(Boolean))this.write(layer.surfaceId,(x/TILE)+','+(y/TILE),pixels);
      }
    }
    let started=performance.now();
    for(const entry of entries){
      if(this.disposed)throw Error('描画を中止しました。');
      if(!entry.cached)await this.paint(entry.record,entry.surfaceKey,entry.keys);
      if(performance.now()-started>=12){
        await chunk();started=performance.now();
      }
    }
  }

  async drain(){await this.work;}
  async inspect(){await this.work;}
  async read(surfaceKey='default'){return this.readPixelArea(0,0,this.width,this.height,surfaceKey);}
  async readPixel(x:number,y:number,surfaceKey:string|null){return [...await this.readPixelArea(x,y,1,1,surfaceKey)];}
  async readPixelArea(x:number,y:number,width:number,height:number,surfaceKey:string|null){
    await this.work;
    const result=new Uint8Array(width*height*4);
    for(let ty=Math.floor(y/TILE);ty<=Math.floor((y+height-1)/TILE);ty++){
      for(let tx=Math.floor(x/TILE);tx<=Math.floor((x+width-1)/TILE);tx++){
        const key=tx+','+ty,ox=tx*TILE,oy=ty*TILE;
        const tile=surfaceKey?this.backend.tiles.get(keyOf(surfaceKey,key))?.pixels:await this.composite(key,false);
        if(!tile)continue;
        const left=Math.max(x,ox),top=Math.max(y,oy),right=Math.min(x+width,ox+TILE),bottom=Math.min(y+height,oy+TILE);
        for(let row=top;row<bottom;row++){
          const start=((row-oy)*TILE+left-ox)*4;
          result.set(tile.subarray(start,start+(right-left)*4),((row-y)*width+left-x)*4);
        }
      }
    }
    return result;
  }
  async call(name:string,params:{surfaceKey?:string;white?:boolean;layers?:readonly {id:string;surfaceKey:string}[];x?:number;y?:number}){
    if(name==='restore'){await this.restore([]);return;}
    if(name==='layerHits'){
      const hits:string[]=[];
      for(const layer of params.layers??[])if((await this.readPixel(params.x!,params.y!,layer.surfaceKey))[3])hits.push(layer.id);
      return hits;
    }
    return null;
  }
  update(){}
  refreshPreview(keys?:Iterable<string>){
    if(keys)for(const key of keys)this.dirty.add(key);
    this.schedule();
  }
  hideStrokePreview(id:number){this.session.hide(id);}
  restoreStrokePreview(_id:number){}
  setSeamlessPreview(_value:boolean){}
  clearSeamlessPreviews(_id:number){}
  beginViewportNavigation(){}
  endViewportNavigation(){}
  async prepareHistory(){await this.work;}
  resumeHistory(){}
  setPerformanceEnabled(_value:boolean){}
  performanceSummary(){return {execution:'canvas2d-basic'};}
  destroy(){
    this.disposed=true;cancelAnimationFrame(this.frameId);
    this.patches.clear();this.patchSize=0;
    if(this.startup)this.canvas.remove();
    this.backend.tiles.clear();this.completed.clear();this.viewTables.clear();
  }
}

type PreviewTile=(base:Uint8ClampedArray,mask?:Uint8Array)=>Uint8ClampedArray;
type CpuPreview={
  id:number;surfaceKey:string;builder:CanonicalBuilder;mask:MaskData|null;
  tiles:Map<string,PreviewTile>;changed:boolean;finalized?:Float64Array[];
};
class CpuStrokeSession{
  readonly errors:string[]=[];
  readonly recordIds=new WeakMap<StrokeRecord,number>();
  readonly browserPredictions=0;
  readonly pendingRawCount=0;
  rawAccepted=0;
  id=0;
  private active:CpuPreview|null=null;
  private previews=new Map<number,CpuPreview>();
  constructor(readonly renderer:CpuDrawingHost){}
  begin(preset:FoundationPreset,fast=0,context:StrokeContext={},surfaceKey='default',showPreview=true,mask:MaskData|null=null){
    const id=++this.id;
    this.active={id,builder:new CanonicalBuilder(preset,[0x12345678,id],fast,context),surfaceKey,mask,tiles:new Map(),changed:false};
    if(showPreview)this.previews.set(id,this.active);
    return id;
  }
  accept(sample:Sample){
    if(!this.active||sample.t<(this.active.builder.raw.at(-1)?.t??-Infinity))return;
    this.active.builder.accept(sample);this.active.changed=true;this.rawAccepted++;this.renderer.refreshPreview();
  }
  async end(release:Sample|null){
    const active=this.active;if(!active)return null;
    this.active=null;
    try{
      if(release)active.builder.release(release);
      active.finalized=active.builder.finish();active.changed=true;
      const record=active.builder.record();this.recordIds.set(record,active.id);
      this.renderer.refreshPreview();return record;
    }catch(error){this.hide(active.id);throw error;}
  }
  hide(id:number){
    if(this.active?.id===id)this.active=null;
    const preview=this.previews.get(id);
    if(preview){this.previews.delete(id);this.renderer.refreshPreview(preview.tiles.keys());}
  }
  async cancel(){if(this.active)this.hide(this.active.id);}
  predictions(_samples:readonly Sample[]){}
  frame(_now:number){return false;}
  commitRecord(record:StrokeRecord,additional:readonly StrokeRecord[],surfaceKey:string){
    const id=this.recordIds.get(record)??++this.id;
    this.renderer.enqueue(id,async()=>{
      try{for(const stroke of [record,...additional])await this.renderer.paint(stroke,surfaceKey);}
      finally{this.hide(id);}
    });
    return [id];
  }
  commitUndoneRecord(record:StrokeRecord,_additional:readonly StrokeRecord[],_surfaceKey:string){this.forgetStaged(record);}
  forgetStaged(record:StrokeRecord){const id=this.recordIds.get(record);if(id!==undefined)this.hide(id);}
  async discardUncommitted(record:StrokeRecord){this.forgetStaged(record);}
  discardRedo(){}
  setSurfaceStack(_keys:readonly string[]){}
  navigateDerived(steps:readonly DerivedHistoryStep[]){return this.renderer.navigate(steps);}
  async restore(entries:readonly Entry[],cache?:ProjectionCache,_geometry?:boolean,patch?:Parameters<CpuDrawingHost['restore']>[2],
    _verifiedKey?:string|null,ownSeed=false){return this.renderer.restore(entries,cache,patch,ownSeed);}
  updatePreview(dirty:Set<string>){
    for(const preview of this.previews.values()){
      if(!preview.changed)continue;
      const updates=preview.builder.previewTiles(this.renderer.width,this.renderer.height,preview.finalized);
      for(const [key,render] of updates){
        if(render)preview.tiles.set(key,render);else preview.tiles.delete(key);
        dirty.add(key);
      }
      preview.changed=false;
    }
  }
  // Recompose only the tiles receiving input. The ordinary layer stack
  // still supplies clipping, opacity, masks and the layer's blend mode.
  previewLayers(key:string){
    let layers:Map<string,Uint8Array>|undefined;
    for(const preview of this.previews.values()){
      const render=preview.tiles.get(key);if(!render)continue;
      const {surfaceKey,mask}=preview;
      let selection:Uint8Array|undefined;
      if(mask){
        const [tx=0,ty=0]=key.split(',').map(Number),x=tx*TILE,y=ty*TILE;
        const width=Math.min(TILE,mask.width-x),height=Math.min(TILE,mask.height-y);
        selection=new Uint8Array(TILE*TILE);
        for(let row=0;row<height;row++){
          const offset=(y+row)*mask.width+x;
          selection.set(mask.alpha.subarray(offset,offset+width),row*TILE);
        }
        if(!selection.some(Boolean))continue;
      }
      const current=layers?.get(surfaceKey)??this.renderer.backend.tiles.get(keyOf(surfaceKey,key))?.pixels;
      const base=current?new Uint8ClampedArray(current.buffer,current.byteOffset,current.byteLength):new Uint8ClampedArray(TILE*TILE*4);
      const pixels=render(base,selection);
      (layers??=new Map()).set(surfaceKey,new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength));
    }
    return layers;
  }
  destroy(){this.renderer.destroy();}
}

import {cpuReference,TILE,type StrokeRecord} from '@illustro/brush-rt';
import type {CoreDocument} from '@illustro/core';
import {indexStrokeCommands} from '../commandTiles';
import {captureExport,captureExportLayers,compositeArtworkRegion,encodePng,type FrozenExport} from '../export/basicExport';
import {createTiledPreviewAccumulator} from '../export/tiledPreview';
import type {PreviewSources} from './persistence.worker';
import type {WorkEntry} from './workLibrary';

type Layers=FrozenExport['layers'];
type Source={
  layers:Layers;
  read:(surfaceId:string,tx:number,ty:number)=>Promise<Uint8Array|Uint8ClampedArray>;
};

// Older catalogs only had opacity and visibility. Never guess the missing
// mask, clipping or blend state from that reduced stack.
export function savedStack(root:Awaited<ReturnType<PreviewSources['metadata']>>):Layers{
  const byId=new Map(root.layers.map(layer=>[layer.id,layer]));
  const groups=(id:string)=>root.layerGroups?.filter(group=>group.members.some(member=>member===id))??[];
  return root.rootLayerIds.map((id,i)=>{
    const layer=byId.get(id);
    if(!layer)throw Error('Missing saved preview layer');
    const membership=groups(id),source=layer.clipSourceId;
    const clip=source&&root.rootLayerIds.indexOf(source)<i&&
      groups(source).at(-1)?.id===membership.at(-1)?.id?byId.get(source):null;
    const isolation=membership.filter(group=>group.compositing==='isolated').map(group=>group.id);
    return {surfaceId:layer.surface.descriptor.surfaceId,opacity:layer.opacity,
      visible:layer.visible&&membership.every(group=>group.visible),
      ...(clip?{clipSurfaceId:clip.surface.descriptor.surfaceId}:{}),
      ...(layer.baseColor?{baseColor:layer.baseColor}:{}),
      ...(layer.blend?{blend:layer.blend}:{}),
      ...(layer.vectorMask?.enabled?{mask:layer.vectorMask}:{}),
      ...(isolation.length?{isolation}:{})};
  });
}

async function checkpoint(entry:WorkEntry,sources:PreviewSources):Promise<Source|null>{
  const image=await sources.projection();
  if(!image)return null;
  const layers=entry.previewLayers?.every(layer=>layer.simpleStack)?entry.previewLayers:savedStack(await sources.metadata());
  const ids=new Set(layers.map(layer=>layer.surfaceId));
  if(ids.size!==layers.length||ids.size!==image.surfaceIds.length||!image.surfaceIds.every(id=>ids.has(id)))
    throw Error('Saved layer list changed');
  return {layers,read:image.read};
}

// Last resort for a missing, incomplete or corrupt display cache. Use the
// editor's replay plan and sparse 128px readers, never a full RGBA per layer.
function journalSource(document:CoreDocument):Source{
  const {root}=document,{width,height}=root;
  const hasBrush=document.rasterReplayPlan().operations.some(op=>op.kind==='brush.stroke');
  const frozen=hasBrush?captureExport(document):null;
  const layers=frozen?.layers??captureExportLayers(root);
  const reads=new Map(root.rootLayerIds.map(id=>[String(root.getLayer(id).surface.descriptor.surfaceId),document.baseTileReader(id)]));
  const budget={left:262144};
  const strokes=new Map<string,StrokeRecord[]>();
  for(const {surfaceId,record,keys} of frozen?.strokes??[]){
    const indexed=indexStrokeCommands(record,width,height,budget);
    if(!indexed)throw Error('Preview command budget exceeded');
    const allowed=keys?new Set(keys):null;
    for(const [key,commands] of indexed){
      if(allowed&&!allowed.has(key))continue;
      const slot=surfaceId+':'+key;
      const list=strokes.get(slot)??[];
      list.push({...record,commands});
      strokes.set(slot,list);
    }
  }
  return {layers,async read(surfaceId,x,y){
    const read=reads.get(surfaceId);
    if(!read)throw Error('Missing layer for preview replay');
    const base=new Uint8Array(TILE*TILE*4);
    read(x,y,base);
    let tile:Uint8ClampedArray=new Uint8ClampedArray(base.buffer);
    for(const record of strokes.get(surfaceId+':'+x+','+y)??[])
      tile=cpuReference(record,TILE,TILE,tile,undefined,x*TILE,y*TILE);
    return tile;
  }};
}

// Composite at original resolution first. Each pixel contributes its exact
// area to the same output grid, even across non-integral tile boundaries.
async function* compose(entry:WorkEntry,{layers,read}:Source):AsyncGenerator<void,Blob>{
  const {width,height}=entry;
  if(!layers.length||layers.length>1024)throw Error('Invalid preview stack');
  const ratio=Math.min(1,1024/Math.max(width,height)),w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
  const target=createTiledPreviewAccumulator(width,height,w,h);
  const tables=new Map<object,Uint8Array>();
  const across=Math.ceil(width/TILE),count=across*Math.ceil(height/TILE);
  const render=async (pos:number)=>{
    const tx=pos%across,ty=Math.floor(pos/across),x=tx*TILE,y=ty*TILE;
    const tile=await compositeArtworkRegion(layers,{x,y,width:TILE,height:TILE},id=>read(id,tx,ty),undefined,tables);
    if(!tile)throw Error('Missing preview tile');
    return {tile,x,y};
  };
  // Small batches overlap independent reads, and reduce gallery round trips.
  // Preserve deterministic summation order even if I/O completes out of order.
  let deadline=performance.now()+45;
  const batch=layers.length>64?1:4;
  for(let pos=0;pos<count;pos+=batch){
    const tiles=await Promise.all(Array.from({length:Math.min(batch,count-pos)},(_,i)=>render(pos+i)));
    for(const {tile,x,y} of tiles)target.addTile(tile,x,y,TILE);
    if(pos+batch<count&&performance.now()>=deadline){
      yield;
      deadline=performance.now()+45;
    }
  }
  return encodePng(target.finish(),w,h);
}

async function* rebuild(entry:WorkEntry,sources:PreviewSources):AsyncGenerator<void,Blob>{
  try{
    const source=await checkpoint(entry,sources);
    if(source)return yield* compose(entry,source);
  }catch(error){
    // Never mix a damaged image's partially accumulated pixels into replay.
    console.warn('Saved preview unavailable, checking journal',error);
    yield;
  }
  return yield* compose(entry,journalSource(await sources.replay()));
}

export function rebuildPreview(entry:WorkEntry,sources:PreviewSources){
  const steps=rebuild(entry,sources);
  return async()=>{
    const result=await steps.next();
    return result.done?result.value:null;
  };
}

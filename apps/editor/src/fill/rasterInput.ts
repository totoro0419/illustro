import {prepareFillWorker} from './run';
import {CANONICAL_TILE_SIZE,type CoreDocument,type LayerId} from '@illustro/core';
import {markRasterSnapshot} from './snapshotTiles';
import {TILE} from '@illustro/brush-rt';
import type {TileReadRequest} from '../gpuReadback';

type Children={tiles:ReadonlyMap<number,Uint8Array>;alpha:(p:number)=>number};
export type FillReader=((id:LayerId)=>Promise<Uint8Array|null>)&{
 boundaryTiles?:(id:LayerId)=>Promise<Children|undefined>;
};
type Capture=TileReadRequest&{pixels:Uint8Array};
type Batch=(requests:readonly TileReadRequest[])=>Promise<readonly Capture[]|null>;

// A preview and the following tap can request the same unfinished brush
// tiles. Keep just the last successful batch (at most 1 MiB) per document.
// Every tap still gets a fresh base image, never a mutable cache buffer.
const recent=new WeakMap<CoreDocument,{head:CoreDocument['head'];tiles:readonly Capture[]}>();
async function readBatch(doc:CoreDocument,head:CoreDocument['head'],requests:TileReadRequest[],batch:Batch){
 const prior=recent.get(doc);
 const tiles:Capture[]=[],missing:TileReadRequest[]=[];
 for(const item of requests){
  const hit=prior?.head===head?prior.tiles.find(t=>t.surfaceId===item.surfaceId&&t.key===item.key):undefined;
  if(hit)tiles.push(hit);
  else missing.push(item);
 }
 if(!missing.length)return tiles;
 const capture=batch(missing);
 prepareFillWorker();
 const fresh=await capture;
 if(!fresh||fresh.length!==missing.length)return null;
 for(let i=0;i<fresh.length;i++){
  const t=fresh[i]!,request=missing[i]!;
  if(t.key!==request.key||t.surfaceId!==request.surfaceId||t.pixels.byteLength!==TILE*TILE*4)return null;
  tiles.push(t);
 }
 if(doc.head===head&&tiles.every(t=>t.pixels.buffer.byteLength===TILE*TILE*4))recent.set(doc,{head,tiles});
 return tiles;
}

// A transaction has already recorded the exact affected blocks, including
// unbaked stroke footprints. Only their dirty children need the renderer.
// Pack whole layers into 1 MiB requests. Once the first batch fills up,
// further sparse layers must not trigger a full image read each. Read
// groups lazily and keep only the current group across consecutive layers.
export function fillRasterReader(doc:CoreDocument,ids:readonly LayerId[],target:LayerId|null,
 activeOnly:boolean,fallback:FillReader,batch:Batch):FillReader{
 const head=doc.head,root=doc.root,{width,height}=root;
 const planned=new Map<LayerId,'base'|TileReadRequest[]>();
 let requests:TileReadRequest[]=[];
 // The target is normally requested first, even when it is the top layer.
 const layers=new Set(target?[target,...ids]:ids);
 for(const id of layers){
  const layer=root.getLayer(id),surface=layer.surface;
  if(layer.baseColor||layer.editable||layer.deformation||layer.imageLink||layer.lineRegions||
     layer.blend||surface.descriptor.sampleEncoding!=='rgba.unorm8.v1'||
     (id!==target&&(layer.fillInk?.excluded||!activeOnly&&(!root.isLayerVisible(id)||!layer.opacity))))continue;
  if(!surface.hasMutations()){planned.set(id,'base');continue;}
  const keys=new Set<string>();
  scan:for(const [key,entry] of surface.tiles.entries()){
   const [tx=0,ty=0]=key.split(',').map(Number);
   const x=tx*CANONICAL_TILE_SIZE,y=ty*CANONICAL_TILE_SIZE;
   for(const {bounds:b} of entry.mutations){
    for(let v=Math.floor((y+b.y0)/TILE);v*TILE<Math.min(y+b.y1,height);v++)
     for(let u=Math.floor((x+b.x0)/TILE);u*TILE<Math.min(x+b.x1,width);u++){
      keys.add(u+','+v);
      if(keys.size>16)break scan;
     }
   }
  }
  if(!keys.size||keys.size>16)continue;
  if(keys.size+requests.length>16)requests=[];
  planned.set(id,requests);
  for(const key of keys)requests.push({surfaceId:surface.descriptor.surfaceId,key});
 }
 let pending:{group:TileReadRequest[];capture:ReturnType<Batch>}|undefined;
 const groupTiles=(group:TileReadRequest[])=>{
  if(doc.head!==head)throw Error('参照する絵が変わりました。');
  if(pending?.group!==group)pending={group,capture:readBatch(doc,head,group,batch)};
  return pending.capture;
 };
 const read:FillReader=async id=>{
  const mode=planned.get(id);
  if(!mode)return fallback(id);
  const surface=root.getLayer(id).surface;
  const tiles=mode==='base'?null:await groupTiles(mode);
  if(doc.head!==head)throw Error('参照する絵が変わりました。');
  if(!tiles&&mode!=='base')return fallback(id);
  const pixels=doc.readBaseRasterPixels(id,head);
  // A mutation without a canonical base occupies only the captured
  // children. Do not scan three empty neighbours of each brush tile.
  const cols=Math.ceil(width/128),rows=Math.ceil(height/128);
  const blocks=CANONICAL_TILE_SIZE===256&&TILE===128?new Uint8Array(cols*rows):null;
  if(blocks)for(const [key,entry] of surface.tiles.entries()){
   if(!entry.baseBlockId&&mode!=='base')continue;
   const [u=0,v=0]=key.split(',').map(Number);
   for(let j=v*2;j<Math.min(rows,v*2+2);j++)
    for(let i=u*2;i<Math.min(cols,u*2+2);i++)blocks[j*cols+i]=1;
  }
  for(const tile of tiles??[]){
   if(tile.surfaceId!==surface.descriptor.surfaceId)continue;
   const [u=0,v=0]=tile.key.split(',').map(Number),x=u*TILE,y=v*TILE,w=Math.min(TILE,width-x);
   if(blocks)blocks[v*cols+u]=1;
   for(let j=0;j<TILE&&y+j<height;j++){
    const from=j*TILE*4;
    pixels.set(tile.pixels.subarray(from,from+w*4),((y+j)*width+x)*4);
   }
  }
  if(blocks)markRasterSnapshot(pixels,width,height,blocks);
  return pixels;
 };
 // A reference-only layer needs no writable RGBA image. Overlay exact
 // brush captures on the sparse replay base, including erased children.
 // The ordinary reader remains available for ink replay and paper tests.
 if(TILE===128&&CANONICAL_TILE_SIZE===256&&width*height>512*512)read.boundaryTiles=async id=>{
  const mode=planned.get(id);
  if(!mode)return;
  const layer=root.getLayer(id),surface=layer.surface;
  if(layer.fillInk||surface.tiles.size>16)return;
  let count=0;
  for(const [,entry] of surface.tiles.entries())if(entry.baseBlockId)count++;
  if(count>8||count*256*256*2>=width*height)return;
  if(doc.rasterReplayPlan(head).operations.some(op=>op.kind==='brush.stroke'&&op.targetEntityIds[0]===id&&
     op.parameters.fillBoundary===false))return;
  const captured=mode==='base'?null:await groupTiles(mode);
  if(doc.head!==head)throw Error('参照する絵が変わりました。');
  if(!captured&&mode!=='base')return;
  const cols=Math.ceil(width/TILE),tiles=new Map<number,Uint8Array>();
  const add=({key,pixels}:{key:string;pixels:Uint8Array})=>{
   const [u=0,v=0]=key.split(',').map(Number);
   tiles.set(v*cols+u,pixels);
  };
  if(count)for(const t of doc.readBaseRasterTiles(id,head,'replay'))add(t);
  for(const t of captured??[])if(t.surfaceId===surface.descriptor.surfaceId)add(t);
  const alpha=(p:number)=>{
   const x=p%width,y=Math.floor(p/width);
   return tiles.get((y>>7)*cols+(x>>7))?.[4*((y&127)*TILE+(x&127))+3]??0;
  };
  // With fewer than three opaque corners lineClassifier(...,0) always
  // admits every non-transparent pixel. Otherwise defer to its full test.
  if([0,width-1,(height-1)*width,width*height-1].filter(p=>alpha(p)>=240).length>=3)return;
  return {tiles,alpha};
 };
 return read;
}

import {indexInput} from './footprint';
import {CANONICAL_TILE_SIZE,type CoreDocument,type LayerId} from '@illustro/core';
import {TILE} from '@illustro/brush-rt';
import type {TileReadRequest} from '../gpuReadback';

type Read=(id:LayerId)=>Promise<Uint8Array|null>;
type Batch=(requests:readonly TileReadRequest[])=>Promise<readonly (TileReadRequest&{pixels:Uint8Array})[]|null>;

// A transaction has already recorded the exact affected blocks, including
// unbaked stroke footprints. Only their dirty children need the renderer.
// Keep one bounded request across layers. Materialize each target on demand
// so a merged reference never holds one full-size image for every layer.
export function fillRasterReader(doc:CoreDocument,ids:readonly LayerId[],target:LayerId|null,
 activeOnly:boolean,fallback:Read,batch:Batch):Read{
 const head=doc.head,root=doc.root,{width,height}=root;
 const requests:TileReadRequest[]=[],planned=new Map<LayerId,'base'|'batch'>();
 const layers=new Set(ids);
 if(target)layers.add(target);
 for(const id of layers){
  const layer=root.getLayer(id),surface=layer.surface;
  if(layer.baseColor||layer.editable||layer.deformation||layer.imageLink||layer.lineRegions||
     layer.blend||surface.descriptor.sampleEncoding!=='rgba.unorm8.v1'||
     (id!==target&&(layer.fillInk?.excluded||!activeOnly&&(!root.isLayerVisible(id)||!layer.opacity))))continue;
  if(!surface.hasMutations()){planned.set(id,'base');continue;}
  if(requests.length>=16)continue;
  const keys=new Set<string>();
  scan:for(const [key,entry] of surface.tiles.entries()){
   const [tx=0,ty=0]=key.split(',').map(Number);
   const x=tx*CANONICAL_TILE_SIZE,y=ty*CANONICAL_TILE_SIZE;
   for(const {bounds:b} of entry.mutations){
    for(let v=Math.floor((y+b.y0)/TILE);v*TILE<Math.min(y+b.y1,height);v++)
     for(let u=Math.floor((x+b.x0)/TILE);u*TILE<Math.min(x+b.x1,width);u++){
      keys.add(u+','+v);
      if(keys.size+requests.length>16)break scan;
     }
   }
  }
  if(!keys.size||keys.size+requests.length>16)continue;
  planned.set(id,'batch');
  for(const key of keys)requests.push({surfaceId:surface.descriptor.surfaceId,key});
 }
 let pending:ReturnType<Batch>|undefined;
 return async id=>{
  const mode=planned.get(id);
  if(!mode)return fallback(id);
  const surface=root.getLayer(id).surface;
  const tiles=mode==='batch'?await (pending??=batch(requests)):null;
  if(doc.head!==head)throw Error('参照する絵が変わりました。');
  if(!tiles&&mode==='batch')return fallback(id);
  const pixels=doc.readBaseRasterPixels(id,head);
  const cols=Math.ceil(width/TILE),keys=new Set<number>();
  for(const [key,entry] of surface.tiles.entries()){
   if(!entry.baseBlockId)continue;
   const [bx=0,by=0]=key.split(',').map(Number);
   const x=bx*CANONICAL_TILE_SIZE,y=by*CANONICAL_TILE_SIZE;
   for(let v=y/TILE;v*TILE<Math.min(height,y+CANONICAL_TILE_SIZE);v++)
    for(let u=x/TILE;u*TILE<Math.min(width,x+CANONICAL_TILE_SIZE);u++)keys.add(v*cols+u);
  }
  for(const tile of tiles??[]){
   if(tile.surfaceId!==surface.descriptor.surfaceId)continue;
   const [u=0,v=0]=tile.key.split(',').map(Number),x=u*TILE,y=v*TILE,w=Math.min(TILE,width-x);
   keys.add(v*cols+u);
   for(let j=0;j<TILE&&y+j<height;j++){
    const from=j*TILE*4;
    pixels.set(tile.pixels.subarray(from,from+w*4),((y+j)*width+x)*4);
   }
  }
  if(CANONICAL_TILE_SIZE%TILE===0)indexInput(pixels,width,height,keys);
  return pixels;
 };
}

import type {BlockId,OperationKey,RasterSurfaceId} from '../ids';
import {PagedMap} from '../pagedMap';

export const CANONICAL_TILE_SIZE=256 as const;
export const TILE_GRID_VERSION='tile256.v2' as const;
export type RasterSampleEncoding='rgba.unorm8.v1'|'rgba.unorm16.v1'|'rgba.float32.v1';
export type TileKey=string;
export type LocalDirtyRect=Readonly<{x0:number;y0:number;x1:number;y1:number}>;
export type DirtyTileHint=Readonly<{tileX:number;tileY:number;bounds:LocalDirtyRect;workUnits:number;commandIndices?:readonly number[]}>;
export type RasterMutationRef=Readonly<{operationKey:OperationKey;bounds:LocalDirtyRect;workUnits:number;commandIndices:readonly number[]}>;
export type RasterTileValue=Readonly<{baseBlockId:BlockId|null;mutations:readonly RasterMutationRef[]}>;
export type RasterSurfaceDescriptor=Readonly<{
  surfaceId:RasterSurfaceId;rasterSchemaVersion:2;tileGridVersion:typeof TILE_GRID_VERSION;channelModel:'RGBA';
  sampleEncoding:RasterSampleEncoding;alphaMode:'straight';workingColorSpaceRef:string;sparseDefault:'transparent-black';
}>;

const I32_MIN=-2147483648,I32_MAX=2147483647;
export const MAX_MUTATION_REFS_PER_TILE=4096;
export const MAX_MUTATION_WORK_UNITS_PER_TILE=8_000_000;
// Seal early to keep the cost of retaining each undo state small. A page
// with a large index list is sealed on the next append so saving later
// versions need not repeat thousands of command indices.
const PAGE_ENTRIES=Math.min(16,MAX_MUTATION_REFS_PER_TILE);
export function canAppendPage(count:number,work:number,next:number){
  return count<PAGE_ENTRIES&&work<256&&work+next<=MAX_MUTATION_WORK_UNITS_PER_TILE;
}

/** Persistent, newest page first. The public flat view is constructed only
 * for callers explicitly requesting every mutation, never during append. */
export class MutationTile implements RasterTileValue{
  readonly count:number;
  readonly totalWork:number;
  constructor(readonly baseBlockId:BlockId|null,readonly prefix:MutationTile|null,
              readonly tail:readonly RasterMutationRef[],readonly work:number){
    if(!tail.length||tail.length>MAX_MUTATION_REFS_PER_TILE||work>MAX_MUTATION_WORK_UNITS_PER_TILE)
      throw new Error('raster semantic work admission limit');
    this.count=(prefix?.count??0)+tail.length;
    this.totalWork=(prefix?.totalWork??0)+work;
    Object.freeze(this);
  }
  get mutations():readonly RasterMutationRef[]{
    if(!this.prefix)return this.tail;
    const result=new Array<RasterMutationRef>(this.count);
    for(let page:MutationTile|null=this;page;page=page.prefix){
      const start=page.count-page.tail.length;
      for(let i=0;i<page.tail.length;i++)result[start+i]=page.tail[i]!;
    }
    return Object.freeze(result);
  }
}
export function hasMutations(value?:RasterTileValue){
  return value instanceof MutationTile||!!value?.mutations.length;
}
// Do not flatten an arbitrarily long history for a rectangular hit test.
// Traverse recent pages first, keeping the legacy manifest path.
export function mutationIntersects(value:RasterTileValue,x0:number,y0:number,x1:number,y1:number){
  const hits=({bounds:b}:RasterMutationRef)=>b.x0<x1&&b.x1>x0&&b.y0<y1&&b.y1>y0;
  if(!(value instanceof MutationTile))return value.mutations.some(hits);
  for(let page:MutationTile|null=value;page;page=page.prefix){
    for(let i=page.tail.length-1;i>=0;i--)if(hits(page.tail[i]!))return true;
  }
  return false;
}
export function appendMutation(previous:RasterTileValue|undefined,mutation:RasterMutationRef):MutationTile{
  const base=previous?.baseBlockId??null;
  const page=previous instanceof MutationTile?previous:null;
  if(page&&canAppendPage(page.tail.length,page.work,mutation.workUnits))
    return new MutationTile(base,page.prefix,Object.freeze([...page.tail,mutation]),page.work+mutation.workUnits);
  // Only externally supplied plain manifests can still have a legacy array.
  let prefix=page;
  if(!page&&previous?.mutations.length){
    const tail=previous.mutations;
    prefix=new MutationTile(base,null,tail,tail.reduce((total,item)=>total+item.workUnits,0));
  }
  return new MutationTile(base,prefix,Object.freeze([mutation]),mutation.workUnits);
}
export function findTileMutation(value:RasterTileValue,key:OperationKey){
  const matches=(item:RasterMutationRef)=>item.operationKey.transactionId===key.transactionId&&item.operationKey.operationOrdinal===key.operationOrdinal;
  if(!(value instanceof MutationTile))return value.mutations.findLast(matches);
  for(let page:MutationTile|null=value;page;page=page.prefix){
    const match=page.tail.findLast(matches);
    if(match)return match;
  }
}


export function tileKey(x:number,y:number):TileKey{
  tileCoordinate(x);tileCoordinate(y);return `${x},${y}`;
}
export function parseTileKey(key:TileKey):readonly [number,number]{
  const [xs,ys,...rest]=key.split(',');if(rest.length||xs===undefined||ys===undefined)throw new Error('invalid tile key');
  const x=Number(xs),y=Number(ys);tileCoordinate(x);tileCoordinate(y);return [x,y] as const;
}
export function pixelToTile(value:number):Readonly<{tile:number;local:number}>{
  if(!Number.isSafeInteger(value))throw new Error('invalid pixel coordinate');
  const tile=Math.floor(value/CANONICAL_TILE_SIZE);tileCoordinate(tile);
  return Object.freeze({tile,local:value-tile*CANONICAL_TILE_SIZE});
}
export function createRasterSurfaceDescriptor(surfaceId:RasterSurfaceId,sampleEncoding:RasterSampleEncoding,workingColorSpaceRef:string):RasterSurfaceDescriptor{
  if(!workingColorSpaceRef.trim())throw new Error('empty working color space');
  return Object.freeze({surfaceId,rasterSchemaVersion:2 as const,tileGridVersion:TILE_GRID_VERSION,channelModel:'RGBA' as const,
    sampleEncoding,alphaMode:'straight' as const,workingColorSpaceRef,sparseDefault:'transparent-black' as const});
}
export function bytesPerPixel(encoding:RasterSampleEncoding){return encoding==='rgba.unorm8.v1'?4:encoding==='rgba.unorm16.v1'?8:16;}
export function tileByteLength(encoding:RasterSampleEncoding){return CANONICAL_TILE_SIZE*CANONICAL_TILE_SIZE*bytesPerPixel(encoding);}

export class RasterSurfaceManifest{
  constructor(readonly descriptor:RasterSurfaceDescriptor,readonly tiles:PagedMap<TileKey,RasterTileValue>=PagedMap.empty()){
    Object.freeze(this);
  }
  hasMutations(){return this.tiles.someValue(hasMutations);}
  getValue(x:number,y:number){return this.tiles.get(tileKey(x,y));}
  getBlockId(x:number,y:number){return this.getValue(x,y)?.baseBlockId??undefined;}
  withBlocks(changes:ReadonlyMap<TileKey,BlockId>){
    if(!changes.size)return this;const e=this.tiles.edit();
    for(const [key,id] of changes){parseTileKey(key);e.set(key,Object.freeze({baseBlockId:id,mutations:Object.freeze([])}));}
    return new RasterSurfaceManifest(this.descriptor,e.commit());
  }
  withMutations(operationKeyValue:OperationKey,hints:readonly DirtyTileHint[]){
    if(!hints.length)throw new Error('semantic raster mutation requires dirty tiles');
    const e=this.tiles.edit();
    for(const hint of hints){const key=tileKey(hint.tileX,hint.tileY);validateBounds(hint.bounds);validWork(hint.workUnits);
      const indices=hint.commandIndices??[];
      const commandIndices=Array.isArray(indices)&&Object.isFrozen(indices)?indices:Object.freeze([...indices]);
      for(const i of commandIndices)if(!Number.isSafeInteger(i)||i<0)throw new Error('invalid command index');
      const mutation=Object.freeze({operationKey:operationKeyValue,bounds:Object.freeze({...hint.bounds}),workUnits:hint.workUnits,commandIndices});
      e.set(key,appendMutation(this.tiles.get(key),mutation));
    }
    return new RasterSurfaceManifest(this.descriptor,e.commit());
  }
}

function tileCoordinate(n:number){if(!Number.isSafeInteger(n)||n<I32_MIN||n>I32_MAX)throw new Error('invalid tile coordinate');}
function validateBounds(b:LocalDirtyRect){
  for(const n of [b.x0,b.y0,b.x1,b.y1])if(!Number.isInteger(n)||n<0||n>CANONICAL_TILE_SIZE)throw new Error('invalid dirty bounds');
  if(b.x1<=b.x0||b.y1<=b.y0)throw new Error('empty dirty bounds');
}
function validWork(n:number){if(!Number.isSafeInteger(n)||n<=0)throw new Error('invalid raster work estimate');}

import type {BlockId} from '../ids';
import {CanonicalTileStore,type Padded} from './store';
import {hasMutations,CANONICAL_TILE_SIZE,RasterSurfaceManifest,tileByteLength,tileKey,type TileKey} from './surface';

export type WorkingBlock=Uint8Array|BlockId|number|Padded;
export class RasterWorkingSet{
  // A number is a verified, constant native RGBA8 word. Mutating any
  // pixel expands just that block and never aliases a caller's storage.
  readonly changed=new Map<TileKey,WorkingBlock>();
  constructor(readonly base:RasterSurfaceManifest,readonly store:CanonicalTileStore,readonly shareSolids=false){}
  get changedTileCount(){return this.changed.size;}
  editTile(x:number,y:number,edit:(bytes:Uint8Array)=>void){
    const key=tileKey(x,y);let bytes=this.changed.get(key);
    if(typeof bytes==='number'){
      bytes=new Uint8Array(new Uint32Array(CANONICAL_TILE_SIZE**2).fill(bytes).buffer);
      this.changed.set(key,bytes);
    }
    if(bytes&&typeof bytes==='object'&&!(bytes instanceof Uint8Array)){
      const {width,height,rgba}=bytes,side=CANONICAL_TILE_SIZE;
      const words=new Uint32Array(side*side);
      for(let start=0;start<height*side;start+=side)words.fill(rgba,start,start+width);
      bytes=new Uint8Array(words.buffer);this.changed.set(key,bytes);
    }
    if(typeof bytes==='string'){
      bytes=this.store.readCopy(bytes);this.changed.set(key,bytes);
    }
    if(!bytes){const value=this.base.getValue(x,y);if(hasMutations(value))throw new Error('strict materialization required before direct byte edit');
      bytes=value?.baseBlockId?this.store.readCopy(value.baseBlockId):new Uint8Array(tileByteLength(this.base.descriptor.sampleEncoding));this.changed.set(key,bytes);}
    edit(bytes);
  }
  mutations(){return [...this.changed].map(([key,bytes])=>({key,bytes,bounds:Object.freeze({x0:0,y0:0,x1:CANONICAL_TILE_SIZE,y1:CANONICAL_TILE_SIZE})}));}
}

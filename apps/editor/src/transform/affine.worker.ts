import {inverseTransform,type Transform} from './geometry';

import {renderTransformTile,type Tile} from './resample';
export type {Tile};
export type Job={source:Uint8Array;crop:Tile;tile:Tile;width:number;height:number;settings:Transform};

// The crop includes one transparent pixel beyond the canvas on each
// relevant edge. Compute fractions in document coordinates before indexing
// the crop to preserve the rounding of the full-image sampler.
self.onmessage=({data}:MessageEvent<Job>)=>{
  const {source,crop,tile,width,height,settings}=data;
  const inverse=inverseTransform(settings,width,height);
  const out=new Uint8ClampedArray(tile.w*tile.h*4);
  renderTransformTile(source,out,width,height,inverse,settings,tile,crop);
  self.postMessage(out,{transfer:[out.buffer]});
};

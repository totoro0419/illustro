import {inverseTransform,type Transform} from './geometry';
import {opaqueInput,renderBlocks,renderPartition,type Tile} from './resample';

export type Job={blocks:boolean;source?:Uint8Array;retain:boolean;crop:Tile;tile:Tile;width:number;height:number;settings:Transform};

// At most one immutable input crop per helper. The owner only omits the
// source on a verified hit and terminates idle helpers after the gesture.
let retained:Uint8Array|undefined,retainedOpaque:boolean|undefined;
self.onmessage=({data}:MessageEvent<Job>)=>{
  try{
    const {crop,tile,width,height,settings}=data;
    const source=data.source??retained;
    const prior=data.source?undefined:retainedOpaque;
    retained=data.retain?source:undefined;
    retainedOpaque=undefined;
    if(source?.length!==crop.w*crop.h*4)throw Error('変形元の区画が見つかりません。');
    const inverse=inverseTransform(settings,width,height);
    if(data.blocks){
      const opaque=prior??opaqueInput(source,width,height,crop);
      if(data.retain)retainedOpaque=opaque;
      const blocks=renderBlocks(source,width,height,settings,inverse,tile,crop,opaque);
      self.postMessage(blocks,{transfer:blocks.map(b=>b.buffer)});
    }else{
      const out=renderPartition(source,width,height,settings,inverse,tile,crop);
      self.postMessage(out,{transfer:[out.buffer]});
    }
  }catch{self.postMessage(null);}
};

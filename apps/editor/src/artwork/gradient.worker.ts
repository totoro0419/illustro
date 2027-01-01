import {renderFrozenArtwork,type FrozenExport} from '../export/basicExport';
// The offscreen renderer drains jobs between frames. This worker has no
// display-linked canvas, so schedule those callbacks like drawing.worker.
self.requestAnimationFrame=callback=>self.setTimeout(()=>callback(performance.now()),0);
self.cancelAnimationFrame=id=>self.clearTimeout(id);
self.onmessage=async({data}:MessageEvent<FrozenExport>)=>{
  try{
    const image=await renderFrozenArtwork(data);
    self.postMessage(image,{transfer:[image.buffer]});
  }catch{self.postMessage(null);}
};

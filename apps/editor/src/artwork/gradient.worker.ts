import {renderFrozenArtwork,type FrozenExport} from '../export/basicExport';
self.onmessage=async({data}:MessageEvent<FrozenExport>)=>{
  try{
    const image=await renderFrozenArtwork(data);
    self.postMessage(image,{transfer:[image.buffer]});
  }catch{self.postMessage(null);}
};

import {renderFrozenArtworkTiledPreview,type FrozenExport} from '../export/basicExport';

// The caller supplies an immutable capture, never a live document or GPU
// surface. Reuse the export compositor and return only the small RGBA result.
self.onmessage=async({data}:{data:{frozen:FrozenExport;width:number;height:number}})=>{
 try{
  const pixels=await renderFrozenArtworkTiledPreview(data.frozen,data.width,data.height);
  if(pixels){(self as unknown as Worker).postMessage(pixels,[pixels.buffer]);return;}
 }catch{/* The caller retains the ordinary local renderer as a fallback. */}
 (self as unknown as Worker).postMessage(null);
};

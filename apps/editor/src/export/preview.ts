import {resizeImagePixels} from '../canvasGeometry';
import {renderFrozenArtworkTiledPreview,renderFrozenArtwork,type FrozenExport} from './basicExport';

/** Reuse the tiled preview for comparisons, macros and paused transform handles. */
export async function artworkPreviewPixels(scene:FrozenExport,width:number,height:number,
  options?:Readonly<{replacement:{surfaceId:string;pixels:Uint8ClampedArray};signal:AbortSignal}>){
  const small=await renderFrozenArtworkTiledPreview(scene,width,height,options);
  options?.signal.throwIfAborted();
  if(small)return small;
  const replacement=options?.replacement,surfaceId=replacement?.surfaceId;
  const full=await renderFrozenArtwork(replacement?{
    ...scene,basePixels:[...(scene.basePixels??[]).filter(item=>item.surfaceId!==surfaceId),{surfaceId:replacement.surfaceId,pixels:new Uint8Array(replacement.pixels)}],
    strokes:scene.strokes.filter(item=>item.surfaceId!==surfaceId),
  }:scene);
  options?.signal.throwIfAborted();
  return new Uint8ClampedArray(resizeImagePixels(full,scene.width,scene.height,width,height,'auto'));
}

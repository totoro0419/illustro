import {afterEach,expect,it,vi} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {historyThumbnail} from './artworkHistoryView';
import {renderFrozenArtworkTiledPreview,type FrozenExport} from '../export/basicExport';

vi.mock('../export/basicExport',async importOriginal=>({
 ...await importOriginal<typeof import('../export/basicExport')>(),
 renderFrozenArtworkTiledPreview:vi.fn(async()=>Uint8ClampedArray.of(52,20,31,255)),
 encodePng:async(pixels:Uint8ClampedArray)=>new Blob([pixels as Uint8ClampedArray<ArrayBuffer>]),
}));

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();});
it('transfers only owned raster copies, retires the worker and falls back on errors or missing support',async()=>{
 vi.useFakeTimers();
 vi.stubGlobal('OffscreenCanvas',class {});
 const dispose=vi.fn();
 let failure=false;
 class FakeWorker{
  onmessage!:(event:{data:Uint8ClampedArray})=>void;
  terminate=dispose;
  postMessage({frozen}:{frozen:FrozenExport},transfer:ArrayBuffer[]){
   if(failure)throw Error('cannot send input');
   const clone=structuredClone(frozen,{transfer});
   this.onmessage({data:new Uint8ClampedArray(clone.basePixels![0]!.pixels)});
  }
 }
 vi.stubGlobal('Worker',FakeWorker);
 const doc=new CoreDocument({width:1,height:1}),id=doc.defaultRasterLayerId;
 const seed=async(value:number)=>{
   const tx=doc.begin('fill');tx.replaceLayerRaster(id,Uint8Array.of(value,20,31,255));tx.commit();
   const image=await historyThumbnail(doc,doc.head);
   return new Uint8Array(await image.arrayBuffer())[0];
 };
 expect(await seed(41)).toBe(41);
 expect(await seed(42)).toBe(42);
 expect(doc.readBaseRasterPixels(id)[0]).toBe(42);
 expect(renderFrozenArtworkTiledPreview).not.toHaveBeenCalled();
 expect(dispose).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(15001);
 expect(dispose).toHaveBeenCalledTimes(1);
 failure=true;
 expect(await seed(43)).toBe(52);
 expect(dispose).toHaveBeenCalledTimes(2);
 vi.stubGlobal('Worker',undefined);
 expect(await seed(44)).toBe(52);
 expect(renderFrozenArtworkTiledPreview).toHaveBeenCalledTimes(2);
});

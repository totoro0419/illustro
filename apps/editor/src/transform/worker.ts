import {mappedDetails,moveSelection,transformCenters} from './affineDetails';
import {parallelAffine} from './parallelAffine';
import {cornerMode,meshMode,fullCoverage,transformRaster,type Transform} from './geometry';
import {renderPostPaintPreview} from './postPaintPreview';
import {renderOriginalStrokePreview,type OriginalPreviewStroke} from './originalStrokePreview';
import type {FoundationPreset} from '@illustro/brush-rt';
import type {DeformationBrushPass} from '@illustro/core';
import {boundsOfSelection,type MaskData} from '../selection/mask';

export type TransformJob={
  pixels:Uint8Array;width:number;height:number;settings:Transform;selection:MaskData|null;
  outputWidth:number;outputHeight:number;showProtection?:boolean;
  postPaint?:readonly DeformationBrushPass[];
  originalStroke?:OriginalPreviewStroke;
  path?:Uint32Array;outline?:MaskData;moveBounds?:{x:number;y:number;width:number;height:number};
};
// A long-lived preview worker may keep exactly one source image and selection.
// Each subsequent change sends only transform settings rather than copying the full image.
export type CachedTransformJob=Omit<TransformJob,'pixels'|'selection'|'originalStroke'>&{
  kind:'cached';pixels?:Uint8Array;selection?:MaskData|null;postPaint?:readonly DeformationBrushPass[];
  originalStroke?:Omit<OriginalPreviewStroke,'preset'>&{preset?:FoundationPreset};
};
let background:{key:string;pixels:Uint8ClampedArray}|undefined;
let cachedPixels:Uint8Array|null=null,cachedSelection:MaskData|null=null;
let cachedPostPaint:readonly DeformationBrushPass[]=[];
let cachedOriginalPreset:FoundationPreset|null=null;

self.onmessage=async ({data}:MessageEvent<TransformJob|CachedTransformJob>)=>{
  try{
    const cached='kind' in data&&data.kind==='cached';
    if(cached){
      if(data.pixels){cachedPixels=data.pixels;background=undefined;}
      if('selection' in data)cachedSelection=data.selection??null;
      if('postPaint' in data)cachedPostPaint=data.postPaint??[];
    }
    const pixels=cached?cachedPixels:data.pixels;
    if(!pixels)throw Error('変形する元画像がありません。');
    const {width,height,settings,outputWidth,outputHeight}=data;
    const selection=cached?cachedSelection:(data.selection??null);
    // A full mask contributes no stationary pixels. Quarter turns are
    // faster in the packed copy loop and do not need extra worker copies.
    const parallel=width===outputWidth&&height===outputHeight&&
      (settings.mode==='affine'||!data.path&&!data.outline&&!data.moveBounds)&&(!selection||
      settings.mode==='affine'&&settings.interpolation==='bilinear'&&width*height>=3_000_000&&
      settings.angle%90!==0&&fullCoverage(selection))
      ?parallelAffine(pixels,width,height,settings):null;
    // Nonlinear strokes and outlines share their coordinate pass below.
    const outline=data.outline??(data.moveBounds?selection:null);
    const mapped=(outline||data.path)&&width===outputWidth&&height===outputHeight&&settings.interpolation!=='area'&&
      (meshMode(settings.mode)||cornerMode(settings.mode))
      ?mappedDetails(width,height,settings,data.path,selection,outline):null;
    const moved=mapped?mapped.moved:outline?moveSelection(outline,settings,data.outline?undefined:data.moveBounds):undefined;
    const affinePath=data.path&&!mapped?transformCenters(data.path,selection,width,height,settings):undefined;
    let base:Uint8ClampedArray|undefined;
    if(cached&&!selection&&settings.mode==='liquify'&&(outputWidth<width||outputHeight<height)&&outputWidth*outputHeight<=600000){
      const key=[width,height,outputWidth,outputHeight,settings.interpolation].join('/');
      if(background?.key!==key)background={key,pixels:transformRaster(pixels,width,height,
        {...settings,liquify:[]},null,outputWidth,outputHeight)};
      base=background.pixels;
    }
    const result=(await parallel)??transformRaster(pixels,width,height,settings,selection,outputWidth,outputHeight,data.showProtection,base,mapped?.sample);
    const centers=mapped?mapped.centers():affinePath;
    // Post-transform strokes belong in the destination coordinates. They are
    // not transformed again, matching the final commit path in main.ts.
    const passes=cached?cachedPostPaint:data.postPaint??[];
    let composed=passes.length?renderPostPaintPreview(result,width,height,outputWidth,outputHeight,passes):result;
    if(data.originalStroke){
      const preset=data.originalStroke.preset??(cached?cachedOriginalPreset:null);
      if(!preset)throw Error('元画像編集のブラシ設定がありません。');
      cachedOriginalPreset=preset;
      composed=renderOriginalStrokePreview(composed,width,height,outputWidth,outputHeight,{...data.originalStroke,preset});
    }
    const transfers:Transferable[]=[composed.buffer as ArrayBuffer];
    if(moved)transfers.push(moved.alpha.buffer as ArrayBuffer);
    if(centers)transfers.push(centers.buffer as ArrayBuffer);
    (self as unknown as Worker).postMessage({pixels:composed,selection:moved,bounds:moved?boundsOfSelection(moved):undefined,centers},transfers);
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};

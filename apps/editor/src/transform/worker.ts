import {renderMotionRegion,type MotionRegion} from './motionRegion';
import {mappedDetails,moveSelection,transformCenters} from './affineDetails';
import {parallelAffine,prepareTransformHelpers} from './parallelAffine';
import {cornerMode,meshMode,fullCoverage,transformRaster,type Transform} from './geometry';
import {renderPostPaintPreview} from './postPaintPreview';
import {renderOriginalStrokePreview,type OriginalPreviewStroke} from './originalStrokePreview';
import type {FoundationPreset} from '@illustro/brush-rt';
import type {DeformationBrushPass,LayerMask} from '@illustro/core';
import {receivePlane} from './sourceLease';
import {applyMotionMask} from './motionCoverage';
import {boundsOfSelection,type MaskData} from '../selection/mask';

export type TransformJob={
  pixels:Uint8Array;width:number;height:number;settings:Transform;selection:MaskData|null;
  outputWidth:number;outputHeight:number;showProtection?:boolean;region?:MotionRegion;
  postPaint?:readonly DeformationBrushPass[];
  originalStroke?:OriginalPreviewStroke;
  previewMask?:LayerMask|undefined;maskMoves?:boolean;
  path?:Uint32Array;outline?:MaskData;moveBounds?:{x:number;y:number;width:number;height:number};
};
// A long-lived preview worker may keep exactly one source image and selection.
// Each subsequent change sends only transform settings rather than copying the full image.
export type CachedTransformJob=Omit<TransformJob,'pixels'|'selection'|'originalStroke'>&{
  kind:'cached';retireInput?:boolean;input?:MessagePort;pixels?:Uint8Array;selection?:MaskData|null;postPaint?:readonly DeformationBrushPass[];
  originalStroke?:Omit<OriginalPreviewStroke,'preset'>&{preset?:FoundationPreset};
};
let background:{key:string;pixels:Uint8ClampedArray}|undefined;
let cachedPixels:Uint8Array|null=null,cachedSelection:MaskData|null=null;
let cachedPreviewMask:LayerMask|undefined;
let cachedPostPaint:readonly DeformationBrushPass[]=[];
let cachedOriginalPreset:FoundationPreset|null=null;

self.onmessage=async ({data}:MessageEvent<(TransformJob|CachedTransformJob)&{transferBlocks?:boolean}>)=>{
  try{
    const cached='kind' in data&&data.kind==='cached';
    let denseInspector=false;
    if(cached){
      if(data.input){
        cachedPixels=null;background=undefined;
        const full=data.transferBlocks&&data.width===data.outputWidth&&data.height===data.outputHeight;
        cachedPixels=await receivePlane(data.input,data.width,data.height,
          ()=>{
            if(full)prepareTransformHelpers(data.width,data.height,data.settings);
            else denseInspector=true;
          });
      }else if(data.pixels){cachedPixels=data.pixels;background=undefined;}
      if('selection' in data)cachedSelection=data.selection??null;
      if('previewMask' in data)cachedPreviewMask=data.previewMask;
      if('postPaint' in data)cachedPostPaint=data.postPaint??[];
    }
    const pixels=cached?cachedPixels:data.pixels;
    if(!pixels)throw Error('変形する元画像がありません。');
    const {width,height,settings,outputWidth,outputHeight}=data;
    const selection=cached?cachedSelection:(data.selection??null);
    // A full mask contributes no stationary pixels. Quarter turns are
    // faster in the packed copy loop and do not need extra worker copies.
    const passes=cached?cachedPostPaint:data.postPaint??[];
    const previewMask=cached?cachedPreviewMask:data.previewMask;
    if(data.region){
      if(!cached||selection||passes.length||previewMask||data.originalStroke||data.transferBlocks)
        throw Error('変形表示の更新範囲を確認できません。');
      const result=renderMotionRegion(pixels,width,height,settings,outputWidth,outputHeight,data.region);
      (self as unknown as Worker).postMessage({pixels:result},[result.buffer as ArrayBuffer]);
      return;
    }
    const blocks=data.transferBlocks&&!previewMask&&!selection&&!data.path&&!data.outline&&!data.moveBounds&&
      !data.showProtection&&!passes.length&&!data.originalStroke;
    const parallel=width===outputWidth&&height===outputHeight&&
      (settings.mode==='affine'||!data.path&&!data.outline&&!data.moveBounds)&&(!selection||
      settings.mode==='affine'&&settings.interpolation==='bilinear'&&width*height>=3_000_000&&
      settings.angle%90!==0&&fullCoverage(selection))
      ?parallelAffine(pixels,width,height,settings,cached,blocks,cached&&!!data.retireInput):null;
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
    const rendered=await parallel;
    if(rendered&&'blocks' in rendered){
      const send:ArrayBuffer[]=rendered.blocks.flatMap(b=>b?[b.buffer]:[]);
      // A one-shot commit is about to close this worker. Recover its old,
      // already resident input pages for the separate display projection.
      // Continuous gestures keep the original for the next adjustment.
      const retired=cached&&data.retireInput&&pixels.buffer instanceof ArrayBuffer&&
        pixels.byteLength>=8*1024*1024&&pixels.buffer.byteLength<=64*1024*1024&&
        !send.includes(pixels.buffer)?pixels.buffer:undefined;
      if(retired){cachedPixels=null;background=undefined;send.push(retired);}
      (self as unknown as Worker).postMessage({pixels:rendered,retired},send);
      return;
    }
    const result=rendered??transformRaster(pixels,width,height,settings,selection,outputWidth,outputHeight,data.showProtection,base,mapped?.sample);
    const centers=mapped?mapped.centers():affinePath;
    // Post-transform strokes belong in the destination coordinates. They are
    // not transformed again, matching the final commit path in main.ts.
    let composed=passes.length?renderPostPaintPreview(result,width,height,outputWidth,outputHeight,passes):result;
    if(data.originalStroke){
      const preset=data.originalStroke.preset??(cached?cachedOriginalPreset:null);
      if(!preset)throw Error('元画像編集のブラシ設定がありません。');
      cachedOriginalPreset=preset;
      composed=renderOriginalStrokePreview(composed,width,height,outputWidth,outputHeight,{...data.originalStroke,preset});
    }
    if(previewMask)applyMotionMask(composed,previewMask,width,height,outputWidth,outputHeight,data.maskMoves?settings:undefined);
    const transfers:Transferable[]=[composed.buffer as ArrayBuffer];
    if(moved)transfers.push(moved.alpha.buffer as ArrayBuffer);
    if(centers)transfers.push(centers.buffer as ArrayBuffer);
    (self as unknown as Worker).postMessage({pixels:composed,selection:moved,bounds:moved?boundsOfSelection(moved):undefined,centers},transfers);
    // A native drag can consume its original during the inspector render.
    // Let idle helpers load only after the thumbnail is back on its way.
    if(denseInspector&&outputWidth*outputHeight<width*height&&!selection&&!previewMask&&
      !data.originalStroke&&!passes.length)prepareTransformHelpers(width,height,settings,true);
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};

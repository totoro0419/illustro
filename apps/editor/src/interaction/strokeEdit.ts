import type {ArtworkAccess} from '../artworkAccess';
import type {CorrectionStroke} from '../artwork/strokeCorrection';
import type {CoreDocument} from '@illustro/core';
import type {RGB} from '../color/model';
import type {FoundationPreset} from '@illustro/brush-rt';
import {selectionAsLayerMask} from '../artwork/selectionMask';
import {captureExport,renderFrozenArtworkTiledPreview} from '../export/basicExport';
import {replayBrushPasses} from '../selection/brush';
import {originalTransformPixels} from '../transform/sources';
import {lineGuide,restyleStroke} from './lastResult';

type Style={size:number;color:RGB;opacity:number};
type EditActions={
  takeBrush(preset:FoundationPreset):void;
  openGuide():void;
  waiting():void;
};

// A preview and its final edit must agree on whether the original can be replayed.
function replayTarget(doc:CoreDocument,source:CorrectionStroke){
  const {record,layer,revision}=source;
  if(!doc.root.hasLayer(layer)||record.version!==3||record.preset.blend!=='normal'||
     record.context.paintBehind||record.context.alphaLocked)return null;
  const prior=doc.revision(revision).parentIds[0],target=doc.root.getLayer(layer);
  if(!prior||target.locked||target.alphaLocked||target.editable||target.deformation||target.imageLink||target.lineRegions)return null;
  return {record,target,prior,previous:doc.revision(prior).root};
}

function matches(preset:FoundationPreset,{size,color,opacity}:Style){
  return size===preset.size&&opacity===preset.opacity&&preset.color.every((v,i)=>Math.abs(v-[color.r,color.g,color.b][i]!)<1/510);
}

export async function previewStroke(doc:CoreDocument,source:CorrectionStroke,style:Style,signal:AbortSignal,valid:()=>boolean){
  const replay=replayTarget(doc,source);
  if(!replay)return null;
  const {target,prior,previous,record}=replay,layer=source.layer;
  if(matches(record.foundation,style))return 'unchanged';
  if(!previous.hasLayer(layer))return null;
  const base=await originalTransformPixels(doc,previous.getLayer(layer),prior);
  if(!valid())return null;
  const {width,height}=previous,edited=restyleStroke(record,style.color,style.opacity,style.size);
  const selection=source.selection?selectionAsLayerMask(source.selection):null;
  const pixels=await replayBrushPasses([{selection,records:[edited]}],width,height,base);
  if(!valid())return null;
  const ratio=Math.min(1,768/Math.max(width,height)),w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
  const result=await renderFrozenArtworkTiledPreview(captureExport(doc),w,h,{
    replacement:{surfaceId:target.surface.descriptor.surfaceId,pixels:new Uint8ClampedArray(pixels)},signal,
  });
  return result&&valid()?new ImageData(new Uint8ClampedArray(result),w,h):null;
}

export async function editStudioStroke(access:ArtworkAccess,choice:string,style:Style,actions:EditActions){
 const {drawing,controller}=access,source=drawing?.correctionStroke,doc=controller.document;
 if(!drawing||!source)throw Error('描いた直後の線で操作してください。');
 const {record,layer}=source,openedAt=doc.head;
 const current=()=>access.drawing===drawing&&access.controller.document===doc&&drawing.correctionStroke===source&&doc.head===openedAt;
 if(!current())throw Error('対象の線が変わりました。');
 if(choice==='brush'){
   if(record.version!==3)throw Error('この形式の筆は取り出せません。');
   actions.takeBrush(record.foundation);
   return;
 }
 if(drawing.hasPendingStrokes){
   actions.waiting();
   await drawing.settleStrokes();
 }
 await access.run(async()=>{
   if(!current())throw Error('直前の一筆が変わりました。');
   if(choice==='guide'){
     const tx=doc.begin('線から直線定規を作成');
     tx.setArtworkGuides([...doc.root.artworkGuides.map(g=>({...g,enabled:false})),lineGuide(record)]);
     controller.lastPersistenceHandoff=tx.commit().persistence;return 'guides';
   }
   const separate=choice==='separate',replay=replayTarget(doc,source);
   if(!replay)throw Error('この線は元の画素を保ったまま編集できません。筆を取り出して描き直せます。');
   const {prior,target,previous}=replay;
   if(separate&&(target.vectorMask||target.blend||target.opacity!==1||target.clipSourceId))
     throw Error('マスクや合成・不透明度の影響を受ける線はそのまま分離できません。');
   if(!previous.hasLayer(layer))throw Error('一筆前のレイヤーが見つかりません。');
   const {width,height}=previous;
   if(choice==='style'&&matches(replay.record.foundation,style))return 'read';
   const edited=separate?record:restyleStroke(record,choice==='style'?style.color:null,choice==='style'?style.opacity:null,style.size);
   const base=await originalTransformPixels(doc,previous.getLayer(layer),prior);
   const selection=source.selection?selectionAsLayerMask(source.selection):null;
   const pixels=await replayBrushPasses([{selection,records:[edited]}],width,height,separate?new Uint8Array(width*height*4):base);
   if(!current())throw Error('対象が変わったため編集を中止しました。');
   const tx=separate?doc.begin('一筆を別レイヤーへ'):doc.begin('一筆を再編集');
   tx.replaceLayerRaster(layer,separate?base:pixels);
   const selected=separate?tx.addRasterSnapshotAbove(layer,pixels,'取り出した一筆'):layer;
   controller.lastPersistenceHandoff=tx.commit().persistence;
   if(!separate)drawing.rememberStroke({...source,record:edited});
   else controller.selectLayer(selected);return 'edit';
 });
 if(choice==='guide')actions.openGuide();
}

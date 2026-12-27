import {affineRun,type CoreDocument} from '@illustro/core';
import type {ArtworkAccess} from '../artworkAccess';
import {centers,transformInk,linePixels} from '../fill/trajectory';
import type {SelectionWorkbench} from '../selection/panel';
import {initialTransform} from './geometry';
import {readSelectionMask} from './mask';
import {runTransform} from './run';
import {originalTransformPixels,transformSources} from './sources';

// A burst stores only its final raster. On crossing an unrendered release,
// rebuild that one pose from the same frozen source, never from a rotated
// result. The resulting sibling revision is reused by subsequent Undo/Redo.
export function deferredPose(doc:CoreDocument){
  const revision=doc.currentRevision,run=affineRun(revision);
  if(!run||!doc.canUndo||doc.previousHistoryId!==revision.parentIds[0])return;
  const final='steps' in run?revision.id:run.final;
  const record=affineRun(doc.revision(final));
  if(!record||!('steps' in record))return;
  const index=('steps' in run?run.steps.length:run.index)-1;
  if(index<0)return;
  const id=revision.command?.operations[0]?.targetEntityIds[0],step=record.steps[index];
  if(!id||!step)return;
  return {doc,revision,final,index,id,step};
}
export async function restoreAffinePose(request:NonNullable<ReturnType<typeof deferredPose>>,access:ArtworkAccess,
  selectionPanel:SelectionWorkbench|undefined,onRestored:()=>void){
  const {doc,revision,final,index,id,step}=request;
  await access.run(async drawing=>{
    const layer=doc.root.getLayer(id),saved=layer.deformation;
    if(saved?.mode!=='affine'||saved.linkedMask||saved.postPaint?.length)throw Error('変形の履歴を復元できません。');
    const {interpolation,dx,dy,sx,sy,angle,shear,cx,cy}=step;
    const affine={dx,dy,sx,sy,angle,shear,cx,cy};
    const settings={...initialTransform,...affine,interpolation};
    const {width,height}=doc.root;
    const original=doc.revision(saved.sourceRevision).root.getLayer(saved.sourceLayerId??id);
    const selection=saved.selection?readSelectionMask(saved.selection,width,height):null;
    const sources=transformSources(doc);
    // Steps are absolute. A previous release may already be translated or
    // clipped, and must never be used as the source of the next outline.
    const outline=selection?undefined:sources.copyOutline(revision.id);
    const input=await originalTransformPixels(doc,original,saved.sourceRevision);
    const details:import('./affineDetails').AffineDetails={};
    const path=interpolation==='area'?undefined:Uint32Array.from(centers(doc,original,
      await linePixels(doc,original,input,saved.sourceRevision),saved.sourceRevision));
    const pixels=await runTransform({pixels:input,width,height,settings,selection,outputWidth:width,outputHeight:height,
      ...(selection?{moveBounds:saved.bounds}:outline?{outline}:{}),...(path?.length?{path}:{})},undefined,details);
    const ink=await transformInk(doc,original,saved.sourceRevision,input,pixels,settings,selection,[],details.centers);
    if(doc!==access.controller.document||access.drawing!==drawing||doc.head!==revision.id)throw Error('履歴の位置が変わりました。');
    const tx=doc.beginAdjustment(revision.id,revision.command!.label);
    const deformation={...saved,interpolation,affine};
    if(saved.sourceRevision===tx.baseRevision)tx.replaceLayerRaster(id,pixels,undefined,undefined,deformation);
    else tx.replaceLayerDeformation(id,pixels,deformation);
    tx.setAffineRun(Object.freeze({final,next:revision.id,index}));
    if(ink)tx.setFillInk(id,ink);
    access.controller.lastPersistenceHandoff=tx.commit().persistence;
    sources.splitMove(revision.id,doc.head,details,selectionPanel,index>0?outline:undefined);
    onRestored();
    return 'edit';
  });
}

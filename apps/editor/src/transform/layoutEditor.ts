import {moveEditableArtwork,transformLayerMask,type LayerId,type LayerNode,type RevisionId,type TransformBounds,type LayerMask,type LayerDeformation,type EditableArtwork,type FillInk} from '@illustro/core';
import type {ArtworkAccess} from '../artworkAccess';
import {runArtwork} from '../artwork/run';
import {linkedBooleanUpdates} from '../artwork/linkedBooleans';
import {transformInk} from '../fill/trajectory';
import {resolvedLayerRegion} from '../selection/tileCapture';
import {groupTransformPlan,composeGroupAffine,editableGroupTransform} from './groupTransform';
import {initialTransform,type Transform} from './geometry';
import {installLayoutPanel,type LayoutSource} from './layoutPanel';
import {digestLayerMask,transformLinkedMask} from './mask';
import {captureLayoutRasters,localLayoutTransform,type LayoutRegion} from './layoutRaster';
import {createTransformPreviewRunner} from './run';
import {prepareLinkedMask} from './runMask';
import {savedTransformSettings,originalTransformPixels} from './sources';

export function installLayoutEditor(host:HTMLElement,access:ArtworkAccess,layerBatchIds:ReadonlySet<LayerId>){
  return installLayoutPanel(host,groupOnly=>captureLayout(access,layerBatchIds,groupOnly));
}

// Freeze the selected set, pixels and anchor together. Recheck them just
// before the single transaction, including after external path rendering.
async function captureLayout(access:ArtworkAccess,layerBatchIds:ReadonlySet<LayerId>,groupOnly=false):Promise<LayoutSource>{
  const artwork=access.controller.document,head=artwork.head,root=artwork.root,referenceId=access.controller.selectedLayer.id,drawing=access.drawing;
  const ids=root.rootLayerIds.filter(id=>layerBatchIds.has(id));
  if(ids.length<2)throw Error('レイヤー画面で複数選択を開き、整列するレイヤーを2枚以上選んでください。');
  const captureIds=new Set(groupOnly?ids:[...ids,referenceId]);
  let rasters!:Awaited<ReturnType<typeof captureLayoutRasters>>;
  await access.run(async viewport=>{
    rasters=await captureLayoutRasters(artwork,head,viewport,captureIds);
    return 'read';
  });
  const {width,height}=root;
  const item=(id:LayerId)=>{
    const layer=root.getLayer(id),bounds=rasters.bounds.get(id);
    if(!bounds)throw Error('「'+layer.name+'」には位置合わせできる絵がありません。');
    const fixed=root.isLayerContentLocked(id)||root.isLayerPositionLocked(id)||!!(layer.baseColor||layer.deformation||layer.lineRegions||layer.imageLink);
    return {id,name:layer.name,bounds,fixed};
  };
  const items=ids.map(item);
  // An empty drawing layer is not an anchor. The selected layers are still valid.
  const reference=groupOnly?items[0]!:
    items.find(entry=>entry.id===referenceId)??
    (rasters.bounds.get(referenceId)?item(referenceId):items[0]!);
  const valid=()=>access.drawing===drawing&&access.controller.document===artwork&&artwork.head===head&&access.controller.selectedLayer.id===referenceId&&
    ids.length===layerBatchIds.size&&ids.every(id=>layerBatchIds.has(id));
  // Bound parallelism across layers. The full-resolution worker already
  // partitions large transforms internally and can reuse its helpers.
  function batch(){
    let runner:ReturnType<typeof createTransformPreviewRunner>|undefined;
    let lastYield=performance.now();
    async function render(layer:LayerNode,revision:RevisionId,settings:Transform,bounds?:TransformBounds){
      if(performance.now()-lastYield>8){
        await new Promise<void>(resolve=>setTimeout(resolve,0));lastYield=performance.now();
      }
      if(!valid())throw Error('変形の計算中に作品または選択が変更されました。');
      const inkNeeded=!!layer.fillInk||layer.surface.hasMutations();
      const crop=bounds&&!inkNeeded&&settings.interpolation==='bilinear'&&bounds.width*bounds.height<=65536?
        await resolvedLayerRegion(artwork,layer.id,bounds,valid):null;
      const compact=crop?new Uint8Array(crop.buffer,crop.byteOffset,crop.byteLength):null;
      const input=compact??(bounds?rasters.pixels(layer.id):await originalTransformPixels(artwork,layer,revision));
      const region=bounds?localLayoutTransform(input,width,height,bounds,settings):undefined;
      if(region&&!inkNeeded)return {pixels:region,ink:null};
      let shown:Uint8ClampedArray;
      if(region){
        shown=new Uint8ClampedArray(width*height*4);
        const stride=region.width*4;
        for(let y=0;y<region.height;y++)
          shown.set(region.pixels.subarray(y*stride,(y+1)*stride),((y+region.y)*width+region.x)*4);
      }else{
        runner??=createTransformPreviewRunner();
        shown=await runner.run({pixels:compact?rasters.pixels(layer.id):input,width,height,settings,selection:null,
          outputWidth:width,outputHeight:height},undefined,undefined,!inkNeeded);
      }
      const ink=inkNeeded?await transformInk(artwork,layer,revision,input,shown,settings,null):null;
      return {pixels:region??shown,ink};
    }
    return {render,dispose:()=>runner?.dispose()};
  }
  return {items,reference,width,height,valid,applyGroup:async options=>{
    if(!valid())throw Error('作品または選択レイヤーが変更されました。');
    const {settings}=groupTransformPlan(items,width,height,options);
    const transformedInk=new Map<LayerId,FillInk>();
    const changes:Array<{
      id:LayerId;pixels:Uint8ClampedArray|LayoutRegion;deformation?:LayerDeformation;content?:EditableArtwork;
      mask:LayerMask|null
    }>=[];
    const contents=new Map<LayerId,EditableArtwork>();
    // Reject unsupported metadata before rendering or writing ANY selected layer.
    for(const item of items){
      const layer=root.getLayer(item.id),prefix='「'+layer.name+'」';
      if(root.isLayerContentLocked(item.id)||root.isLayerPositionLocked(item.id))throw Error(prefix+'のロックを解除してください。');
      if(layer.baseColor)throw Error(prefix+'は白背景です。描画レイヤーを選んでください。');
      if(layer.imageLink)throw Error(prefix+'は元画像の配置情報を持っています。参照先を保つため、画像の専用画面で個別に編集してください。');
      if(layer.lineRegions)throw Error(prefix+'は線画の領域番号を持っています。領域の対応を保つため、まとめて変形できません。');
      if(layer.editable)contents.set(item.id,editableGroupTransform(layer.editable,settings));
    }
    const current=batch();
    try{
      for(const item of items){
        const layer=root.getLayer(item.id);
        const linked=!!(layer.vectorMask&&layer.vectorMask.linked!==false);
        if(layer.editable){
          const mask=linked?transformLinkedMask(layer.vectorMask!,settings,width,height):null;
          const content=contents.get(item.id)!;
          const transformed=await runArtwork({content,width,height,outputWidth:width,outputHeight:height});
          if(!valid())throw Error('変形の計算中に作品または選択が変更されました。');
          changes.push({id:item.id,pixels:transformed,content,mask});continue;
        }
        const saved=layer.deformation;
        if(saved&&(saved.enabled===false||saved.mode!=='affine'||saved.selection||saved.postPaint?.length))
          throw Error('「'+layer.name+'」には範囲付き・ゆがみ・変形後の描画があります。個別に変形してください。');
        if(saved&&(saved.linkedMask!==linked||linked&&saved.maskDigest&&
          await digestLayerMask(layer.vectorMask!)!==saved.maskDigest))
          throw Error('「'+layer.name+'」のマスクが変形後に変更されています。先に個別の変形を確認してください。');
        const combined=saved?composeGroupAffine(savedTransformSettings(saved),settings):settings;
        const original=saved?artwork.revision(saved.sourceRevision).root.getLayer(saved.sourceLayerId??item.id):null;
        const [{pixels:transformed,ink},prepared]=await Promise.all([
          current.render(original??layer,saved?.sourceRevision??head,combined,saved?undefined:item.bounds),
          linked?prepareLinkedMask(layer.vectorMask!,settings,width,height):null
        ]);
        if(!valid())throw Error('変形の計算中に作品または選択が変更されました。');
        const mask=prepared?.mask??null,maskDigest=prepared?.digest;
        const deformation:LayerDeformation={
          version:1,sourceRevision:saved?.sourceRevision??head,bounds:saved?.bounds??item.bounds,mode:'affine',
          ...(saved?.sourceLayerId?{sourceLayerId:saved.sourceLayerId}:{}),
          interpolation:settings.interpolation,selection:null,linkedMask:linked,
          affine:{dx:combined.dx,dy:combined.dy,sx:combined.sx,sy:combined.sy,
            angle:combined.angle,shear:combined.shear,cx:combined.cx,cy:combined.cy},
          ...(maskDigest?{maskDigest}:{})
        };
        if(ink)transformedInk.set(item.id,ink);
        changes.push({id:item.id,pixels:transformed,deformation,mask});
      }
    }finally{current.dispose();}
    // A transformed source also updates linked results outside the selection.
    const changedPaths=new Map(changes.flatMap(change=>change.content?.kind==='path'?[[change.id,change.content] as const]:[]));
    const first=changedPaths.entries().next().value;
    if(first){
      const dependents=await linkedBooleanUpdates(root.rootLayerIds.flatMap(id=>{
        const content=root.getLayer(id).editable;return content?.kind==='path'?[{id,content}]:[];
      }),first[0],first[1],changedPaths);
      for(const update of dependents){
        const mask=root.getLayer(update.id).vectorMask??null;
        changes.push({id:update.id,content:update.content,mask:null,pixels:await runArtwork({
          content:update.content,width,height,outputWidth:width,outputHeight:height,mask})});
      }
    }
    await access.run(async()=>{
      if(!valid())throw Error('作品が変更されました。変形をやり直してください。');
      const tx=artwork.begin('複数レイヤーをまとめて変形');
      try{
        tx.replaceLayerDeformationsBatch(changes.map(({mask:_mask,...entry})=>entry));
        for(const [id,ink] of transformedInk)tx.setFillInk(id,ink);
        for(const change of changes)if(change.mask)tx.setVectorLayerMask(change.id,change.mask);
        access.controller.lastPersistenceHandoff=tx.commit().persistence;
      }catch(error){tx.cancel();throw error;}
      return 'edit';
    });
  },apply:async moves=>{
    const movedInk=new Map<LayerId,FillInk>();
    const updates:Array<{id:LayerId;pixels:Uint8ClampedArray|LayoutRegion;editable:EditableArtwork|null;mask:LayerMask|null}>=[];
    const current=batch();
    try{
      for(const move of moves){
        if(Math.abs(move.dx)+Math.abs(move.dy)<=.01)continue;
        const {id}=move.item,layer=root.getLayer(id);
        if(move.item.fixed)throw Error('「'+layer.name+'」は移動できません。このレイヤーを基準にするかロックを解除してください。');
        const settings={...initialTransform,dx:move.dx,dy:move.dy};
        const {pixels,ink}=await current.render(layer,head,settings,move.item.bounds);
        if(ink)movedInk.set(id,ink);
        const editable=layer.editable?moveEditableArtwork(layer.editable,move.dx,move.dy):null;
        const mask=layer.vectorMask&&layer.vectorMask.linked!==false
          ?transformLayerMask(layer.vectorMask,1,1,move.dx,move.dy):layer.vectorMask??null;
        updates.push({id,pixels,editable,mask});
      }
    }finally{current.dispose();}
    const movedPaths=new Map(updates.flatMap(update=>update.editable?.kind==='path'
      ?[[update.id,update.editable] as const]:[]));
    const first=movedPaths.entries().next().value;
    if(first){
      const dependents=await linkedBooleanUpdates(root.rootLayerIds.flatMap(id=>{
        const content=root.getLayer(id).editable;
        return content?.kind==='path'?[{id,content}]:[];
      }),first[0],first[1],movedPaths);
      for(const dependent of dependents){
        const mask=root.getLayer(dependent.id).vectorMask??null;
        updates.push({id:dependent.id,editable:dependent.content,mask,pixels:await runArtwork({
          content:dependent.content,width,height,outputWidth:width,outputHeight:height,mask})});
      }
    }
    await access.run(async()=>{
      if(!valid())throw Error('計算中に作品が変わりました。');
      const tx=artwork.begin('レイヤーの整列・均等配置');
      tx.placeRasterLayers(updates);
      for(const [id,ink] of movedInk)tx.setFillInk(id,ink);
      access.controller.lastPersistenceHandoff=tx.commit().persistence;
      return 'edit';
    });
  }};
}

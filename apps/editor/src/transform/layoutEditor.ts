import {moveEditableArtwork,transformLayerMask,type LayerId,type RasterBlockTransfer,type LayerNode,type RevisionId,type TransformBounds,type LayerMask,type LayerDeformation,type EditableArtwork,type FillInk} from '@illustro/core';
import type {ArtworkAccess} from '../artworkAccess';
import {yieldRasterTask} from '../rasterSteps';
import {runArtwork} from '../artwork/run';
import {linkedBooleanUpdates} from '../artwork/linkedBooleans';
import {centers,linePixels,transformInk} from '../fill/trajectory';
import {groupTransformPlan,composeGroupAffine,editableGroupTransform} from './groupTransform';
import {initialTransform,type Transform} from './geometry';
import {installLayoutPanel,type LayoutSource} from './layoutPanel';
import {digestLayerMask,transformLinkedMask} from './mask';
import {captureLayoutRasters,localLayoutTransform,resolvedLayoutTransform,type LayoutRegion} from './layoutRaster';
import type {AffineDetails} from './affineDetails';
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
  // A fixed reference contributes snap coordinates only. A retained
  // deformation is recomputed from its own revision, never this display.
  const fixed=(id:LayerId)=>{
    const layer=root.getLayer(id);
    return root.isLayerContentLocked(id)||root.isLayerPositionLocked(id)||
      !!(layer.baseColor||layer.deformation||layer.lineRegions||layer.imageLink);
  };
  const movable=new Set(ids.filter(id=>!fixed(id)));
  let rasters!:Awaited<ReturnType<typeof captureLayoutRasters>>;
  await access.run(async viewport=>{
    rasters=await captureLayoutRasters(artwork,head,viewport,captureIds,movable);
    return 'read';
  });
  const {width,height}=root;
  const item=(id:LayerId)=>{
    const layer=root.getLayer(id),bounds=rasters.bounds.get(id);
    if(!bounds)throw Error('「'+layer.name+'」には位置合わせできる絵がありません。');
    return {id,name:layer.name,bounds,fixed:fixed(id)};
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
        await yieldRasterTask();lastYield=performance.now();
      }
      const check=()=>{if(!valid())throw Error('変形の計算中に作品または選択が変更されました。');};
      check();
      const inkNeeded=!!layer.fillInk||layer.surface.hasMutations();
      if(!inkNeeded){
        const moved=await resolvedLayoutTransform(artwork,layer.id,revision,bounds,settings,check);
        if(moved)return {pixels:moved,ink:null};
      }
      const input=bounds?await rasters.pixels(layer.id,check):await originalTransformPixels(artwork,layer,revision);
      const region=bounds?localLayoutTransform(input,width,height,bounds,settings):undefined;
      if(region&&!inkNeeded)return {pixels:region,ink:null};
      let shown:Uint8ClampedArray;
      const details:AffineDetails={};
      if(region){
        shown=new Uint8ClampedArray(width*height*4);
        const stride=region.width*4;
        for(let y=0;y<region.height;y++)
          shown.set(region.pixels.subarray(y*stride,(y+1)*stride),((y+region.y)*width+region.x)*4);
      }else{
        runner??=createTransformPreviewRunner();
        // Fractional moves and rotations need a transformed stroke path.
        // Use the same bounded alpha calculation as single-layer editing
        // instead of sending another full RGBA path mask to a new worker.
        let path:Uint32Array|undefined;
        if(inkNeeded&&settings.interpolation!=='area'&&(settings.angle||settings.shear||settings.sx!==1||settings.sy!==1||
          !Number.isInteger(settings.dx)||!Number.isInteger(settings.dy))){
          const ink=await linePixels(artwork,layer,input,revision);
          const values=centers(artwork,layer,ink,revision);
          if(values.length)path=Uint32Array.from(values);
        }
        check();
        // Only ordinary image layers have exclusive input and need no
        // full-frame output for the separate fill trajectory.
        const result=await runner.run({pixels:input,width,height,settings,selection:null,...(path?{path}:{}),
          outputWidth:width,outputHeight:height},undefined,details,!inkNeeded,!inkNeeded);
        if('blocks' in result)return {pixels:result,ink:null};
        shown=result;
      }
      const ink=inkNeeded?await transformInk(artwork,layer,revision,input,shown,settings,null,[],details.centers):null;
      return {pixels:region??shown,ink};
    }
    return {render,dispose:()=>runner?.dispose()};
  }
  return {items,reference,width,height,valid,applyGroup:async options=>{
    if(!valid())throw Error('作品または選択レイヤーが変更されました。');
    const {settings}=groupTransformPlan(items,width,height,options);
    const transformedInk=new Map<LayerId,FillInk>();
    const changes:Array<{
      id:LayerId;pixels:Uint8ClampedArray|LayoutRegion|RasterBlockTransfer;deformation?:LayerDeformation;content?:EditableArtwork;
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
    const updates:Array<{id:LayerId;pixels:Uint8ClampedArray|LayoutRegion|RasterBlockTransfer;editable:EditableArtwork|null;mask:LayerMask|null}>=[];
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
      try{
        tx.placeRasterLayers(updates);
        for(const [id,ink] of movedInk)tx.setFillInk(id,ink);
        access.controller.lastPersistenceHandoff=tx.commit().persistence;
      }catch(error){tx.cancel();throw error;}
      return 'edit';
    });
  }};
}

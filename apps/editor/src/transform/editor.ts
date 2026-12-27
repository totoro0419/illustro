import type {LayerId,LayerDeformation} from '@illustro/core';
import type {ArtworkAccess} from '../artworkAccess';
import {selectionAsLayerMask} from '../artwork/selectionMask';
import {captureExport,type FrozenExport} from '../export/basicExport';
import {artworkPreviewPixels} from '../export/preview';
import {fillTiles} from '../fill/tileHistory';
import {centers,transformInk,linePixels} from '../fill/trajectory';
import {replayBrushPasses} from '../selection/brush';
import {boundsOfSelection} from '../selection/mask';
import type {SelectionWorkbench} from '../selection/panel';
import {pasteOver} from '../selection/pasteOver';
import type {GuideSettings} from '../strokeGuide';
import type {SimpleMacroService} from '../ui/simpleMacros';
import {moveSelection} from './affineDetails';
import {cornerMode,meshMode,type Transform} from './geometry';
import type {SnapMark} from './layout';
import {digestLayerMask,readSelectionMask,transformLinkedMask} from './mask';
import {installTransformPanel,type TransformSource,type Target} from './panel';
import {progressiveTransformPreviewSize} from './previewQuality';
import {needsTransformComposite} from './previewReplacement';
import {alphaBounds} from './quadrilateral';
import {runTransform} from './run';
import {transformTargetIsCurrent} from './sessionValidity';
import {originalTransformPixels,savedTransformSettings,transformSources} from './sources';

interface TransformTools {
  readonly selection:SelectionWorkbench;
  readonly layerBatchIds:ReadonlySet<LayerId>;
  readonly macros:SimpleMacroService|null;
  readonly guides:GuideSettings;
}

export function installTransformEditor(host:HTMLElement,access:ArtworkAccess,tools:TransformTools){
  const panel=installTransformPanel(host,
    (target,fromVisible)=>captureTransform(access,tools,target,()=>panel.publishing(),fromVisible),
    ()=>bake(access),()=>addAbove(access),remove=>changeEnabled(access,remove));
  return panel;
}

// One source owns a frozen input and its mutable commit stamp. The panel
// controls pointer lifetime and cancellation, this closure owns document edits.
async function captureTransform(access:ArtworkAccess,tools:TransformTools,target:Target,publishing:()=>void,fromVisible=false):Promise<TransformSource>{
  const {selection:selectionPanel,layerBatchIds}=tools;
  const artwork=access.controller.document,head=artwork.head,layer=access.controller.selectedLayer;
  const {width,height}=artwork.root;
  const drawing=access.drawing,activeSelection=selectionPanel.active()??null;
  if(!drawing)throw Error('作品を開いてください。');
  const sources=transformSources(artwork);
  // Already masked pasted pixels follow the outline without applying feathering twice.
  const placement=sources.placement(head,layer.id,activeSelection);
  const copied=target==='layer'?placement.copied:null;
  const floating=target==='layer'?placement.floating:undefined;
  // A saved transform's source predates later drawing. A new move must
  // include those pixels in both the drag frame and the committed image.
  const rebase=target==='layer'&&!!layer.deformation&&(fromVisible||
    // Once the moved mask has been cleared or replaced, move the visible
    // layer as a whole. Never resurrect an old selection from its transform.
    (!!layer.deformation.selection&&(!activeSelection||!sources.followsMove(head,activeSelection)))||
    !!layer.deformation.postPaint?.length||artwork.rasterReplayPlan(head).operations.some(
      op=>op.kind==='brush.stroke'&&op.targetEntityIds[0]===layer.id));
  const saved=target==='layer'&&!rebase?layer.deformation:null;
  if(target!=='layer'&&!activeSelection)throw Error('先に範囲を選択してください。');
  if(target!=='boundary'&&(layer.baseColor==='white'||layer.editable||layer.imageLink||artwork.root.isLayerContentLocked(layer.id)||artwork.root.isLayerPositionLocked(layer.id)))
    throw Error('変形できる描画用レイヤーを選び、位置と内容のロックを解除してください。');
  const sourceRevision=saved?.sourceRevision??head;
  const original=artwork.revision(sourceRevision).root.getLayer(saved?.sourceLayerId??layer.id);
  const selection=saved?.selection?readSelectionMask(saved.selection,width,height):target==='layer'?null:activeSelection;
  let pixels:Uint8Array|undefined;
  let stage:TransformSource['stage'];
  const marks={x:[] as SnapMark[],y:[] as SnapMark[]};
  await access.run(async viewport=>{
    if(target==='boundary'&&activeSelection){
      pixels=new Uint8Array(width*height*4);
      for(let i=0;i<activeSelection.alpha.length;i++){pixels[i*4]=255;pixels[i*4+1]=155;pixels[i*4+3]=activeSelection.alpha[i]!;}
    }else if(floating){
      if(fromVisible&&floating.initial){
        const top=await runTransform({pixels:floating.top,width,height,settings:floating.initial,selection:null,
          outputWidth:width,outputHeight:height});
        pixels=new Uint8Array(top.buffer);
      }else pixels=floating.top;
    }
    else if(saved)pixels=await originalTransformPixels(artwork,original,sourceRevision);
    else {
      pixels=layer.surface.hasMutations()?(await viewport.captureDocumentLayers(new Set([layer.id]))).get(layer.id)
        :artwork.readBaseRasterPixels(layer.id,head);
      if(pixels&&target==='layer')sources.rememberOriginal(head,layer.id,pixels,width,height);
    }
    if(target!=='boundary')stage=await viewport.prepareTransformStage(layer.id);
    const otherLayers=artwork.root.rootLayerIds.filter(id=>id!==layer.id&&layerBatchIds.has(id));
    if(otherLayers.length){
      const frames=await viewport.captureDocumentLayers(new Set(otherLayers));
      for(const [id,rgba] of frames){
        const outline=alphaBounds(rgba,width,height),name=artwork.root.getLayer(id).name;
        if(!outline)continue;
        for(const value of [outline.x,outline.x+outline.width/2,outline.x+outline.width])marks.x.push({value,name});
        for(const value of [outline.y,outline.y+outline.height/2,outline.y+outline.height])marks.y.push({value,name});
      }
    }
    return 'read';
  });
  if(!pixels)throw Error('変形する絵を読み込めません。');
  // A floating paste contains only the pasted pixels, not the previous composite.
  const inputRaster=pixels;
  const initialRaster=!floating&&!saved&&target!=='boundary'?pixels:null;
  const knownBounds=selection&&selection===selectionPanel.active()?selectionPanel.activeBounds?.():undefined;
  const bounds=saved?.bounds??(selection?(knownBounds===undefined?boundsOfSelection(selection):knownBounds):alphaBounds(pixels,width,height))??{x:0,y:0,width,height};
  const linkedMask=Boolean(!floating&&(saved?saved.linkedMask:target==='layer')&&layer.vectorMask&&layer.vectorMask.linked!==false);
  let previewScene:FrozenExport|undefined;
  // A preview is not an edit. Immutable layer snapshots identify real
  // target mutations while allowing unrelated document revisions.
  const stamp={drawing,artwork,layer,width,height,selection:activeSelection,target};
  const continuousAffine=target!=='boundary'&&!floating&&!linkedMask&&!saved?.postPaint?.length;
  let centerInput:Promise<Uint32Array>|undefined;
  let committedHead=head;
  let encodedSelection=saved?.selection;
  let priorRaster=initialRaster;
  const valid=()=> (!copied||selectionPanel.active()===stamp.selection)&&transformTargetIsCurrent(stamp,{
    drawing:access.drawing,artwork:access.controller.document,selectedLayerId:access.controller.selectedLayerId,
    selection:selectionPanel.active()??null
  });
  if(!valid())throw Error('読み込み中に変形する対象が変わりました。変形を開始し直してください。');
  return {
    lineCenters:()=>centerInput??=linePixels(artwork,original,inputRaster,sourceRevision)
      .then(ink=>Uint32Array.from(centers(artwork,original,ink,sourceRevision))),
    continuousAffine,width,height,bounds,name:layer.name,copy:!!copied,...(copied?{outline:copied}:{}),
    ...(floating?{...(!fromVisible&&floating.initial?{initial:floating.initial}:{}),underlay:(image:Uint8ClampedArray,w:number,h:number)=>pasteOver(image,floating.base,width,height,w,h)}:{}),
    pixels,selection:target==='boundary'?null:selection,drawing,valid,objectSnap:marks,originalAlphaLocked:!!original.alphaLocked,...(layer.vectorMask?{maskLink:linkedMask}:{}),
    ...(stage?{stage}:{}),
    motionMask:(linkedMask&&saved?original.vectorMask:layer.vectorMask)??null,
    ...(needsTransformComposite(artwork.root,layer.id,target)?{compositePreview:async(settings:Transform,originalPixels:Uint8Array,signal:AbortSignal)=>{
      signal.throwIfAborted();
      if(!valid())throw Error('作品が変わったため変形の確認表示を終了しました。');
      previewScene??=captureExport(artwork,undefined,head);
      // Calculate final layer pixels off-thread only after a pause in handle
      // movement. Composite all layers tile by tile, then shrink the result.
      const result=await runTransform({pixels:originalPixels,width,height,settings,selection,
        outputWidth:width,outputHeight:height,...(saved?.postPaint?{postPaint:saved.postPaint}:{})},signal);
      if(floating)pasteOver(result,floating.base,width,height);
      const sourceMask=saved?original.vectorMask:layer.vectorMask;
      const mask=linkedMask&&sourceMask?transformLinkedMask(sourceMask,settings,width,height):layer.vectorMask;
      const surfaceId=layer.surface.descriptor.surfaceId;
      const scene={...previewScene,layers:previewScene.layers.map(item=>item.surfaceId===surfaceId
        ?{...item,...(mask?{mask}:{})}:item)};
      const rect=drawing.viewportRect;
      const {width:w,height:h}=progressiveTransformPreviewSize(width,height,rect.width,rect.height,window.devicePixelRatio,drawing.viewState?.zoom);
      const composite=await artworkPreviewPixels(scene,w,h,{replacement:{surfaceId,pixels:result},signal});
      if(!composite||!valid())throw Error('変形の重なりを表示できませんでした。');
      return new ImageData(new Uint8ClampedArray(composite),w,h);
    }}:{}),
    guides:tools.guides.enabled?{
      x:[{value:tools.guides.x??0,name:'定規の基準 X'}],y:[{value:tools.guides.y??0,name:'定規の基準 Y'}]
    }:null,
    ...(saved?{initial:savedTransformSettings(saved),postPaint:saved.postPaint??[]}:{}),
    apply:async(settings,result,editedOriginal,details)=>{
      if(!valid())throw Error('変形を開始したときの対象から変更されています。');
      if(target==='boundary'){
        const alpha=new Uint8Array(width*height);
        for(let i=0;i<alpha.length;i++)alpha[i]=result[i*4+3]!;
        selectionPanel.replaceActive({width,height,alpha});
        return;
      }
      const mode=settings.mode;
      if(saved&&mode!=='affine'&&!cornerMode(mode)&&!meshMode(mode)&&mode!=='liquify')throw Error('元の絵と後から描いた線を保つには、移動・四隅・網・囲い・ゆがみを選んでください。');
      if(linkedMask&&saved?.maskDigest&&layer.vectorMask&&await digestLayerMask(layer.vectorMask)!==saved.maskDigest)
        throw Error('変形後にマスクを編集しています。編集したマスクを保つには、マスクのリンクを外してから変形してください。');
      const sourceMask=saved?original.vectorMask:layer.vectorMask;
      const mask=linkedMask&&sourceMask?transformLinkedMask(sourceMask,settings,width,height):null;
      const maskDigest=mask?await digestLayerMask(mask):null;
      let deformation:LayerDeformation|null=null;
      if(mode==='affine'||cornerMode(mode)||meshMode(mode)||mode==='liquify'){
        const base={version:1 as const,sourceRevision,bounds,interpolation:settings.interpolation,linkedMask,
          ...(saved?.sourceLayerId?{sourceLayerId:saved.sourceLayerId}:{}),
          ...(saved?.postPaint?{postPaint:saved.postPaint}:{}),
          selection:encodedSelection??(target==='selected'&&selection?(encodedSelection=selectionAsLayerMask(selection)):null),
          ...(maskDigest?{maskDigest}:{})
        };
        deformation=encodeDeformation(settings,base);
      }
      const moved=copied?details?.selection??moveSelection(copied,settings):selection&&activeSelection&&(target==='selected'||saved?.selection&&sources.followsMove(head,activeSelection))
        ?details?.selection??moveSelection(selection,settings,saved?undefined:bounds):null;
      const pixels=saved?.postPaint?.length?await replayBrushPasses(saved.postPaint,width,height,new Uint8Array(result)):result;
      const movedInk=floating?null:await transformInk(artwork,original,sourceRevision,inputRaster,pixels,settings,selection,saved?.postPaint,details?.centers,details?.signal);
      // A new drag can already be underway when the previous image arrives.
      // Never replace the pointer owner or commit against another document.
      while(continuousAffine&&drawing.inputActive&&valid()&&!details?.signal?.aborted)await new Promise<void>(resolve=>setTimeout(resolve,12));
      details?.signal?.throwIfAborted();
      await access.run(async()=>{
        if(!valid())throw Error('作品が変更されました。');
        details?.signal?.throwIfAborted();
        if(details?.signal)publishing();
        const previousHead=artwork.head;
        const previousSelection=stamp.selection;
        const tx=artwork.begin(target==='selected'?'選択した絵を変形':'レイヤーを変形');
        if(floating)tx.replaceLayerRaster(layer.id,pasteOver(result,floating.base,width,height));
        else if(rebase)tx.replaceLayerRaster(layer.id,pixels,undefined,undefined,deformation);
        else if(deformation)tx.replaceLayerDeformation(layer.id,pixels,deformation);
        else tx.replaceLayerRaster(layer.id,pixels);
        if(details?.steps)tx.setAffineRun(Object.freeze({steps:details.steps}));
        if(mask)tx.setVectorLayerMask(layer.id,mask);
        if(movedInk)tx.setFillInk(layer.id,movedInk);
        if(editedOriginal)tx.replaceDeformationOriginal(layer.id,editedOriginal,original.vectorMask??null);
        access.controller.lastPersistenceHandoff=tx.commit().persistence;
        if(priorRaster&&previousHead===committedHead&&!mask&&!editedOriginal&&pixels instanceof Uint8ClampedArray){
          const delta=fillTiles(priorRaster,pixels,width,height);
          if(delta)drawing.rememberRasterChange(previousHead,artwork.head,layer.surface.descriptor.surfaceId,delta);
        }
        if(floating)sources.movedPaste(floating,artwork.head,settings,inputRaster);
        if(continuousAffine){
          stamp.layer=artwork.root.getLayer(layer.id);
          committedHead=artwork.head;
          priorRaster=new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength);
        }
        if(moved&&previousSelection){
          stamp.selection=moved;
          selectionPanel.replaceActive(moved,details?.bounds);
          sources.moved(artwork.head,previousSelection,moved,details?.steps?.length?copied:null);
        }
        tools.macros?.recordArtwork(()=>target==='layer'&&deformation?.mode==='affine'&&!deformation.postPaint?.length
          ?{kind:'affine',affine:deformation.affine}:null);
        return 'edit';
      });
    }
  };
}
async function bake(access:ArtworkAccess){
  const artwork=access.controller.document,head=artwork.head,layer=access.controller.selectedLayer;
  if(!layer.deformation)throw Error('再編集できる変形を保持したレイヤーを選んでください。');
  await access.run(async()=>{
    if(access.controller.document!==artwork||artwork.head!==head||access.controller.selectedLayer.id!==layer.id)
      throw Error('選んだレイヤーが変更されました。');
    const tx=artwork.begin('変形を画像に焼き込む');
    tx.bakeLayerDeformation(layer.id);
    access.controller.lastPersistenceHandoff=tx.commit().persistence;
    return 'edit';
  });
}
async function addAbove(access:ArtworkAccess){
  const artwork=access.controller.document,head=artwork.head,reference=access.controller.selectedLayer.id;
  await access.run(async()=>{
    if(access.controller.document!==artwork||artwork.head!==head||access.controller.selectedLayer.id!==reference)
      throw Error('選んだレイヤーが変わりました。');
    const tx=artwork.begin('変形の上に描くレイヤーを追加');
    const id=tx.addRasterLayerAbove(reference);
    tx.renameLayer(id,'変形の上に描くレイヤー');
    access.controller.lastPersistenceHandoff=tx.commit().persistence;
    access.controller.selectLayer(id);return 'edit';
  });
}
async function changeEnabled(access:ArtworkAccess,remove:boolean){
  const artwork=access.controller.document,head=artwork.head,layer=access.controller.selectedLayer,saved=layer.deformation;
  if(!saved)throw Error('再編集できる変形を持つレイヤーを選んでください。');

  const original=artwork.revision(saved.sourceRevision).root.getLayer(saved.sourceLayerId??layer.id);
  const {width,height}=artwork.root;
  const settings=savedTransformSettings(saved),enable=!remove&&saved.enabled===false;
  const linked=!!(saved.linkedMask&&layer.vectorMask?.linked!==false&&original.vectorMask);
  if(linked&&saved.maskDigest&&layer.vectorMask&&await digestLayerMask(layer.vectorMask)!==saved.maskDigest)
    throw Error('変形後にマスクを編集しています。現在のマスクを保つにはリンクを外してください。');
  const mask=linked&&original.vectorMask?(enable?transformLinkedMask(original.vectorMask,settings,width,height):original.vectorMask):null;
  const digest=mask?await digestLayerMask(mask):undefined;
  const before=await originalTransformPixels(artwork,original,saved.sourceRevision);
  const selection=saved.selection?readSelectionMask(saved.selection,width,height):null;
  const transformed=enable?new Uint8Array(await runTransform({pixels:before,width,height,settings,
    selection,outputWidth:width,outputHeight:height})):before;
  const pixels=await replayBrushPasses(saved.postPaint??[],width,height,transformed);
  const toggledInk=await transformInk(artwork,original,saved.sourceRevision,before,pixels,enable?settings:null,
    selection,saved.postPaint);
  await access.run(async()=>{
    if(access.controller.document!==artwork||artwork.head!==head||access.controller.selectedLayer.id!==layer.id)
      throw Error('作品が変更されました。');
    const tx=artwork.begin(remove?'変形のみを取り除く':enable?'変形を有効にする':'変形を無効にする');
    tx.replaceLayerDeformation(layer.id,pixels,remove?null:{...saved,enabled:enable,...(digest?{maskDigest:digest}:{})});
    tx.setFillInk(layer.id,toggledInk);
    if(mask)tx.setVectorLayerMask(layer.id,mask);
    access.controller.lastPersistenceHandoff=tx.commit().persistence;return 'edit';
  });
  return remove?'元の絵に戻して変形を外しました。':enable?'変形を表示しました。':'変形を隠しました。設定と元の絵は保存されています。';
}

function encodeDeformation(settings:Transform,base:Omit<LayerDeformation,'mode'>):LayerDeformation|null{
  const {mode,quadrilateral}=settings;
  if(mode==='affine'){
    const {dx,dy,sx,sy,angle,shear,cx,cy}=settings;
    return {...base,mode,affine:{dx,dy,sx,sy,angle,shear,cx,cy}};
  }
  if(cornerMode(mode)&&quadrilateral)return {...base,mode,corners:quadrilateral.corners};
  if(meshMode(mode)&&settings.mesh)return {...base,mode,mesh:settings.mesh.controls};
  if(mode==='liquify')return {...base,mode,strokes:settings.liquify??[]};
  return null;
}

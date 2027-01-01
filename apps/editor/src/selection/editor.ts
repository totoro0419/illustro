import type {CoreDocument,LayerId,RevisionId} from '@illustro/core';
import type {ArtworkAccess} from '../artworkAccess';
import {captureExport,renderFrozenArtwork} from '../export/basicExport';
import type {installFillPanel} from '../fill/panel';
import {appChoose} from '../ui/appDialogs';
import type {ArtworkClipboard} from './clipboard';
import type {CombineMode,MaskData} from './mask';
import {installSelectionWorkbench,type SelectionWorkbench} from './panel';

type SelectionUI={ready:()=>boolean;busy:()=>boolean;onMaskChanged:()=>void};

export function installSelectionEditor(access:ArtworkAccess,clipboard:ArtworkClipboard,ui:SelectionUI){
  return installSelectionWorkbench({
    getSurface:()=>ui.ready()?access.drawing:null,
    getDocument:()=>{
      if(!ui.ready())return null;
      const {documentId:id,width,height}=access.controller.document.root;
      return {id,width,height};
    },
    onMaskChanged:mask=>{
      clipboard.setSelectionMask(mask);
      ui.onMaskChanged();
    },
    capturePixels:source=>capturePixels(access,ui,source),
    moveContent:(dx,dy)=>access.run(async drawing=>{
      await clipboard.moveContent(access.controller,drawing,dx,dy);
      return 'edit';
    })
  });
}

async function capturePixels(access:ArtworkAccess,ui:SelectionUI,source:'merged'|'layer'){
  const drawing=access.drawing,artwork=access.controller.document,revision=artwork.head;
  const layerId=source==='layer'?access.controller.selectedLayerId:null;
  if(!ui.ready()||!drawing||drawing.busy||drawing.inputActive||ui.busy())
    throw Error('描画が終わってから色による選択を実行してください。');
  const width=artwork.root.width,height=artwork.root.height;
  let result:Uint8Array|Uint8ClampedArray;
  if(!layerId)result=await renderFrozenArtwork(captureExport(artwork));
  else{
    const captured=await drawing.captureDocumentLayers(new Set([layerId]));
    const bytes=captured.get(layerId);
    if(!bytes)throw Error('選んだレイヤーを読み込めませんでした。');
    result=bytes;
  }
  if(drawing!==access.drawing||artwork!==access.controller.document||artwork.head!==revision||
    (layerId&&access.controller.selectedLayerId!==layerId))
    throw Error('計算中に作品が変更されました。もう一度選択してください。');
  if(result.length!==width*height*4)throw Error('作品の画素が不足しています。');
  return new Uint8ClampedArray(result);
}

// The fill panel owns the last unclaimed result. Once taken, follow only that
// mask and revision. Do not retain a previous document or an image-sized mask.
export function paintedAreaActions(access:ArtworkAccess,selection:SelectionWorkbench,
  fillPanel:Pick<ReturnType<typeof installFillPanel>,'canUseArea'|'takeArea'>,
  chooseTool:(tool:string)=>void,status:HTMLElement){
  let area:{doc:WeakRef<CoreDocument>;head:RevisionId;layer:LayerId;mask:WeakRef<MaskData>}|null=null;
  function valid(){
    const {document:doc,selectedLayerId}=access.controller;
    return !!area&&area.doc.deref()===doc&&doc.head===area.head&&area.layer===selectedLayerId&&area.mask.deref()===selection.active();
  }
  async function use(id:string,fromFill:boolean){
    if(fromFill&&fillPanel.canUseArea()){
      const prior=selection.active(),doc=access.controller.document,head=doc.head,layer=access.controller.selectedLayerId;
      let mode:CombineMode='replace';
      if(prior){
        const value=await appChoose('今の選択範囲と組み合わせる',[
          {value:'replace',label:'置換'},{value:'add',label:'追加'},{value:'subtract',label:'削る'},
          {value:'intersect',label:'共通'},{value:'xor',label:'重なり除外'}]);
        if(!value||prior!==selection.active()||!fillPanel.canUseArea()||
          doc!==access.controller.document||head!==doc.head||layer!==access.controller.selectedLayerId)return;
        mode=value as CombineMode;
      }
      fillPanel.takeArea(mode);
      const mask=selection.active();
      area=mask?{doc:new WeakRef(doc),head,layer,mask:new WeakRef(mask)}:null;
    }else if(!valid())return;
    if(id==='moveFill')chooseTool('move');
    else if(id==='pour')chooseTool('gradient');
    else if(id==='mask'){chooseTool('paint');status.textContent='塗った面を選択しました。';}
    else{
      const light=id==='light',label=light?'光':'影',doc=access.controller.document,head=doc.head,layer=access.controller.selectedLayerId;
      await access.run(async()=>{
        if(doc!==access.controller.document||head!==doc.head||access.controller.selectedLayerId!==layer)throw Error('レイヤーが変わりました。');
        const tx=doc.begin(label+'を塗った面に追加');
        const added=tx.addRasterLayerAbove(layer);tx.renameLayer(added,label);
        tx.setLayerBlend(added,{mode:light?'screen':'multiply',space:'encoded',seed:1});
        access.controller.lastPersistenceHandoff=tx.commit().persistence;access.controller.selectLayer(added);return 'edit';
      });
      chooseTool('paint');status.textContent=label+'のレイヤーを追加しました。塗った面を選択中です。';
    }
  }
  return {use,valid};
}

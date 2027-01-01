import {liveText} from '../ui/liveText';
import {LAYER_BLEND_MODES,type CoreDocument,type LayerComp,type LayerId,type LayerBlendMode} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import {layerBlendNames} from '../ui/layerBlendDialog';
import {byId,type LayerHost} from './listState';

export function installLayerProperties(host:LayerHost){
  const {changeLayer,renderLayers}=host;
  // Both the inline list editor and the detailed field use one safe commit path.
  let layerRenameGeneration=0;
  async function renameLayerSafely(id:LayerId,name:string):Promise<boolean>{
    const artwork=host.controller.document,request=++layerRenameGeneration;
    if(!name.trim()||!artwork.root.hasLayer(id)){
      byId('status').textContent='名前を変更するレイヤーが見つからないか、名前が空です。';
      return false;
    }
    const startAt=performance.now();
    while(artwork===host.controller.document&&artwork.root.hasLayer(id)&&
      (host.surface?.busy||host.busy)){
      if(request!==layerRenameGeneration)return false;
      if(performance.now()-startAt>8000){
        byId('status').textContent='レイヤー名をまだ保存できません。描画処理が終わってから再度確定してください。';
        return false;
      }
      byId('status').textContent='描画処理が終わるとレイヤー名を変更します。';
      await new Promise<void>(resolve=>setTimeout(resolve,50));
    }
    if(request!==layerRenameGeneration||artwork!==host.controller.document||!artwork.root.hasLayer(id))return false;
    changeLayer('レイヤー名を変更しました。',tx=>tx.renameLayer(id,name));
    return artwork.root.getLayer(id).name===name;
  }

  type OpacityPreview={document:CoreDocument;layerId:LayerId;surface:BrushSurface;original:number;sent:boolean};
  let opacityPreview:OpacityPreview|null=null;
  function ownsPreview(preview:OpacityPreview){
    return host.documentReady&&preview.document===host.controller.document&&preview.surface===host.surface&&
      preview.layerId===host.controller.selectedLayerId&&preview.original===host.controller.selectedLayer.opacity;
  }
  let opacityPreviewFrame=0;

  function clearLayerOpacityPreview(){
    cancelAnimationFrame(opacityPreviewFrame);
    opacityPreviewFrame=0;
    if(opacityPreview?.sent)opacityPreview.surface.setLayerOpacityPreview();
    opacityPreview=null;
  }

  let layerCompComparison:{surface:BrushSurface;id:LayerId}|null=null;

  function selectedLayerComp(){
    const id=byId<HTMLSelectElement>('layerCompList').value;
    return host.controller.document.root.layerComps.find(comp=>comp.id===id);
  }
  function stopLayerCompComparison(){
    layerCompComparison?.surface.setLayerCompPreview(null);
    layerCompComparison=null;
  }
  function renderLayerComps(){
    const list=byId<HTMLSelectElement>('layerCompList'),previous=list.value,root=host.controller.document.root;
    const comps=root.layerComps;
    if(list.length!==comps.length||comps.some((c,i)=>list.options[i]!.value!==c.id||list.options[i]!.textContent!==c.name)){
      list.replaceChildren(...comps.map(comp=>new Option(comp.name,comp.id)));
      if(comps.some(comp=>comp.id===previous))list.value=previous;
    }
    const comp=selectedLayerComp();
    if(layerCompComparison&&(layerCompComparison.surface!==host.surface||layerCompComparison.id!==comp?.id))stopLayerCompComparison();
    for(const id of ['layerCompCompare','layerCompApply','layerCompUpdate','layerCompDelete']){
      const button=byId<HTMLButtonElement>(id),disabled=!host.documentReady||!comp;
      if(button.disabled!==disabled)button.disabled=disabled;
    }
    const save=byId<HTMLButtonElement>('layerCompSave');
    if(save.disabled===host.documentReady)save.disabled=!host.documentReady;
    const compare=byId<HTMLButtonElement>('layerCompCompare');
    const pressed=String(!!layerCompComparison);
    if(compare.ariaPressed!==pressed)compare.ariaPressed=pressed;
    liveText(compare.lastChild?.nodeType===3?compare.lastChild:compare,layerCompComparison?'比較を終了':'比較');
    const saved=new Set(comp?.layers.map(layer=>layer.id));
    const deleted=comp?.layers.filter(layer=>!root.hasLayer(layer.id)).length??0;
    const added=comp?root.rootLayerIds.filter(id=>!saved.has(id)).length:0;
    const attributes=comp?[comp.saveVisibility?'表示':'',comp.saveOpacity?'不透明度':'',comp.saveBlend?'合成モード':''].filter(Boolean).join('・'):'';
    liveText(byId('layerCompStatus'),comp
      ?attributes+(deleted||added?'。削除済み '+deleted+'枚、追加 '+added+'枚は適用対象外。':'')
      :'保存した表示案はありません。');
  }
  function saveLayerComp(comp?:LayerComp){
    const name=byId<HTMLInputElement>('layerCompName').value.trim();
    const visibility=byId<HTMLInputElement>('layerCompVisibility').checked;
    const opacity=byId<HTMLInputElement>('layerCompOpacity').checked;
    const blend=byId<HTMLInputElement>('layerCompBlend').checked;
    stopLayerCompComparison();
    changeLayer(comp?'表示案を更新しました。':'表示案を保存しました。',tx=>tx.saveLayerComp(name||comp?.name||'',visibility,opacity,comp?.id,blend));
  }
  function loadLayerCompFields(){
    const comp=selectedLayerComp();
    const name=byId<HTMLInputElement>('layerCompName');
    name.value=comp?.name??'';
    byId<HTMLInputElement>('layerCompVisibility').checked=comp?.saveVisibility??true;
    byId<HTMLInputElement>('layerCompOpacity').checked=comp?.saveOpacity??true;
    byId<HTMLInputElement>('layerCompBlend').checked=comp?!!comp.saveBlend:true;
  }

  byId<HTMLSelectElement>('layerCompList').onchange=()=>{
    stopLayerCompComparison();
    loadLayerCompFields();
    renderLayerComps();
  };
  byId<HTMLButtonElement>('layerCompCompare').onclick=()=>{
    const comp=selectedLayerComp(),drawing=host.surface;
    if(!comp||!drawing||drawing.busy||host.busy)return;
    if(layerCompComparison)stopLayerCompComparison();
    else{
      drawing.setSoloLayer(null);
      drawing.setLayerCompPreview(comp);
      layerCompComparison={surface:drawing,id:comp.id};
    }
    renderLayers();
  };
  byId<HTMLButtonElement>('layerCompSave').onclick=()=>saveLayerComp();
  byId<HTMLButtonElement>('layerCompUpdate').onclick=()=>{
    const comp=selectedLayerComp();
    if(comp)saveLayerComp(comp);
  };
  byId<HTMLButtonElement>('layerCompApply').onclick=()=>{
    const comp=selectedLayerComp();
    if(!comp)return;
    stopLayerCompComparison();
    changeLayer('表示案を適用しました。',tx=>tx.applyLayerComp(comp.id));
  };
  byId<HTMLButtonElement>('layerCompDelete').onclick=async()=>{
    const comp=selectedLayerComp();
    if(!comp)return;
    stopLayerCompComparison();
    changeLayer('表示案を削除しました。',tx=>tx.deleteLayerComp(comp.id));
  };
  byId<HTMLButtonElement>('layerSoloToggle').onclick=()=>{
    if(!host.surface||!host.documentReady||host.busy)return;
    if(host.surface.busy){
      byId('status').textContent='描画が終わってから単独表示を切り替えてください。';
      return;
    }
    stopLayerCompComparison();
    host.surface.setSoloLayer(host.surface.inspectedLayer?null:host.controller.selectedLayerId);
    renderLayers();
  };

  const blendChoice=byId<HTMLSelectElement>('layerBlendChoice');
  blendChoice.replaceChildren(...LAYER_BLEND_MODES.map(mode=>new Option(layerBlendNames[mode],mode)));
  blendChoice.onchange=()=>applyLayerBlend(blendChoice.value as LayerBlendMode);
  function applyLayerBlend(mode:LayerBlendMode){
    const layer=host.controller.selectedLayer;
    if(!LAYER_BLEND_MODES.includes(mode)||blendChoice.disabled)return;
    changeLayer('合成モードを'+layerBlendNames[mode]+'に変更しました。',tx=>tx.setLayerBlend(layer.id,{
      ...(layer.blend??{space:'encoded',seed:parseInt(layer.id.slice(-8),16)>>>0}),mode,
    }));
  };
  let nameOwner:CoreDocument|null=null;
  const layerNameField=byId<HTMLInputElement>('selectedLayerName');
  layerNameField.onchange=()=>{
    // Preserve the original ID across list redraws and slow stroke commits.
    const id=layerNameField.dataset.layerId as LayerId|undefined;
    if(!id||nameOwner!==host.controller.document||!host.controller.document.root.hasLayer(id)){
      byId('status').textContent='名前を変更するレイヤーが見つかりません。';return;
    }
    const name=layerNameField.value.trim(),artwork=host.controller.document;
    if(!name){
      layerNameField.value=artwork.root.getLayer(id).name;
      byId('status').textContent='レイヤー名を入力してください。';return;
    }
    void renameLayerSafely(id,name).then(saved=>{
      if(artwork!==host.controller.document||!artwork.root.hasLayer(id))return;
      layerNameField.value=host.controller.selectedLayerId===id?artwork.root.getLayer(id).name:host.controller.selectedLayer.name;
      if(host.controller.selectedLayerId!==id)layerNameField.dataset.layerId=host.controller.selectedLayerId;
      if(!saved&&artwork.root.getLayer(id).name!==name&&!(byId('status').textContent??'').includes('できません'))
        byId('status').textContent='変更を反映できませんでした。前の操作が終わってからもう一度確定してください。';
    }).catch(error=>{byId('status').textContent='レイヤー名を変更できませんでした。'+String(error);});
  };
  layerNameField.onkeydown=event=>{
    if(event.key!=='Enter'&&event.key!=='Escape')return;
    event.stopPropagation();
    if(event.isComposing||event.keyCode===229)return;
    if(event.key==='Enter'){event.preventDefault();layerNameField.blur();}
    if(event.key==='Escape'){
      event.preventDefault();layerRenameGeneration++;
      const id=layerNameField.dataset.layerId as LayerId|undefined;
      if(id&&host.controller.document.root.hasLayer(id))
        layerNameField.value=host.controller.document.root.getLayer(id).name;
      layerNameField.blur();
    }
  };
  const layerOpacityInput=byId<HTMLInputElement>('layerOpacity');
  const opacityValue=byId('layerOpacityValue');
  const showOpacity=()=>{
    const text=layerOpacityInput.value+'%';
    liveText(opacityValue,text);
  };
  layerOpacityInput.oninput=()=>{
    showOpacity();
    if(!host.surface||!host.documentReady)return;
    if(!opacityPreview)opacityPreview={document:host.controller.document,layerId:host.controller.selectedLayerId,
      surface:host.surface,original:host.controller.selectedLayer.opacity,sent:false};
    if(opacityPreviewFrame)return;
    opacityPreviewFrame=requestAnimationFrame(()=>{
      opacityPreviewFrame=0;
      const preview=opacityPreview;
      if(!preview||!ownsPreview(preview)||preview.surface.busy||host.busy)return;
      preview.sent=true;
      preview.surface.setLayerOpacityPreview({layerId:preview.layerId,opacity:layerOpacityInput.valueAsNumber/100});
    });
  };
  function cancelOpacity(){clearLayerOpacityPreview();renderLayers();}
  layerOpacityInput.onchange=()=>{
    const preview=opacityPreview;
    if(preview&&!ownsPreview(preview)){cancelOpacity();return;}
    cancelAnimationFrame(opacityPreviewFrame);
    opacityPreviewFrame=0;opacityPreview=null;
    const next=layerOpacityInput.valueAsNumber/100;
    const {id,opacity}=host.controller.selectedLayer;
    // A late change after cancellation must not round another layer's
    // fractional opacity just because the compact slider shows whole %.
    if(!preview&&layerOpacityInput.valueAsNumber===Math.round(opacity*100))return;
    if(next!==opacity)changeLayer('レイヤーの不透明度を変更しました。',tx=>tx.setLayerOpacity(id,next));
    if(preview?.sent&&ownsPreview(preview))preview.surface.setLayerOpacityPreview();
  };
  layerOpacityInput.onpointercancel=cancelOpacity;
  layerOpacityInput.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();cancelOpacity();}};

  function renderProperties(selectedName:string,hasLayer:boolean){
    const {controller}=host,{root}=controller.document,selectedLayer=controller.selectedLayer;
    const tagField=byId<HTMLSelectElement>('selectedLayerTag');
    const excludeInk=byId<HTMLInputElement>('excludeInk');
    excludeInk.checked=!!selectedLayer.fillInk?.excluded;
    if(excludeInk.disabled===hasLayer)excludeInk.disabled=!hasLayer;
    const changed=tagField.value!==(selectedLayer.colorTag??'')||tagField.disabled===hasLayer;
    if(changed){
      tagField.value=selectedLayer.colorTag??'';
      tagField.disabled=!hasLayer;
      tagField.dispatchEvent(new Event('layer-tag-sync'));
    }
    // An unrelated panel redraw may run between input and change. Keep
    // the pending value only while its document, target and basis match.
    if(!opacityPreview||!hasLayer||!ownsPreview(opacityPreview)){
      clearLayerOpacityPreview();
      const value=String(Math.round(selectedLayer.opacity*100));
      if(layerOpacityInput.value!==value)layerOpacityInput.value=value;
      showOpacity();
    }
    if(layerOpacityInput.disabled===hasLayer)layerOpacityInput.disabled=!hasLayer;
    const nameField=byId<HTMLInputElement>('selectedLayerName');
    // Keep the original edit target while focus remains in the input.
    // Switching selected layers must not silently redirect a pending rename.
    if(nameOwner!==controller.document||document.activeElement!==nameField){
      nameOwner=controller.document;
      if(nameField.value!==selectedName)nameField.value=selectedName;
      if(nameField.dataset.layerId!==selectedLayer.id)nameField.dataset.layerId=selectedLayer.id;
    }
    if(nameField.disabled===hasLayer)nameField.disabled=!hasLayer;
    const blendButton=byId<HTMLButtonElement>('layerBlendMode');
    const mode=selectedLayer.blend?.mode??'normal',blendName=layerBlendNames[mode];
    const disabled=!hasLayer||selectedLayer.baseColor==='white'||root.isLayerLocked(selectedLayer.id);
    if(blendChoice.disabled!==disabled)blendChoice.disabled=disabled;
    if(blendButton.disabled!==disabled)blendButton.disabled=disabled;
    if(blendChoice.value!==mode)blendChoice.value=mode;
    if(blendButton.ariaLabel!=='合成モード '+blendName)blendButton.ariaLabel='合成モード '+blendName;
    liveText(blendButton,blendName);
  }

  return {renderProperties,renameLayerSafely,renderLayerComps,stopLayerCompComparison,
    applyLayerBlend,get blendDisabled(){return blendChoice.disabled;},
    cancel(){
      clearLayerOpacityPreview();
      stopLayerCompComparison();
    }
  };
}

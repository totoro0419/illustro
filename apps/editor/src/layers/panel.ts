import {liveText} from '../ui/liveText';
import {explainFiltering,explainAccess} from '../ui/accessReasons';
import {LAYER_COLOR_TAGS,parseLayerColorTag,type CoreDocument,type LayerId} from '@illustro/core';
import {appChoose} from '../ui/appDialogs';
import {installLayerGroups} from './groups';
import {installLayerProperties} from './properties';
import {installLayerRows,layerListing,type RowHost} from './rows';
import {byId,layerTagNames,LayerListState} from './listState';

type PanelHost=RowHost&{
  openBatchTransform:(mode?:'group'|'align'|'spread')=>void;
  createLayerFromPixels:(mode:'duplicate'|'copy'|'merge',ids:ReadonlySet<LayerId>)=>Promise<void>;
};
type Listing=ReturnType<typeof layerListing>;

function bindCommands(host:PanelHost,state:LayerListState){
  const {changeLayer,renderLayers,createLayerFromPixels}=host,layerBatchIds=state.ids;
  function changeLayerBatch(label:string,apply:(tx:ReturnType<CoreDocument['begin']>,id:LayerId)=>boolean){
    if(!state.isCurrent(host.controller.document))return;
    changeLayer(label,tx=>{
      let changed=false;
      for(const id of layerBatchIds){
        if(host.controller.document.root.hasLayer(id))changed=apply(tx,id)||changed;
      }
      return changed;
    });
  }
  function visibleLayerIds(){
    const root=host.controller.document.root;
    return new Set(root.rootLayerIds.filter(id=>root.isLayerVisible(id)&&!root.getLayer(id).implicitRaster&&root.getLayer(id).opacity>0));
  }
  function deleteLayers(ids:ReadonlySet<LayerId>){
    if(!ids.size)return;
    changeLayer('レイヤーを削除しました。',tx=>tx.deleteRasterLayers(ids));
  }

  function listedBatch(){
    const shown=new Set(Array.from(byId('layerPageList').querySelectorAll<HTMLElement>('[data-layer-id]'),el=>el.dataset.layerId));
    return new Set([...layerBatchIds].filter(id=>shown.has(id)));
  }
  async function batchTargets(){
    const ids=new Set(layerBatchIds),shown=listedBatch(),doc=host.controller.document,head=doc.head;
    if(shown.size===ids.size)return ids;
    const choice=await appChoose('選択した'+ids.size+'枚のうち、一覧外に'+(ids.size-shown.size)+'枚あります。',[
      ...(shown.size?[{value:'shown',label:'一覧の'+shown.size+'枚だけ'}]:[]),
      {value:'all',label:'選択した全'+ids.size+'枚'}
    ]);
    if(!choice||host.controller.document!==doc||doc.head!==head)return new Set<LayerId>();
    return choice==='all'?ids:shown;
  }
  const batchTransform=document.createElement('button');
  batchTransform.id='batchTransform';batchTransform.type='button';batchTransform.textContent='まとめて移動';
  const limitBatch=document.createElement('button');
  limitBatch.type='button';limitBatch.id='limitBatch';limitBatch.hidden=true;
  limitBatch.textContent='一覧内だけに絞る';
  limitBatch.onclick=()=>{
    state.limitTo(listedBatch());
    renderLayers();
  };
  const batchAlign=document.createElement('button'),batchSpread=document.createElement('button');
  batchAlign.type=batchSpread.type='button';batchAlign.id='batchAlign';batchSpread.id='batchSpread';
  batchAlign.textContent='整列';batchSpread.textContent='均等配置';
  byId('layerBatchActions').prepend(limitBatch,batchAlign,batchSpread,batchTransform);
  batchTransform.onclick=()=>host.openBatchTransform();
  batchAlign.onclick=()=>host.openBatchTransform('align');
  batchSpread.onclick=()=>host.openBatchTransform('spread');
  byId<HTMLButtonElement>('layerBatchToggle').onclick=()=>{
    state.toggleBatch();
    byId('layerBatchActions').scrollLeft=0;
    if(state.batchMode)byId('layerActionsMenu').dispatchEvent(new Event('illustro:close-layer-settings'));
    renderLayers();
  };
  for(const selectId of ['layerTagFilter','selectedLayerTag']){
    const field=byId<HTMLSelectElement>(selectId);
    for(const tag of LAYER_COLOR_TAGS)field.add(new Option(layerTagNames[tag],tag));
  }
  byId<HTMLInputElement>('layerSearch').oninput=renderLayers;
  byId<HTMLButtonElement>('layerClipping').onclick=()=>{
    const layer=host.controller.selectedLayer;
    changeLayer(layer.clipSourceId?'クリッピングを解除しました。':'クリッピングを設定しました。',tx=>tx.setLayerClipping(layer.id,!layer.clipSourceId));
  };
  byId<HTMLButtonElement>('layerAlphaLock').onclick=()=>{
    const layer=host.controller.selectedLayer;
    changeLayer(layer.alphaLocked?'不透明度のロックを解除しました。':'不透明度をロックしました。',tx=>tx.setLayerAlphaLocked(layer.id,!layer.alphaLocked));
  };
  byId<HTMLButtonElement>('layerFullLock').onclick=()=>{
    const layer=host.controller.selectedLayer;
    changeLayer(layer.locked?'レイヤーのロックを解除しました。':'レイヤーをロックしました。',tx=>tx.setLayerLocked(layer.id,!layer.locked));
  };
  byId<HTMLButtonElement>('layerContentLock').onclick=()=>{
    const layer=host.controller.selectedLayer;
    changeLayer(layer.contentLocked?'内容のロックを解除しました。':'レイヤーの内容をロックしました。',tx=>tx.setLayerContentLocked(layer.id,!layer.contentLocked));
  };
  byId<HTMLButtonElement>('layerPositionLock').onclick=()=>{
    const layer=host.controller.selectedLayer;
    changeLayer(layer.positionLocked?'位置ロックを解除しました。':'レイヤーの位置をロックしました。',tx=>tx.setLayerPositionLocked(layer.id,!layer.positionLocked));
  };
  byId<HTMLButtonElement>('duplicateLayer').onclick=()=>{void createLayerFromPixels('duplicate',new Set([host.controller.selectedLayerId]));};
  byId<HTMLButtonElement>('flattenLayerCopy').onclick=()=>{void createLayerFromPixels('copy',visibleLayerIds());};
  byId<HTMLButtonElement>('mergeVisibleLayers').onclick=()=>{void createLayerFromPixels('merge',visibleLayerIds());};
  byId<HTMLButtonElement>('layerBatchMerge').onclick=async()=>{const ids=await batchTargets();if(ids.size>=2)void createLayerFromPixels('merge',ids);else if(ids.size)byId('status').textContent='結合には2枚以上必要です。';};
  byId<HTMLButtonElement>('mergeLayerDown').onclick=()=>{
    const root=host.controller.document.root,id=host.controller.selectedLayerId,lower=root.rootLayerIds[root.rootLayerIds.indexOf(id)-1];
    if(lower)void createLayerFromPixels('merge',new Set([id,lower]));
  };
  byId<HTMLButtonElement>('deleteLayer').onclick=()=>deleteLayers(new Set([host.controller.selectedLayerId]));
  byId<HTMLButtonElement>('layerBatchDelete').onclick=async()=>deleteLayers(await batchTargets());
  byId<HTMLButtonElement>('layerBatchUp').onclick=()=>changeLayer('選んだレイヤーを上に移動しました。',tx=>tx.moveRasterLayers(layerBatchIds,1));
  byId<HTMLButtonElement>('layerBatchDown').onclick=()=>changeLayer('選んだレイヤーを下に移動しました。',tx=>tx.moveRasterLayers(layerBatchIds,-1));
  byId<HTMLButtonElement>('layerBatchShow').onclick=()=>changeLayerBatch('選んだレイヤーを表示しました。',(tx,id)=>tx.setLayerVisibility(id,true));
  byId<HTMLButtonElement>('layerBatchHide').onclick=()=>changeLayerBatch('選んだレイヤーを非表示にしました。',(tx,id)=>tx.setLayerVisibility(id,false));
  byId<HTMLButtonElement>('layerBatchLock').onclick=()=>changeLayerBatch('選んだレイヤーをロックしました。',(tx,id)=>tx.setLayerLocked(id,true));
  byId<HTMLButtonElement>('layerBatchUnlock').onclick=()=>changeLayerBatch('選んだレイヤーのロックを解除しました。',(tx,id)=>tx.setLayerLocked(id,false));
  byId<HTMLSelectElement>('layerKindFilter').onchange=()=>renderLayers();
  byId<HTMLSelectElement>('layerTagFilter').onchange=renderLayers;
  const layerTagField=byId<HTMLSelectElement>('selectedLayerTag');
  byId<HTMLInputElement>('excludeInk').onchange=()=>changeLayer('塗りの境界を変更しました。',tx=>{
   const {width,height}=host.controller.document.root,layer=host.controller.selectedLayer;
   return tx.setFillInk(layer.id,{...(layer.fillInk??{width,height,tiles:{}}),excluded:byId<HTMLInputElement>('excludeInk').checked});
  });
  layerTagField.onchange=()=>changeLayer('レイヤーの色タグを変更しました。',tx=>tx.setLayerColorTag(host.controller.selectedLayerId,parseLayerColorTag(layerTagField.value||null)));
  byId<HTMLButtonElement>('moveLayerUp').onclick=()=>changeLayer('レイヤーを一つ上に移動しました。',tx=>tx.moveRasterLayer(host.controller.selectedLayerId,1));
  byId<HTMLButtonElement>('moveLayerDown').onclick=()=>changeLayer('レイヤーを一つ下に移動しました。',tx=>tx.moveRasterLayer(host.controller.selectedLayerId,-1));

  return {visibleLayerIds,listedBatch};
}

// Avoid invalidating observers and workspace-wide :has() rules on every
// render. In particular, never transiently enable a filtered-out action.
function disable(button:HTMLButtonElement,disabled:boolean){
  if(button.disabled!==disabled)button.disabled=disabled;
}
function hide(node:HTMLElement,hidden:boolean){
  if(node.hidden!==hidden)node.hidden=hidden;
}
function pressed(button:HTMLButtonElement,value:boolean,label?:string){
  if(label!==undefined){
    // installOperationIcons may have prepended an SVG.
    liveText(button.lastChild?.nodeType===3?button.lastChild:button,label);
  }
  if(button.ariaPressed!==String(value))button.ariaPressed=String(value);
}

function updateControls(host:PanelHost,state:LayerListState,view:Listing,visibleCount:number){
  const {controller,surface,documentReady}=host,{root}=controller.document,{selectedLayer}=controller;
  const {rows,matches,filtering}=view,hasLayer=documentReady&&!selectedLayer.implicitRaster;
  const layerBatchIds=state.ids;
  const hidden=filtering&&!matches(selectedLayer),locked=root.isLayerLocked(selectedLayer.id);
  const soloButton=byId<HTMLButtonElement>('layerSoloToggle'),inspected=surface?.inspectedLayer;
  disable(soloButton,!hasLayer);
  pressed(soloButton,!!inspected,inspected?'単独表示を解除':'選択レイヤーだけ表示');
  liveText(byId('layerSoloStatus'),inspected?inspected.name+'を単独表示中':'');
  const batchButton=byId<HTMLButtonElement>('layerBatchToggle');
  disable(batchButton,!hasLayer);
  pressed(batchButton,state.batchMode);
  hide(byId('layerBatchActions'),!state.batchMode);
  const moveBatchButton=document.getElementById('batchTransform') as HTMLButtonElement|null;
  hide(byId('batchAlign'),layerBatchIds.size<2);
  hide(byId('batchSpread'),layerBatchIds.size<3);
  if(moveBatchButton){
    hide(moveBatchButton,layerBatchIds.size<2);
    disable(moveBatchButton,layerBatchIds.size<2);
    liveText(moveBatchButton,layerBatchIds.size+'枚を移動・変形');
  }
  hide(byId('layerBatchCount'),!state.batchMode);
  const clipControl=byId<HTMLButtonElement>('layerClipping'),clip=root.clippingSource(selectedLayer.id);
  pressed(clipControl,!!selectedLayer.clipSourceId,selectedLayer.clipSourceId?'クリッピングを解除':'下の絵でクリップ');
  const available=(!selectedLayer.clipSourceId||filtering&&!clip)?root.availableClippingSource(selectedLayer.id):null;
  disable(clipControl,!documentReady||locked||hidden||(!selectedLayer.clipSourceId&&!available)||
    (filtering&&!clip&&!!available&&!matches(available)));
  liveText(byId('layerClippingStatus'),clip?'クリップ元 '+clip.name:selectedLayer.clipSourceId?'クリッピング元が見つかりません。':'');
  const alphaLock=byId<HTMLButtonElement>('layerAlphaLock');
  disable(alphaLock,!hasLayer||selectedLayer.baseColor==='white'||state.batchMode);
  pressed(alphaLock,!!selectedLayer.alphaLocked,selectedLayer.alphaLocked?'不透明度ロックを解除':'不透明度をロック');
  const fullLock=byId<HTMLButtonElement>('layerFullLock');
  disable(fullLock,!hasLayer||hidden||selectedLayer.baseColor==='white'&&!selectedLayer.locked||state.batchMode);
  pressed(fullLock,selectedLayer.locked,selectedLayer.locked?'レイヤー全体のロックを解除':'レイヤー全体をロック');
  const contentLock=byId<HTMLButtonElement>('layerContentLock');
  disable(contentLock,!hasLayer||locked);
  pressed(contentLock,!!selectedLayer.contentLocked,selectedLayer.contentLocked?'内容のロックを解除':'内容をロック');
  const positionLock=byId<HTMLButtonElement>('layerPositionLock');
  disable(positionLock,!hasLayer);
  pressed(positionLock,!!selectedLayer.positionLocked,selectedLayer.positionLocked?'位置ロックを解除':'位置をロック');
  disable(byId('pickLayerOnCanvas'),!rows.length||!documentReady);
  disable(byId('duplicateLayer'),!hasLayer||hidden);
  disable(byId('flattenLayerCopy'),!documentReady||!visibleCount);
  disable(byId('mergeVisibleLayers'),!documentReady||visibleCount<2);
  disable(byId('mergeLayerDown'),!documentReady||!rows[rows.indexOf(selectedLayer)+1]);
  disable(byId('layerBatchMerge'),!documentReady||layerBatchIds.size<2);
  disable(byId('deleteLayer'),!documentReady||hidden||locked||!rows.some(layer=>layer.id!==selectedLayer.id&&layer.baseColor!=='white'));
  disable(byId('layerBatchDelete'),!documentReady||!layerBatchIds.size||[...layerBatchIds].some(id=>root.isLayerLocked(id))||!rows.some(layer=>!layerBatchIds.has(layer.id)&&layer.baseColor!=='white'));
  disable(byId('layerGroupSelected'),!hasLayer||selectedLayer.baseColor==='white');
  disable(byId('layerBatchGroup'),!documentReady||!layerBatchIds.size);
  disable(byId('layerBatchDestination'),!documentReady||!layerBatchIds.size||!root.layerGroups.length);
  disable(byId('layerDestination'),!documentReady||!root.layerGroups.length||root.isLayerPositionLocked(selectedLayer.id)||selectedLayer.baseColor==='white');
  for(const id of ['layerBatchShow','layerBatchHide','layerBatchLock','layerBatchUnlock']){
    disable(byId(id),!documentReady||!layerBatchIds.size);
  }
}

function updateMovement(host:PanelHost,state:LayerListState,view:Listing){
  const {controller,documentReady}=host,{root}=controller.document,{selectedLayer}=controller;
  const {rows,filtering,sameParent}=view,hasLayer=documentReady&&!selectedLayer.implicitRaster;
  const layerBatchIds=state.ids;
  const selected=rows.filter(layer=>layerBatchIds.has(layer.id));
  const movable=selected.length>0&&selected.every(layer=>!root.isLayerPositionLocked(layer.id)&&layer.baseColor!=='white');
  const selectedIndex=rows.findIndex(layer=>layer.id===selectedLayer.id);
  // Only the source and the true adjacent layer can be swapped. Filtering
  // unrelated rows does not change either participant in this operation.
  const canMove=hasLayer&&!state.batchMode&&(!filtering||view.matches(selectedLayer))&&!root.isLayerPositionLocked(selectedLayer.id)&&selectedLayer.baseColor!=='white';
  for(const direction of [-1,1] as const){
    const id=direction===1?'layerBatchUp':'layerBatchDown';
    const hasRoom=movable&&rows.some((layer,index)=>{
      const adjacent=rows[index-direction];
      return layerBatchIds.has(layer.id)&&adjacent&&!layerBatchIds.has(adjacent.id)&&adjacent.baseColor!=='white'&&sameParent(layer.id,adjacent.id);
    });
    disable(byId(id),!documentReady||filtering||!movable||!hasRoom);
  }
  const previous=rows[selectedIndex-1],next=rows[selectedIndex+1];
  disable(byId('moveLayerUp'),!canMove||!previous||(filtering&&!view.matches(previous))||previous.baseColor==='white'||!sameParent(selectedLayer.id,previous.id));
  disable(byId('moveLayerDown'),!canMove||!next||(filtering&&!view.matches(next))||next.baseColor==='white'||!sameParent(selectedLayer.id,next.id));
}

export function installLayerPanel(host:PanelHost){
  const state=new LayerListState(),layerBatchIds=state.ids;
  const properties=installLayerProperties(host);
  const groups=installLayerGroups(host,state);
  const rows=installLayerRows(host,state,groups.groupLayerRow,properties.renameLayerSafely);
  const {visibleLayerIds,listedBatch}=bindCommands(host,state);
  for(const id of ['moveLayerUp','moveLayerDown','layerBatchUp','layerBatchDown','deleteLayer','duplicateLayer','layerClipping','layerFullLock']){
    explainFiltering(byId(id),()=>{
      const view=layerListing(host.controller),layer=host.controller.selectedLayer;
      if(!view.filtering)return false;
      if(id==='layerClipping'){
        const base=host.controller.document.root.availableClippingSource(layer.id);
        return !view.matches(layer)||(!layer.clipSourceId&&!!base&&!view.matches(base));
      }
      if(id.startsWith('move')){
        const adjacent=view.rows[view.rows.findIndex(row=>row.id===layer.id)+(id==='moveLayerUp'?-1:1)];
        return !view.matches(layer)||!!adjacent&&!view.matches(adjacent);
      }
      return id.startsWith('layerBatch')||!view.matches(layer);
    });
  }
  for(const id of ['layerBatchShow','layerBatchHide','layerBatchLock','layerBatchUnlock','layerBatchGroup','layerBatchDelete']){
    explainAccess(byId(id),()=>{
      if(!layerBatchIds.size)return {message:'一覧で対象のレイヤーを選んでください'};
      if(id!=='layerBatchDelete')return null;
      return {message:[...layerBatchIds].some(layer=>host.controller.document.root.isLayerLocked(layer))
        ?'ロックされたレイヤーを選択から外してください':'描画レイヤーを1枚残してください'};
    });
  }

  function render(){
    const {controller}=host;
    state.reconcile(controller.document);
    const view=layerListing(controller);
    updateControls(host,state,view,host.documentReady?visibleLayerIds().size:0);
    properties.renderProperties(view.selectedName,host.documentReady&&!controller.selectedLayer.implicitRaster);
    updateMovement(host,state,view);
    rows.renderRows(view);
    const limitBatch=document.getElementById('limitBatch');
    const outside=layerBatchIds.size?layerBatchIds.size-listedBatch().size:0;
    if(limitBatch)hide(limitBatch,!outside);
    liveText(byId('layerBatchCount'),layerBatchIds.size+'枚を選択'+(outside?'（一覧外 '+outside+'枚）':''));
    liveText(byId('layersBoxSummary'),view.selectedName);
    liveText(byId('documentBoxSummary'),controller.document.root.width+'×'+controller.document.root.height);
  }
  return {render,layerBatchIds,selectSingle:rows.selectSingle,get batchMode(){return state.batchMode;},
    renderLayerComps:properties.renderLayerComps,stopLayerCompComparison:properties.stopLayerCompComparison,
    applyLayerBlend:properties.applyLayerBlend,get blendDisabled(){return properties.blendDisabled;},
    get hasCurrentList(){return state.isCurrent(host.controller.document);},
    cancel(){groups.cancel();properties.cancel();rows.cancel();}
  };
}

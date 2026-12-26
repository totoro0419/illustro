// Resolve at the attempted action. Never make a disabled command executable to show help.
import type {DocumentRoot,LayerNode} from '@illustro/core';

export type AccessReason={message:string;action?:{label:string;id:string;valid?:()=>boolean}};
type AccessState={
  ready:boolean; root:DocumentRoot; layer:LayerNode;
  selection:'none'|'empty'|'area'; preview:boolean; input:boolean; geometry:boolean;
  historyFault:boolean; historyPending:boolean;
  brush:string; mask:object|null;
};
export type InkBlock='layer'|'erase'|'solo'|'comparison'|'blend'|'busy'|'empty';
let current:(()=>AccessState)|undefined;
export function installAccessState(read:()=>AccessState){current=read;}
export function reportAccess(reason:AccessReason){
  document.dispatchEvent(new CustomEvent<AccessReason>('illustro:access-reason',{detail:reason}));
}

// Some controls have a separate compact button or a numeric editor. Forward
// those to the owner so their reasons cannot drift apart.
const local=new WeakMap<HTMLElement,()=>AccessReason|null>();
export function explainAccess(control:HTMLElement,read:()=>AccessReason|null){local.set(control,read);}
export function forwardAccess(proxy:HTMLElement,source:HTMLElement){
  explainAccess(proxy,()=>accessReason(source));
}
const layers=(message:string):AccessReason=>({message,action:{id:'accessLayers',label:'レイヤーを選ぶ'}});
const locks=(message:string):AccessReason=>({message,action:{id:'accessLocks',label:'ロックを確認'}});
const selection=(message:string):AccessReason=>({message,action:{id:'selection',label:'範囲を選ぶ'}});
// Stale advice must never toggle a newly selected layer, edit another work,
// clear a new selection, or duplicate a different brush. Do not retain a large mask.
function guarded(id:string,label:string){
  const state=current?.(),layer=state?.layer.id,work=state?.root.documentId,brush=state?.brush;
  const mask=state?.mask?new WeakRef(state.mask):undefined;
  return {id,label,valid:()=>{
    const next=current?.();
    if(!next?.ready||next.root.documentId!==work||next.layer.id!==layer)return false;
    if(id==='selectionClear')return next.selection==='empty'&&next.mask===mask?.deref();
    if(id==='brushDuplicate')return next.brush===brush;
    if(id==='layerSoloToggle'||id==='layerCompCompare')return document.getElementById(id)?.ariaPressed==='true';
    return true;
  }};
}
const empty=():AccessReason=>({message:'選択範囲の中に描ける部分がありません',action:guarded('selectionClear','選択を解除')});
const filter=():AccessReason=>({message:'絞り込みで対象が隠れています',action:{id:'clearLayerFilters',label:'絞り込みを解除'}});
const busy={message:'編集中です。操作が終わると使えます'};
const open={message:'先に作品を開いてください'};
function lockReason({root,layer}:AccessState,content=true){
  if(root.groupsForLayer(layer.id).some(g=>g.locked))return layers('グループがロックされています');
  if(layer.locked)return locks('レイヤーがロックされています');
  if(content&&layer.contentLocked)return locks('レイヤーの内容がロックされています');
  return null;
}
export function drawingReason(block:InkBlock='layer'):AccessReason|null{
  if(block==='solo')return {message:'単独表示中です',action:guarded('layerSoloToggle','単独表示を終了')};
  if(block==='comparison')return {message:'表示案を比較中です',action:guarded('layerCompCompare','比較を終了')};
  if(block==='blend')return {message:'合成モードを確定するか、取り消してください'};
  if(block==='busy')return busy;
  if(block==='empty')return empty();
  const state=current?.();
  if(!state?.ready)return null;
  const {layer,root}=state;
  const lock=lockReason(state);
  if(lock)return lock;
  if(!root.isLayerVisible(layer.id))return layers(layer.visible?'グループが非表示です':'レイヤーが非表示です');
  if(block==='erase'&&layer.alphaLocked)return locks('不透明度のロック中は消せません');
  if(layer.baseColor==='white')return layers('背景に描くには背景をもう一度選んでください');
  if(layer.editable||layer.imageLink||layer.blend?.adjustment||layer.blend?.gradientMap)return layers('描画用のレイヤーを選んでください');
  if(state.selection==='empty')return empty();
  return null;
}
const proxyIds:Record<string,string>={duplicateSelection:'c06Duplicate',pasteSelection:'c06Paste',copySelection:'c06CopySelection',cutSelection:'c06CutSelection'};
export function accessReason(target:HTMLElement):AccessReason{
  const custom=local.get(target)?.();
  if(custom)return custom;
  const sourceId=target.dataset.layerCommand||proxyIds[target.dataset.command??''];
  const source=sourceId&&document.getElementById(sourceId);
  if(source&&source!==target)return accessReason(source);
  const id=target.id,state=current?.();
  if(id==='rasterExportPresetRemove')return {message:'削除する保存済み設定を選んでください'};
  if(id==='recover')return {message:'復旧できる保存データがありません'};
  if(id==='seamlessCount')return {message:'繰り返し表示をオンにしてください'};
  if(!state?.ready)return open;
  if(/^(undo|redo|compactUndo|compactRedo)$/.test(id)){
    if(state.historyFault)return {message:'履歴の復元に失敗しました。作品ファイルを保存してください'};
    if(state.geometry||state.input||state.historyPending)return busy;
    if(state.preview)return {message:'プレビューを適用または破棄してください'};
    return {message:id.toLowerCase().endsWith('undo')?'戻せる操作がありません':'やり直せる操作がありません'};
  }
  if(id==='brushReset')return {message:'このブラシに未保存の変更はありません'};
  if(id==='brushRename'||id==='brushDelete')return {message:'標準ブラシは複製してから編集できます',action:guarded('brushDuplicate','複製する')};
  if(id==='brushFavorite')return {message:'ブラシを選んでください'};
  if(id==='selectionClear')return selection('選択範囲がありません');
  if(id==='exportSelectionOption')return {message:'作品上で範囲を選んでから書き出してください'};
  if(id==='exportSoloOption')return {message:'レイヤーを単独表示してから書き出してください'};
  if(id==='geometryCompare')return {message:'変更後の幅と高さを確認してください'};
  const {layer,root}=state;
  if(/^(mask|pixelMask|vectorMask)/.test(id)){
    if(layer.implicitRaster||layer.baseColor==='white')return layers('マスクを付ける描画レイヤーを選んでください');
    const lock=lockReason(state);
    if(lock&&!id.startsWith('maskInspect'))return lock;
    if(id==='vectorMaskFromSelection')return selection(state.selection==='none'?'選択範囲がありません':'範囲を選び直してください');
    if(id==='maskPointEdit')return {message:'点を編集するにはパスのマスクを作ってください'};
    if(!layer.vectorMask)return {message:'先にマスクを作成してください'};
    if(id==='vectorMaskApply'&&!layer.vectorMask.enabled)return {message:'マスクをオンにしてから適用してください'};
  }
  if(id.startsWith('layerComp')&&id!=='layerCompSave')return {message:'保存した表示案を選んでください'};
  if(id==='layerFullLock'&&document.getElementById('layerBatchToggle')?.ariaPressed==='true')return {message:'複数選択では一覧下の「ロック」を使ってください'};
  if((id.startsWith('layerBatch')&&id!=='layerBatchToggle')||id==='batchTransform'){
    if(id==='layerBatchDestination'&&!root.layerGroups.length)return {message:'移動先のグループを作ってください'};
    if(id==='layerBatchMerge'||id==='batchTransform')return {message:'レイヤーを2枚以上選んでください'};
    return {message:'対象のレイヤーとロックを確認してください'};
  }
  if(id==='mergeVisibleLayers')return {message:'表示中のレイヤーが2枚以上必要です'};
  if(id==='flattenLayerCopy')return {message:'コピーするレイヤーを表示してください'};
  if(id==='mergeLayerDown')return {message:'下に結合できるレイヤーがありません'};
  if(id==='layerDestination'&&!root.layerGroups.length)return {message:'移動先のグループを作ってください'};
  if(/^(layer|moveLayer|deleteLayer|duplicateLayer|selectedLayer|excludeInk|pickLayer)/.test(id)||target.closest('.layer-entry')){
    if(layer.implicitRaster)return {message:'最初の一筆でレイヤーができます',action:guarded('addLayerPage','今すぐ追加')};
    if(layer.baseColor==='white')return layers('白背景では使えません。描画レイヤーを選んでください');
    const lock=lockReason(state,false);
    if(lock)return lock;
    if(id==='deleteLayer')return {message:'描画レイヤーを1枚残してください',action:guarded('addLayerPage','レイヤーを追加')};
    if(id==='layerClipping')return {message:'同じグループ内にクリップ元になる下の絵が必要です'};
    if(id.startsWith('moveLayer')||id==='layerDestination')return layer.positionLocked?locks('位置がロックされています'):{message:'同じグループ内ではこれ以上移動できません'};
    return layers('対象の描画レイヤーを確認してください');
  }
  if(target.closest('[aria-busy=true]')||state.input||state.geometry||state.historyPending)return busy;
  if(state.preview)return {message:'プレビューを適用または破棄してください'};
  return {message:'現在の設定では使えません。対象と設定を確認してください'};
}
export function explainFiltering(control:HTMLElement,filtered:()=>boolean){
  explainAccess(control,()=>filtered()?filter():null);
}

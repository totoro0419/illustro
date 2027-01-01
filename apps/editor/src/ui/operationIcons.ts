import {icon,type IconName} from './icons';

// Explicit semantic mapping: keep the existing handlers and accessible names.
// Ambiguous operations retain their text; only well-known toolbar actions may be icon-only.
const ids:Record<string,IconName>={
 duplicateLayer:'duplicate',mergeLayerDown:'merge',mergeVisibleLayers:'merge',flattenLayerCopy:'copy',
 deleteLayer:'trash',layerDestination:'move',moveLayerUp:'moveUp',moveLayerDown:'moveDown',
 layerBatchShow:'eye',layerBatchHide:'eyeOff',layerBatchLock:'lock',layerBatchUnlock:'unlock',
 layerBatchMerge:'merge',layerBatchDelete:'trash',layerBatchDestination:'move',layerBatchGroup:'group',
 layerBatchUp:'moveUp',layerBatchDown:'moveDown',layerGroupSelected:'group',layerClipping:'clip',
 layerAlphaLock:'alphaLock',layerFullLock:'lock',layerContentLock:'lock',layerPositionLock:'lock',
 layerSoloToggle:'eye',layerBatchToggle:'selection',pickLayerOnCanvas:'pick',
 pixelMaskAdd:'mask',maskPathEdit:'brush',maskPointEdit:'move',maskInspectOnly:'eye',
 maskInspectRed:'eye',vectorMaskFromSelection:'mask',vectorMaskApply:'check',vectorMaskRemove:'trash',
 layerCompSave:'save',layerCompCompare:'compare',layerCompApply:'check',layerCompUpdate:'recover',layerCompDelete:'trash',
 brushDuplicate:'copy',brushRename:'rename',brushDelete:'trash',
 brushImport:'open',brushExport:'export',brushCurveAdd:'plus',brushCurveDelete:'minus',
 selectionStart:'selectRectangle',selectionClear:'close',c06CopySelection:'copy',c06CutSelection:'cut',
 c06Paste:'paste',c06PasteSelection:'paste',openArtworkHistory:'history',documentInfoOpen:'document',
 cropStart:'selectRectangle',canvasResizeStart:'transform',imageResizeStart:'transform',
 restoreCropOutside:'recover',fitView:'zoom',resetRotation:'rotate',panView:'move',view100:'zoom',
 exportRun:'export',exchangeExport:'export',geometryApply:'check',geometryCancel:'close',
 shortcutCapture:'settings',studioCornerReset:'recover',
};
const labels:Record<string,IconName>={
 '追加':'plus','削除':'trash','複製':'duplicate','コピー':'copy','切り取り':'cut','貼り付け':'paste',
 '結合':'merge','下へ結合':'merge','表示中を結合':'merge','統合コピー':'copy',
 '一つ上へ':'moveUp','一つ下へ':'moveDown','上へ':'moveUp','下へ':'moveDown','移動':'move',
 '変形':'transform','左右反転':'flipH','上下反転':'flipV','回転を戻す':'rotate',
 '元に戻す':'undo','やり直す':'redo','解除':'close','取消':'close','キャンセル':'close',
 '適用':'check','保存':'save','書き出す':'export','読み込む':'open','名前変更':'rename',
 'ロック':'lock','ロック解除':'unlock','表示':'eye','非表示':'eyeOff',
 'グループ化':'group','比較':'compare','選択範囲から作成':'mask','マスクを外す':'trash',
 '全選択':'selection','すべて選ぶ':'selection','反転':'invert','選択範囲を反転':'invert',
 '選択を解除':'close','選択を戻す':'undo','検索':'search','設定':'settings',
 '新規':'plus','新規作成':'plus','開く':'open','閉じる':'close',
 'ペン':'brush','消しゴム':'eraser','スポイト':'eyedropper','塗りつぶし':'smartFill',
 '定規':'guide','図形':'shape','レイヤー':'layers','履歴':'history','フィルター':'effects'
};
export function installOperationIcons(){
 const add=(b:HTMLButtonElement)=>{
   if(b.querySelector('svg,canvas,img,.ui-icon')||b.dataset.cornerSlot||b.dataset.brushId||b.closest('[data-user-content]'))return;
   const label=b.textContent?.trim()??'';
   const name=ids[b.id]??ids[b.dataset.action??'']??labels[label];
   if(!name)return;
   // The SVG is decorative; text remains the name and is not replaced.
   b.insertAdjacentHTML('afterbegin',icon(name));
   b.classList.add('studio-operation-icon');
   if(!b.title&&label)b.title=label;
 };
 const visit=(n:Element)=>{
   if(n instanceof HTMLButtonElement)add(n);
   n.querySelectorAll<HTMLButtonElement>('button').forEach(add);
 };
 visit(document.body);
 new MutationObserver(records=>{
   const dirty=new Set<HTMLButtonElement>();
   for(const r of records){
     if(r.target instanceof HTMLButtonElement)dirty.add(r.target);
     for(const n of r.addedNodes)if(n instanceof Element&&!n.matches('svg,svg *'))visit(n);
   }
   dirty.forEach(add);
 }).observe(document.body,{childList:true,subtree:true});
}

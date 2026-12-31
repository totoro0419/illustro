import {cue} from './flowMotion';
import {motion,playMotion} from './motion';
import type {CoreDocument,RevisionId,LayerId} from '@illustro/core';
import {uiLocale} from './language';
import {appPrompt,showEditorDialog} from './appDialogs';
import {createHistoryComparison,historyThumbnail,historyComparisonPreview} from './artworkHistoryView';
import {captureExport,exportImage} from '../export/basicExport';

type HistoryActions={
  current:()=>CoreDocument|null;
  busy:()=>boolean;
  hasSelection:()=>boolean;
  backup:()=>void;
  updateHistoryButtons:()=>void;
  openCleanedHistory:(doc:CoreDocument)=>Promise<void>;
  copyHistoricalLayer:(doc:CoreDocument,id:RevisionId,layer:LayerId,region:boolean)=>Promise<void>;
  startHistoryBrush:(doc:CoreDocument,id:RevisionId,layer:LayerId)=>Promise<void>;
  saveNamedArtworkSnapshot:(reopen:()=>void)=>void;
  restoreArtworkHistory:(doc:CoreDocument,id:RevisionId,branch?:string)=>Promise<void>;
};

export function historyLabel(label:string|null|undefined){
  return label==='Brush stroke'?'描画':label==='Add raster layer'?'レイヤーを追加':label;
}
const limitKey=(artwork:CoreDocument)=>'illustro.history-undo-limit.'+artwork.root.documentId;
export function loadHistoryUndoLimit(artwork:CoreDocument){
  try{
    const key=limitKey(artwork);
    const stored=localStorage.getItem(key);
    if(stored!==null)artwork.setHistoryUndoLimit(Number(stored));
  }catch{}
}
// Installed once for the editor lifetime. A modal owns its comparison URLs
// and thumbnail requests. Only the editor commands can mutate the live work.
export function installArtworkHistory(historyOpen:HTMLButtonElement,actions:HistoryActions){
const {current,busy,hasSelection,backup:saveBackup,updateHistoryButtons,openCleanedHistory,
  copyHistoricalLayer,startHistoryBrush,saveNamedArtworkSnapshot,restoreArtworkHistory}=actions;
function createHistorySettings(artwork:CoreDocument,entries:ReturnType<CoreDocument['historyEntries']>,close:()=>void){
  const details=document.createElement('details'),summary=document.createElement('summary');
  const label=document.createElement('label'),limit=document.createElement('select'),status=document.createElement('output');
  const backup=document.createElement('button'),stats=document.createElement('p');
  summary.textContent='元に戻せる回数と保存領域';
  label.textContent='連続して元に戻せる回数 ';
  limit.replaceChildren(new Option('作品に残っている全履歴',''),...([50,100,200,500,1000].map(value=>new Option(value+'回',String(value)))));
  limit.value=String(artwork.historyUndoLimit??'');
  label.append(limit);
  const snapshots=entries.filter(entry=>entry.snapshot).length;
  stats.textContent='履歴 '+entries.length+'件。名前付き '+snapshots+'件。保持している画素データ '+(artwork.canonicalRasterBytes/1048576).toFixed(1)+' MiB。';
  backup.type='button';backup.textContent='履歴を含む作品のバックアップを保存';
  backup.onclick=()=>{if(current()===artwork)saveBackup();};
  status.setAttribute('aria-live','polite');
  limit.onchange=()=>{
    if(current()!==artwork||busy()){limit.value=String(artwork.historyUndoLimit??'');return;}
    const value=limit.value?Number(limit.value):null,key=limitKey(artwork);
    artwork.setHistoryUndoLimit(value);
    try{
      if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,String(value));
      status.textContent='回数の設定を保存しました。名前付きの状態や履歴一覧からは引き続き復元できます。';
    }catch{status.textContent='この設定を端末に保存できませんでした。';}
    updateHistoryButtons();
  };
  const candidates=artwork.historyCleanupCandidates(),cleanup=document.createElement('details'),cleanupSummary=document.createElement('summary');
  const retained=document.createElement('p'),removed=document.createElement('ul'),copy=document.createElement('button');
  cleanupSummary.textContent='使われていない履歴を整理する（'+candidates.length+'件）';
  retained.textContent='現在の履歴、やり直せる操作、名前付きの状態、別案、これらが参照する時点を残します。除外候補は新しいコピーだけから外れます。';
  for(const entry of candidates){
    const item=document.createElement('li');
    const label=historyLabel(entry.label);
    item.textContent=label+' · '+new Date(entry.committedAt).toLocaleString(uiLocale());
    removed.append(item);
  }
  removed.className='history-cleanup-list';
  copy.type='button';copy.textContent='整理したコピーを開く';copy.disabled=!candidates.length;
  copy.onclick=()=>{close();void openCleanedHistory(artwork);};
  cleanup.append(cleanupSummary,retained,removed,copy);
  details.append(summary,stats,label,status,backup,cleanup);
  return details;
}

function openArtworkHistory(initial?:string){
  const active=current();if(!active)return;
  const artwork=active;
  const head=artwork.head;
  const entries=[...artwork.historyEntries()].sort((a,b)=>b.committedAt-a.committedAt);
  const dialog=document.createElement('dialog'),form=document.createElement('form');
  const settings=createHistorySettings(artwork,entries,()=>dialog.close());
  const title=document.createElement('h2'),status=document.createElement('output');
  const label=document.createElement('label'),list=document.createElement('select');
  const more=document.createElement('button'),compare=document.createElement('button'),compareFull=document.createElement('button');
  const restore=document.createElement('button'),close=document.createElement('button');
  const pin=document.createElement('button'),branch=document.createElement('button');
  const note=document.createElement('p');
  const partial=document.createElement('details'),partialTitle=document.createElement('summary');
  const sourceLabel=document.createElement('label'),sources=document.createElement('select');
  const copyLayer=document.createElement('button'),copyRegion=document.createElement('button'),brush=document.createElement('button');
  partialTitle.textContent='以前のレイヤーからコピー';
  sourceLabel.textContent='復元元のレイヤー ';
  sourceLabel.append(sources);
  copyLayer.type=copyRegion.type=brush.type='button';
  brush.textContent='履歴ブラシを使う';
  copyLayer.textContent='レイヤー全体';
  copyRegion.textContent='現在選んでいる範囲だけ';
  partial.append(partialTitle,sourceLabel,copyLayer,copyRegion,brush);
  const previews=document.createElement('div');
  const pinned=document.createElement('div'),pinnedTitle=document.createElement('h3');
  const pinnedEntries=entries.filter(entry=>entry.snapshot);
  const morePinned=document.createElement('button');
  pinned.className='history-pinned';
  pinnedTitle.textContent='名前付きの状態';
  pinnedTitle.hidden=pinned.hidden=morePinned.hidden=!pinnedEntries.length;
  morePinned.type='button';morePinned.textContent='ほかの名前付きの状態';
  const urls:string[]=[],pinnedUrls:string[]=[],disposePreviews:Array<()=>void>=[];
  let shownPinned=0,thumbnailBatch=Promise.resolve();
  function appendPinned(){
    for(const entry of pinnedEntries.slice(shownPinned,shownPinned+6)){
      const button=document.createElement('button'),caption=document.createElement('span');
      button.type='button';
      caption.textContent=entry.snapshot!.name;
      button.append(caption);
      button.onclick=()=>{
        if(!Array.from(list.options).some(option=>option.value===entry.id)){
          list.add(new Option(entry.snapshot!.name,entry.id));
        }
        list.value=entry.id;update();
      };
      pinned.append(button);
      thumbnailBatch=thumbnailBatch.then(async()=>{
        if(!dialog.open)return;
        try{
          const blob=await historyThumbnail(artwork,entry.id);
          if(!dialog.open)return;
          const url=URL.createObjectURL(blob);pinnedUrls.push(url);
          const thumb=new Image();thumb.src=url;thumb.alt='';
          button.prepend(thumb);
        }catch{caption.title='縮小画像を作成できませんでした。';}
      });
      shownPinned++;
    }
    morePinned.hidden=shownPinned>=pinnedEntries.length;
  }
  morePinned.onclick=appendPinned;
  let shown=0,request=0;
  function clearPreviews(){
    for(const dispose of disposePreviews.splice(0))dispose();
    for(const url of urls.splice(0))URL.revokeObjectURL(url);
    previews.replaceChildren();compareTabs.replaceChildren();compareTabs.hidden=true;
    dialog.classList.remove('history-display-comparison');
  }
  function appendEntries(){
    const page=entries.slice(shown,shown+200);
    for(const entry of page){
      const label=historyLabel(entry.label);
      const time=new Date(entry.committedAt).toLocaleString(uiLocale());
      const description=entry.snapshot?'保存した状態「'+entry.snapshot.name+'」':label;
      list.add(new Option((entry.id===head?'現在 · ':'')+description+' · '+time,entry.id));
    }
    shown+=page.length;
    more.hidden=shown>=entries.length;
  }
  for(const [button,text] of [[more,'さらに表示'],[compare,'現在と比較'],[compareFull,'原寸で比較'],[restore,'この時点を復元'],[pin,'現在の状態を名前付きで保存'],[branch,'この時点から別案を作る'],[close,'閉じる']] as const){
    button.type='button';button.textContent=text;
  }
  title.textContent='作品の履歴';
  label.textContent='比較する時点 ';
  label.append(list);
  status.setAttribute('aria-live','polite');
  previews.className='artwork-history-previews';
  const compareTabs=document.createElement('div');compareTabs.className='history-compare-tabs';compareTabs.hidden=true;
  appendEntries();
  list.value=head;
  const update=()=>{
    request++;
    clearPreviews();
    restore.disabled=!list.value||list.value===head;
    compare.disabled=compareFull.disabled=restore.disabled;
    branch.disabled=restore.disabled;
    note.textContent=entries.find(entry=>entry.id===list.value)?.snapshot?.note??'';
    note.hidden=!note.textContent;
    sources.replaceChildren();
    if(list.value&&list.value!==head){
      const root=artwork.revision(list.value as RevisionId).root;
      for(const id of [...root.rootLayerIds].reverse())sources.add(new Option(root.getLayer(id).name,id));
    }
    copyLayer.disabled=brush.disabled=!sources.value;
    copyRegion.disabled=!sources.value||!hasSelection();
    status.textContent='';
  };
  const copy=(selectedRegion:boolean)=>{
    const id=list.value as RevisionId,source=sources.value as LayerId;
    if(!id||!source)return;
    dialog.close();
    void copyHistoricalLayer(artwork,id,source,selectedRegion);
  };
  copyLayer.onclick=()=>copy(false);
  brush.onclick=()=>{
    const source=sources.value as LayerId,revision=list.value as RevisionId;
    if(!source||!revision)return;
    dialog.close();void startHistoryBrush(artwork,revision,source);
  };
  copyRegion.onclick=()=>copy(true);
  list.onchange=update;
  more.onclick=appendEntries;
  close.onclick=()=>dialog.close();
  pin.onclick=()=>{dialog.close();saveNamedArtworkSnapshot(openArtworkHistory);};
  branch.onclick=async()=>{
    const id=list.value as RevisionId;
    if(!id||id===head)return;
    const title=(await appPrompt('別案の名前',entries.find(entry=>entry.id===id)?.snapshot?.name??'別案'))?.trim();
    if(!title||!dialog.open||artwork!==current())return;
    dialog.close();
    void restoreArtworkHistory(artwork,id,title.slice(0,160));
  };
  restore.onclick=async()=>{
    const id=list.value as RevisionId;
    if(!id||id===head)return;
    dialog.close();
    void restoreArtworkHistory(artwork,id);
  };
  const displayComparison=async(fullResolution:boolean)=>{
    const id=list.value as RevisionId,token=++request;
    compare.disabled=compareFull.disabled=true;
    clearPreviews();
    status.textContent=fullResolution?'原寸画像を準備しています。':'表示用の比較画像を準備しています。';
    try{
      const views:ReturnType<typeof createHistoryComparison>[]=[];
      for(const [revision,caption] of [[head,'現在'],[id,'選んだ時点']] as const){
        if(!dialog.open||request!==token)return;
        const result=fullResolution
          ?await exportImage(captureExport(artwork,undefined,revision),'png')
          :await historyComparisonPreview(artwork,revision);
        if(!dialog.open||request!==token)return;
        const url=URL.createObjectURL(result.blob);urls.push(url);
        const preview=createHistoryComparison(url,caption,result.width,result.height,state=>{
          for(const other of views)if(other!==preview)other.setView(state);
        });
        views.push(preview);
        disposePreviews.push(preview.dispose);
      }
      const choose=(index:number)=>{
        views.forEach((view,i)=>view.figure.toggleAttribute('data-current',i===index));
        [...compareTabs.querySelectorAll('button')].forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
      };
      compareTabs.replaceChildren(...views.map((view,i)=>{
        const button=document.createElement('button');
        button.type='button';button.textContent=view.figure.querySelector('figcaption')?.textContent??'';
        button.onclick=()=>{
          choose(i);cue(button);
          playMotion(view.figure,'compare',[{opacity:.35},{opacity:1}],{duration:motion.shift,easing:motion.settle});
        };return button;
      }));
      previews.append(...views.map(view=>view.figure));
      compareTabs.hidden=false;choose(0);dialog.classList.add('history-display-comparison');
      status.textContent=fullResolution?'原寸画像で比較しています。':
        '軽量な縮小画像で比較中です。細部は「原寸で比較」で確認できます。';
    }catch(error){
      if(request===token&&dialog.open)status.textContent='比較画像を作れませんでした。'+(error instanceof Error?error.message:'');
    }finally{
      if(request===token&&dialog.open)compare.disabled=compareFull.disabled=false;
    }
  };
  compare.onclick=()=>{void displayComparison(false);};
  compareFull.onclick=()=>{void displayComparison(true);};
  form.append(title,pinnedTitle,pinned,morePinned,label,note,more,compare,compareFull,restore,pin,branch,close,partial,status,compareTabs,previews,settings);
  dialog.className='export-dialog artwork-history-dialog artwork-history-panel';
  dialog.setAttribute('aria-label','作品の履歴');
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener('close',()=>{
    request++;clearPreviews();
    for(const url of pinnedUrls)URL.revokeObjectURL(url);
    dialog.remove();
  },{once:true});
  if(initial&&entries.some(item=>item.id===initial)){
    while(shown<entries.length&&![...list.options].some(item=>item.value===initial))appendEntries();
    list.value=initial;
  }
  update();
  showEditorDialog(dialog,false);
  appendPinned();
}
historyOpen.onclick=()=>openArtworkHistory();historyOpen.textContent='比較・復元・管理';
const recentHistory=document.createElement('div');recentHistory.className='recent-history';historyOpen.after(recentHistory);
let historyFrame=0;
const visibleRows=new Set<HTMLButtonElement>();
let makingThumbnail=false;
async function renderVisibleRows(){
 if(makingThumbnail)return;
 makingThumbnail=true;
 try{
   for(const row of visibleRows){
     visibleRows.delete(row);
     historyThumbs.unobserve(row);
     const doc=current(),id=row.dataset.historyId as RevisionId;
     if(!doc||!row.isConnected||!id||row.closest('[hidden]'))continue;
     try{
       const blob=await historyThumbnail(doc,id);
       if(doc!==current()||!row.isConnected)continue;
       const img=new Image(42,32),url=URL.createObjectURL(blob);
       img.alt='';img.onload=img.onerror=()=>URL.revokeObjectURL(url);
       img.src=url;row.prepend(img);
     }catch{/* Labels and restoration remain available without thumbnails. */}
   }
 }finally{makingThumbnail=false;}
}
const historyThumbs=new IntersectionObserver(entries=>{
 for(const entry of entries){
   const row=entry.target as HTMLButtonElement;
   if(entry.isIntersecting)visibleRows.add(row);
   else visibleRows.delete(row);
 }
 void renderVisibleRows();
});
function refreshRecentHistory(){
 // Revision changes arrive before the worker can present its result.
 // Reading computed visibility in that microtask forces a full layout
 // even when the history section is closed. Check only DOM state here.
 if(historyFrame||!current()||historyOpen.closest('[hidden]'))return;
 historyFrame=requestAnimationFrame(()=>{
   historyFrame=0;if(!current()||!historyOpen.checkVisibility())return;
   const doc=current();if(!doc)return;
   const oldHead=recentHistory.querySelector<HTMLElement>('[aria-current=true]')?.dataset.historyId;
   historyThumbs.disconnect();visibleRows.clear();
   recentHistory.replaceChildren(...[...doc.historyEntries()].sort((a,b)=>b.committedAt-a.committedAt).slice(0,80).map(entry=>{
     const row=document.createElement('button');row.type='button';row.ariaCurrent=String(entry.id===doc.head);
     row.textContent=entry.snapshot?.name??historyLabel(entry.label)??null;
     const time=document.createElement('time');time.textContent=new Date(entry.committedAt).toLocaleTimeString(uiLocale());row.append(time);
     row.dataset.historyId=entry.id;historyThumbs.observe(row);
     row.onclick=()=>openArtworkHistory(entry.id);return row;
   }));
   if(oldHead!==doc.head){
     const active=recentHistory.querySelector<HTMLElement>('[aria-current=true]');
     if(active&&active.offsetTop<recentHistory.scrollTop+recentHistory.clientHeight)cue(active);
   }
 });
}
new MutationObserver(refreshRecentHistory).observe(document.getElementById('rightDock')!,{attributes:true,attributeFilter:['class','data-panel']});
new MutationObserver(refreshRecentHistory).observe(document.getElementById('canvas')!,{attributes:true,attributeFilter:['data-revision-id','data-document-id']});
}

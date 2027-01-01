import {sequence,cue,menuSizeMotion} from './flowMotion';
import {enterGroup} from './motion';
import {panelMotion,stopPanelMotion} from './panelMotion';
import {partialLocks,tagChoices} from '../layers/visualControls';
import {installFeedback} from './feedback';
import {icon} from './icons';
import {FEATURE_CATEGORIES,RIGHT_BOXES} from './shell';
import {installWorkspaceDetails} from './workspaceDetails';

export type ShellControl={workspace:HTMLElement;drawer:HTMLButtonElement;openBox:(id:string)=>void;openToolPanel:()=>void;close:(focus?:boolean,sheetOffset?:number,speed?:number)=>void;setLayerPage:(value:boolean)=>void;layerPageOpen:()=>boolean;refreshWidth:()=>void;checkpoint:()=>()=>void};
const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const safeRead=(key:string)=>{try{return localStorage.getItem(key)}catch{return null}};
const safeWrite=(key:string,value:string)=>{try{localStorage.setItem(key,value)}catch{/* private browsing may disallow storage */}};
const WIDTH_KEY='illustro.m07.rightWidth',BOX_KEY='illustro.m07.boxExpansion';
const actionLabels:Readonly<Record<string,readonly [string,string][]>>={
  drawing:[['ブラシ','paint'],['消しゴム','erase'],['混色','smudge'],['ぼかし','softBlur'],['指先','fingerDrag'],['修復','repairInk']],
  'fill-color-region':[['スマート塗り','smartFill'],['スポイト','eyedropper'],['色を選ぶ','colorPage']],
  'vector-text-shape':[['図形・グラデーション','shapes']],
  'reference-assets':[['参考資料ボード','referenceBox'],['素材庫','assetsBox']],
  'guides-rulers':[['定規・ガイド','rulers']],
  'adjust-filter-retouch':[['補正・効果','workspaceEffects'],['修復ブラシ','repair:heal'],['範囲パッチ','repair:patch'],['クローン','repair:clone']],
  'selection-transform':[['選択範囲','selection'],['変形','transform'],['レイヤーを移動','move']],
  'layers-compositing':[['レイヤー画面','layer'],['レイヤー追加','addLayerPage']],
  'canvas-view':[['画面を移動する','panView'],['全体表示','fitView'],['回転を戻す','resetRotation']],
  'history-automation':[['作品の履歴','openArtworkHistory'],['元に戻す','undo'],['やり直す','redo'],['操作セットを記録・再生','automationBox']],
  'document-output':[['新規キャンバス','new'],['作品を開く','open'],['作品情報','documentInfoOpen'],['作品を保存','save'],['別名保存','saveCopy'],['自動保存から戻す','recover'],['PNG / JPEG / WebP','exportImage']],
  'workspace-settings':[['パネル一覧','workspaceToggle']],
};
export function installShellUi(onLayerPageChange?:(open:boolean)=>void):ShellControl{
  const workspace=byId<HTMLElement>('workspace'),rightDock=byId<HTMLElement>('rightDock'),page=byId<HTMLElement>('layerPage');
  const drawer=byId<HTMLButtonElement>('drawer'),compact=matchMedia('(max-width: 1000px), (max-height: 540px), (orientation: portrait)'),coarse=matchMedia('(any-pointer:coarse)'),touch=()=>coarse.matches||navigator.maxTouchPoints>0;
  const toggle=byId<HTMLButtonElement>('workspaceToggle'),layer=byId<HTMLButtonElement>('layer');
  // Browsers can leave :hover visually latched after a touchscreen tap.
  // Track the ACTUAL last pointing device, not just viewport width / UA:
  // Android tablets can attach a mouse, and a pen may not offer hover.
  // Keyboard focus-visible remains independent of this pointer state.
  const root=document.documentElement;
  const setInput=(mode:'hover'|'touch')=>{
    if(root.dataset.uiInput!==mode)root.dataset.uiInput=mode;
  };
  setInput(matchMedia('(hover:hover) and (pointer:fine)').matches?'hover':'touch');
  document.addEventListener('pointerdown',event=>{
    setInput(event.pointerType==='mouse'?'hover':'touch');
  },{capture:true});
  document.addEventListener('pointermove',event=>{
    if(event.pointerType==='mouse')setInput('hover');
  },{capture:true});
  document.addEventListener('click',event=>{
    // Tapped buttons must not retain a pressed/focus halo. Do not blur
    // keyboard-triggered clicks (detail=0) or focus inside form controls.
    if(root.dataset.uiInput!=='touch'||event.detail===0)return;
    const button=event.target instanceof Element?event.target.closest('button'):null;
    if(button&&document.activeElement===button&&!button.matches('[aria-expanded=true],[role=combobox]'))button.blur();
  });

  const colorButton=byId<HTMLButtonElement>('colorPage'),brushButton=byId<HTMLButtonElement>('brushPage');
  const collapse=byId<HTMLButtonElement>('close'), mobileToggle=byId<HTMLButtonElement>('dockCompactToggle');
  const panelButtons=[...rightDock.querySelectorAll<HTMLButtonElement>('[data-workspace-panel]')];
  let dockOpen=!compact.matches,panel='colorBox',dockTrigger:HTMLElement=layer;
  const boxId=(domId:string)=>RIGHT_BOXES.find(box=>box[2]===domId)?.[0]??'';
  // The production dock has a horizontal footer. The older QA shell still
  // budgets for the vertical tab column. Preserve explicit width choices.
  const horizontalTabs=document.body.dataset.appMode==='production';
  const defaultWidth=()=>horizontalTabs?300:touch()?340:332;
  let width=defaultWidth(),resizing:{pointerId:number;original:number}|null=null,layerOpen=false,expanded:Record<string,boolean>={};
  const savedWidth=Number(safeRead(WIDTH_KEY));if(Number.isFinite(savedWidth)&&savedWidth>0)width=savedWidth;
  try{expanded=JSON.parse(safeRead(BOX_KEY)||'{}') as Record<string,boolean>;}catch{expanded={};}
  const minimum=()=>!horizontalTabs&&touch()?320:288;
  const clamp=(value:number)=>Math.min(440,Math.max(minimum(),Math.round(value)));
  let closing=false;
  const sheetLayout=()=>compact.matches&&matchMedia('(max-width:679px) and (min-height:501px), (max-width:559px)').matches;
  const cancelClose=()=>{
    if(!closing)return;
    closing=false;
    rightDock.inert=false;
    panelMotion(rightDock,true,undefined,sheetLayout());
  };
  const boxStack=byId<HTMLElement>('boxStack');
  const positions=new Map<string,number>();
  let currentPage='',scrollKey='',restoreFrame=0;
  const pageKey=(page:string)=>{
    const tool=page==='documentBox'&&byId('documentBoxBody').dataset.activeToolPanel;
    return tool?page+':'+tool:page;
  };
  // A tool may hide its content before opening its successor. Remember the
  // last usable position before the shorter page clamps the shared scroller.
  boxStack.addEventListener('scroll',()=>{
    if(scrollKey&&scrollKey===pageKey(currentPage)&&scrollKey!==currentPage&&boxStack.clientHeight)
      positions.set(scrollKey,boxStack.scrollTop);
  },{passive:true});
  const showPage=(next:string,fromTool=false)=>{
    const changed=next!==currentPage;
    const key=fromTool?'':pageKey(next);
    const restore=changed||key!==scrollKey;
    currentPage=next;
    if(restore)cancelAnimationFrame(restoreFrame);
    scrollKey=key;
    const id=boxId(next);
    for(const section of boxStack.querySelectorAll<HTMLElement>(':scope > .workspace-box, :scope > .c04-panel-placeholder')){
      const hidden=!next||next==='layers'||section.dataset.boxId!==id;
      if(section.hidden!==hidden)section.hidden=hidden;
    }
    if(fromTool){
      // The tool sets its active section and expands details in this task.
      // Scroll once with the final layout, before the first paint.
      cancelAnimationFrame(restoreFrame);
      restoreFrame=requestAnimationFrame(()=>{
        if(currentPage!==next)return;
        scrollKey=pageKey(next);
        boxStack.scrollTop=positions.get(scrollKey)??0;
      });
    }else if(restore&&next&&next!=='layers'){
      const top=positions.get(key)??0;
      if(top||positions.size)boxStack.scrollTop=top;
      if(top&&boxStack.scrollTop!==top)restoreFrame=requestAnimationFrame(()=>{boxStack.scrollTop=top;});
    }
  };
  const index=document.createElement('div');
  index.id='pageIndex';index.hidden=true;index.ariaLabel='パネル一覧';
  rightDock.append(index);
  // A text change anywhere in the editor could invalidate the whole dock
  // via its ancestor :has() rules. Track the few layout inputs directly.
  const syncIndex=()=>rightDock.toggleAttribute('data-page-index',!index.hidden);
  // Adaptive layout can also hide the index during a screen rotation.
  new MutationObserver(syncIndex).observe(index,{attributes:true,attributeFilter:['hidden']});
  const syncPresentation=(fromTool=false)=>{
    const isCompact=compact.matches;
    const previous=currentPage;
    const destination=layerOpen?'layers':panel;
    if(scrollKey&&scrollKey!=='layers'&&(!dockOpen||destination!==currentPage)&&
      scrollKey===pageKey(currentPage)&&boxStack.clientHeight)
      positions.set(scrollKey,boxStack.scrollTop);
    if(!dockOpen)index.hidden=true;
    syncIndex();
    document.body.classList.toggle('workspace-sheet',isCompact);
    document.body.classList.toggle('workspace-sheet-open',isCompact&&dockOpen);
    const opening=dockOpen&&rightDock.classList.contains('dock-collapsed');
    rightDock.inert=closing||isCompact&&!dockOpen;
    rightDock.classList.toggle('open',dockOpen);
    if(rightDock.dataset.panel!==destination)rightDock.dataset.panel=destination;
    if(rightDock.dataset.box!==boxId(panel))rightDock.dataset.box=boxId(panel);
    showPage(dockOpen?destination:'',fromTool);
    rightDock.classList.toggle('dock-collapsed',!dockOpen);
    document.body.classList.toggle('right-collapsed',!isCompact&&!dockOpen);
    // Layer management is an explicit destination, not a companion to every tool.
    rightDock.classList.remove('studio-split');
    workspace.style.display=layerOpen?'none':'';
    page.hidden=!layerOpen;
    workspace.inert=!dockOpen||layerOpen;
    page.inert=!dockOpen||!layerOpen;
    drawer.setAttribute('aria-expanded',String(dockOpen&&!layerOpen));
    layer.setAttribute('aria-expanded',String(dockOpen&&layerOpen));
    byId('workspaceLayers').setAttribute('aria-pressed',String(dockOpen&&layerOpen));
    collapse.setAttribute('aria-expanded',String(dockOpen));
    collapse.setAttribute('aria-label',dockOpen?'作業パネルを折りたたむ':'作業パネルを広げる');
    mobileToggle.setAttribute('aria-expanded',String(dockOpen));
    for(const button of panelButtons)button.setAttribute('aria-pressed',String(dockOpen&&!layerOpen&&button.dataset.workspacePanel===panel));
    colorButton.setAttribute('aria-expanded',String(dockOpen&&panel==='colorBox'&&!layerOpen));
    brushButton.setAttribute('aria-expanded',String(dockOpen&&panel==='brushBox'&&!layerOpen));
    if(opening&&!resizing)panelMotion(rightDock,true,undefined,sheetLayout());
    else if(previous&&previous!==currentPage&&currentPage&&!closing&&!resizing&&!rightDock.inert){
      const order=['brushBox','colorBox','layers',...panelButtons.map(b=>b.dataset.workspacePanel)];
      const direction=Math.sign(order.indexOf(currentPage)-order.indexOf(previous));
      enterGroup(layerOpen?page:boxStack,direction);
    }
  };
  document.addEventListener('illustro:panel-placement-change',()=>{
    if(!layerOpen&&byId(panel+'Body')?.closest('.c04-panel-float')){
      const fallback=['colorBox','brushBox',...RIGHT_BOXES.map(b=>b[2])].find(id=>id!=='layersBox'&&byId(id+'Body')?.closest('#boxStack'));
      if(fallback){panel=fallback;const body=byId(panel+'Body');stopPanelMotion(body);body.inert=false;body.hidden=false;byId(panel+'Body').closest('.workspace-box')?.querySelector('.box-toggle')?.setAttribute('aria-expanded','true');}
      else dockOpen=false;
    }
    syncPresentation();
  });
  const applyWidth=(value:number,persist=false)=>{
    if(!compact.matches&&value<minimum()-36&&resizing){dockOpen=false;syncPresentation();return;}
    const next=clamp(value);
    if(resizing&&next===width&&!persist)return;
    width=next;document.documentElement.style.setProperty('--workspace',width+'px');
    const slider=byId<HTMLInputElement>('width');slider.min=String(minimum());slider.max='440';slider.value=String(width);
    byId<HTMLOutputElement>('widthValue').textContent=width+'px';
    const splitter=byId('splitter');splitter.setAttribute('aria-valuemin',String(minimum()));splitter.setAttribute('aria-valuenow',String(width));
    if(!resizing)syncPresentation();
    if(persist)safeWrite(WIDTH_KEY,String(width));
    if(!byId<HTMLElement>('allFeaturesPanel').hidden)positionFeature();
  };
  for(const [sourceId,label,glyph] of [['layerGroupSelected','選択中のレイヤーをフォルダに入れる','group'],['duplicateLayer','複製','copy'],['deleteLayer','削除','trash']] as const){
    const source=byId<HTMLButtonElement>(sourceId),button=document.createElement('button');
    button.type='button';button.title=button.ariaLabel=label;button.innerHTML=icon(glyph);
    button.dataset.layerCommand=sourceId;button.onclick=()=>source.click();
    const sync=()=>{button.disabled=source.disabled;};
    new MutationObserver(sync).observe(source,{attributes:true,attributeFilter:['disabled']});sync();
    byId('layerSettingsTrigger').before(button);
  }
  const layerMenu=byId('layerActionsMenu'),layerTrigger=byId<HTMLButtonElement>('layerSettingsTrigger');
  const layerDetails=[byId<HTMLDetailsElement>('layerComps'),byId<HTMLDetailsElement>('layerVectorMask')];
  const layerPositions=new Map<HTMLDetailsElement|null,number>();
  layerMenu.removeAttribute('popover');layerMenu.classList.remove('editor-popover');
  layerTrigger.removeAttribute('popovertarget');
  const controls=page.querySelector('.layer-properties')!;
  const clip=document.createElement('div');clip.className='studio-clip';
  clip.append(byId('layerClipping'),byId('layerClippingStatus'));
  controls.after(clip);
  let activeLayerDetail:HTMLDetailsElement|null=null;
  function showLayerDetail(next:HTMLDetailsElement|null){
    const previous=activeLayerDetail;activeLayerDetail=next;
    for(const detail of layerDetails){
      detail.classList.toggle('layer-focused-detail',detail===next);
      detail.open=detail===next;
    }
    layerMenu.classList.toggle('layer-detail-active',!!next);
    layerPositions.set(previous,layerSettings.body.scrollTop);
    layerSettings.body.scrollTop=layerPositions.get(next)??0;
    layerSettings.label.textContent=next===layerDetails[0]?'表示案':next===layerDetails[1]?'レイヤーマスク':'レイヤー操作';
    if(previous&&!next&&!layerSettings.detail.hidden)previous.querySelector('summary')?.focus({preventScroll:true});
  }

  for(const detail of layerDetails)detail.querySelector('summary')!.addEventListener('click',event=>{
    event.preventDefault();
    showLayerDetail(detail);
    if(event.detail===0)layerSettings.header.querySelector('button')?.focus({preventScroll:true});
  });
  // A real, persistent child pane of the dock, not a floating popover.
  const layerSettings=installWorkspaceDetails('レイヤー操作','layers',layerTrigger,{
    onVisibility:visible=>{if(!visible&&activeLayerDetail)showLayerDetail(null);},
    onEscape:()=>{if(!activeLayerDetail)return false;showLayerDetail(null);return true;}
  });
  layerSettings.header.querySelector('button')?.addEventListener('click',event=>{
    if(activeLayerDetail){event.stopImmediatePropagation();showLayerDetail(null);}
  },true);
  layerSettings.body.append(layerMenu);
  const toolbar=page.querySelector<HTMLElement>('.layer-toolbar')!;
  const trash=toolbar.querySelector('[data-layer-command="deleteLayer"]')!;
  trash.before(byId('layerClipping'));
  layerTrigger.innerHTML=icon('more');layerTrigger.title=layerTrigger.ariaLabel='レイヤー操作';
  const oldFilters=layerMenu.querySelector<HTMLDetailsElement>('.layer-filters')!;
  const filters=document.createElement('div');filters.append(...oldFilters.querySelectorAll('label'));oldFilters.remove();
  const search=document.createElement('button');search.type='button';search.innerHTML=icon('search');
  search.title=search.ariaLabel='レイヤーを検索';
  const name=byId('selectedLayerName').closest('label')!,tag=byId('selectedLayerTag').closest('label')!;
  const exclude=byId('excludeInk').closest('label')!,container=name.parentElement!;
  name.firstChild!.textContent='名前 ';tag.firstChild!.textContent='色タグ ';
  container.prepend(name,tag,exclude);
  const layerList=byId('layerPageList');
  layerList.before(filters);filters.hidden=true;filters.id='inlineLayerFilters';
  filters.setAttribute('role','search');
  search.setAttribute('aria-controls',filters.id);search.ariaExpanded='false';
  const query=byId<HTMLInputElement>('layerSearch');
  query.placeholder='レイヤー名';query.ariaLabel='名前で検索';
  const clear=document.createElement('button');clear.type='button';clear.textContent='解除';
  const tagFilter=byId<HTMLSelectElement>('layerTagFilter'),kindFilter=byId<HTMLSelectElement>('layerKindFilter');
  const refreshTagFilter=tagChoices(tagFilter);
  tagChoices(byId<HTMLSelectElement>('selectedLayerTag'));
  const hint=document.createElement('button');hint.type='button';hint.className='filterHint';name.after(hint);hint.hidden=true;
  filters.append(clear);
  let position=0;
  function refreshFilter(){
    const active=!!(query.value||tagFilter.value||kindFilter.value);
    search.ariaPressed=String(active);hint.hidden=!active;
    hint.textContent='絞り込み　'+[query.value,...[tagFilter,kindFilter].map(s=>s.value?s.selectedOptions[0]?.textContent:'')].filter(Boolean).join('・');
    if(active)filters.hidden=false;
    search.ariaExpanded=String(!filters.hidden);
  }
  function openFilter(){
    if(filters.hidden)position=layerList.scrollTop;
    filters.hidden=false;refreshFilter();query.focus({preventScroll:true});
  }
  const reset=()=>{
    query.value=tagFilter.value=kindFilter.value='';refreshTagFilter();
    filters.hidden=true;refreshFilter();query.dispatchEvent(new Event('input',{bubbles:true}));
    layerList.scrollTop=position;search.focus({preventScroll:true});
  };
  clear.id='clearLayerFilters';
  clear.onclick=reset;
  hint.onclick=()=>{layerSettings.show(false);openFilter();};
  search.onclick=()=>filters.hidden?openFilter():reset();
  filters.addEventListener('input',refreshFilter);filters.addEventListener('change',refreshFilter);
  filters.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector(':popover-open')){e.preventDefault();reset();}});
  const lock=document.createElement('button');lock.type='button';lock.innerHTML=icon('lock');
  // A filtered list can omit the active layer, or have several pressed rows
  // in batch mode. Never choose the first visible row as the lock target.
  const fullLock=byId<HTMLButtonElement>('layerFullLock');
  lock.id='layerQuickLock';lock.dataset.layerCommand=fullLock.id;
  lock.onclick=()=>fullLock.click();
  const syncLock=()=>{
    lock.disabled=fullLock.disabled;
    lock.title=lock.ariaLabel=fullLock.textContent||'レイヤーのロック';
    lock.ariaPressed=fullLock.ariaPressed;
  };
  new MutationObserver(syncLock).observe(fullLock,{attributes:true,attributeFilter:['aria-pressed','disabled']});syncLock();
  const locks=partialLocks(byId('layerAlphaLock'),fullLock,byId('layerContentLock'),byId('layerPositionLock'));
  const mask=document.createElement('button');mask.type='button';mask.id='layerQuickMask';
  mask.innerHTML=icon('mask');mask.title=mask.ariaLabel='レイヤーマスク';
  mask.onclick=()=>byId('layerVectorMask').dispatchEvent(new Event('illustro:open-layer-settings'));
  controls.querySelector('.layer-blend-fields')!.append(locks.quick,lock,mask);
  const row=document.createElement('div');row.className='layerQuickActions';
  const batchShortcut=document.createElement('button');batchShortcut.type='button';
  const batchSource=byId<HTMLButtonElement>('layerBatchToggle');
  batchShortcut.innerHTML=icon('selection')+'複数選択';
  batchShortcut.onclick=()=>batchSource.click();
  const syncBatch=()=>{
    batchShortcut.disabled=batchSource.disabled;
    batchShortcut.ariaPressed=batchSource.ariaPressed;
  };
  new MutationObserver(syncBatch).observe(batchSource,{attributes:true,attributeFilter:['aria-pressed','disabled']});syncBatch();
  row.append(batchShortcut,search,layerTrigger);controls.append(row);
  const merge=byId<HTMLButtonElement>('mergeLayerDown');
  const down=document.createElement('button');down.type='button';down.innerHTML=icon('merge');
  down.title=down.ariaLabel='下へ結合';down.onclick=()=>merge.click();
  const syncMerge=()=>{down.disabled=merge.disabled;};
  new MutationObserver(syncMerge).observe(merge,{attributes:true,attributeFilter:['disabled']});syncMerge();
  trash.before(down);
  const layerStart=document.createElement('div');layerStart.className='layer-start-actions';
  const links=document.createElement('button');links.type='button';links.id='layerPlaceImage';
  links.innerHTML=icon('reference')+'画像を配置';
  links.onclick=()=>{
    openBox('documentBox');
    const target=byId('documentBoxBody').querySelector<HTMLDetailsElement>('[data-edit-panel="image-link"]');
    if(target){target.open=true;target.dispatchEvent(new Event('illustro:open-layer-settings'));}
  };
  const place=document.createElement('button');place.type='button';
  place.title=place.ariaLabel='画像を配置';place.innerHTML=icon('reference');
  place.onclick=()=>links.click();byId('addLayerPage').after(place);
  layerStart.append(batchSource,links);
  layerMenu.querySelector('.layer-page-meta')!.after(layerStart);
  const batch=byId('layerBatchActions'),done=document.createElement('button');
  done.type='button';done.innerHTML=icon('check');done.ariaLabel=done.title='複数選択を終了';
  done.onclick=()=>byId('layerBatchToggle').click();batch.append(done);
  page.append(batch);
  layerMenu.addEventListener('illustro:close-layer-settings',()=>layerSettings.show(false));
  const setLayerPage=(open:boolean,keyboardNavigation=false)=>{
    if(open){index.hidden=true;cancelClose();}
    if(layerOpen===open&&(!open||dockOpen))return;
    if(!open)layerSettings.show(false);
    if(open){closeOnToolExit=false;document.dispatchEvent(new CustomEvent('illustro:panel-jump',{detail:'layers'}));}
    layerOpen=open;
    if(open)dockOpen=true;
    if(open)dockTrigger=layer;
    syncPresentation();
    onLayerPageChange?.(open);
    if(keyboardNavigation)(open?byId('addLayerPage'):layer)?.focus({preventScroll:true});
  };
  for(const id of ['accessLayers','accessLocks']){
    const jump=document.createElement('button');jump.type='button';jump.hidden=true;jump.id=id;
    jump.onclick=()=>{
      cancelClose();setLayerPage(true);
      layerSettings.show(id==='accessLocks');
      if(id==='accessLocks'){
        showLayerDetail(null);
        locks.more.open=true;
        const control=layerMenu.querySelector<HTMLButtonElement>('button[aria-pressed=true][id$=Lock]')??fullLock;
        control.scrollIntoView({block:'nearest'});
      }
    };
    page.append(jump);
  }
  layer.onclick=event=>layerOpen&&dockOpen&&!closing?close():setLayerPage(true,event.detail===0);
  byId<HTMLButtonElement>('workspaceLayers').onclick=event=>index.hidden&&layerOpen&&dockOpen&&!closing?close():setLayerPage(true,event.detail===0);
  byId('closeLayerPage').onclick=event=>setLayerPage(false,event.detail===0);
  const vectorMask=byId<HTMLDetailsElement>('layerVectorMask');
  vectorMask.addEventListener('illustro:open-layer-settings',()=>{
    if(!layerOpen||!dockOpen)setLayerPage(true);
    layerSettings.show(true);
    showLayerDetail(vectorMask);
  });
  const close=(focus=false,sheetOffset=0,speed=0)=>{
    if(!dockOpen||closing)return;
    closing=true;
    rightDock.inert=true;
    if(focus){
      const target=dockTrigger.isConnected&&dockTrigger.checkVisibility()&&!rightDock.contains(dockTrigger)?dockTrigger:byId('allFeatures');
      target.focus({preventScroll:true});
    }
    panelMotion(rightDock,false,()=>{
      closing=false;
      closeOnToolExit=false;
      layerSettings.show(false);dockOpen=false;syncPresentation();
    },sheetLayout(),sheetOffset,undefined,speed);
  };
  rightDock.addEventListener('illustro:close-dock',()=>close());
  rightDock.addEventListener('illustro:open-dialog-page',()=>{cancelClose();dockOpen=true;syncPresentation();});
  let closeOnToolExit=false;
  const toolBody=byId('documentBoxBody');
  const toolSection=toolBody.closest<HTMLElement>('.workspace-box');
  const syncDockTool=()=>{
    const action=toolBody.dataset.activeToolPanel;
    toolSection?.toggleAttribute('data-tool-active',action!==undefined);
    // Floating a panel moves its whole section out of the box stack.
    const active=rightDock.contains(toolBody)?action:undefined;
    if(rightDock.dataset.dockTool===active)return;
    if(active===undefined)delete rightDock.dataset.dockTool;
    else rightDock.dataset.dockTool=active;
  };
  const dockTool=new MutationObserver(syncDockTool);
  dockTool.observe(toolBody,{attributes:true,attributeFilter:['data-active-tool-panel']});
  dockTool.observe(boxStack,{childList:true});
  syncDockTool();
  const toolExit=new MutationObserver(()=>{
    if(toolBody.dataset.activeToolPanel||!closeOnToolExit)return;
    closeOnToolExit=false;
    if(!dockOpen||layerOpen||panel!=='documentBox')return;
    close();
  });
  toolExit.observe(toolBody,{attributes:true,attributeFilter:['data-active-tool-panel']});
  function openBox(id:string,trigger?:HTMLElement,keyboard=false,fromTool=false){
    cancelClose();
    if(id==='layersBox'||id==='layers'){setLayerPage(true,keyboard);return;}
    if(!boxId(id))return;
    index.hidden=true;syncIndex();
    const section=byId(id+'Body')?.closest<HTMLElement>('.workspace-box');
    if(section?.classList.contains('c04-panel-float')){
      section.parentElement?.append(section);
      if(section.querySelector('.box-toggle')?.getAttribute('aria-expanded')==='false')section.querySelector<HTMLElement>('.box-toggle')?.click();
      return;
    }
    if(id==='documentBox'){
      if(panel!=='documentBox'||layerOpen||!dockOpen)closeOnToolExit=true;
      delete toolBody.dataset.activeToolPanel;
      // An explicit navigation owns the next page. Don't close it for the previous tool.
      toolExit.takeRecords();
    }else closeOnToolExit=false;
    // Jump straight to the destination. Restoring the old page here first
    // measured a hidden scroller and fired the layer-change callback twice.
    if(layerOpen){layerSettings.show(false);layerOpen=false;}
    dockOpen=true;
    panel=id;
    dockTrigger=trigger??(panel==='colorBox'?colorButton:panel==='brushBox'?brushButton:byId('allFeatures'));
    syncPresentation(fromTool);
    document.dispatchEvent(new CustomEvent<string>('illustro:panel-jump',{detail:panel}));
    onLayerPageChange?.(false);
    if(section){
      const button=section.querySelector<HTMLButtonElement>('.box-toggle');
      if(button?.getAttribute('aria-expanded')==='false')button.click();
      if(id==='automationBox'){
        const macros=section.querySelector<HTMLDetailsElement>('.c04-simple-macros');if(macros)macros.open=true;
      }

      if(keyboard){
        const entry=id==='brushBox'?section.querySelector<HTMLElement>('.brush-catalog [aria-pressed=true]'):null;
        (entry??section.querySelector<HTMLElement>('.box-toggle:not([hidden]),.box-more'))?.focus();
      }
    }
  }

  const toggleWorkspace=(event:MouseEvent)=>{
    if(dockOpen&&!closing){close(event.detail===0);return;}
    cancelClose();
    dockOpen=true;dockTrigger=event.currentTarget as HTMLElement;
    showFeature(false);syncPresentation();
    if(event.detail===0)byId('close').focus({preventScroll:true});
  };
  toggle.onclick=event=>showPanelList(event.detail===0);
  const morePages=document.createElement('button');
  morePages.id='morePages';morePages.type='button';morePages.title=morePages.ariaLabel='パネル一覧';
  morePages.innerHTML=icon('all');
  morePages.onclick=event=>{
    cancelClose();
    if(!index.hidden){index.hidden=true;return;}
    if(!dockOpen){dockOpen=true;syncPresentation();}
    populate(index);
    index.hidden=false;syncIndex();
    if(event.detail===0)index.querySelector('button')?.focus({preventScroll:true});
  };
  rightDock.querySelector('.workspace-tab-scroll')!.before(morePages);
  drawer.onclick=toggleWorkspace;
  mobileToggle.onclick=toggleWorkspace;
  collapse.onclick=()=>{if(dockOpen)close();else{dockOpen=true;syncPresentation();if(layerOpen)onLayerPageChange?.(true);}};
  for(const button of panelButtons)button.onclick=()=>{
    const target=button.dataset.workspacePanel;
    if(target&&!closing&&dockOpen&&!layerOpen&&target===panel)close();
    else if(target)openBox(target,button);
  };
  byId('layersPage').onclick=event=>setLayerPage(true,event.detail===0);
  const togglePanel=(id:string,button:HTMLElement,event:MouseEvent)=>{
    if(index.hidden&&!closing&&dockOpen&&!layerOpen&&panel===id){close();return;}
    openBox(id,button,event.detail===0);
  };
  colorButton.onclick=event=>togglePanel('colorBox',colorButton,event);
  brushButton.onclick=event=>togglePanel('brushBox',brushButton,event);
  // Box operation menus share the same light-dismiss behavior as floating
  // palettes. Only one may be expanded; their Box body state is independent.
  const closeBoxMenus=(except:HTMLElement|null=null,returnFocus=false)=>{
    for(const menu of document.querySelectorAll<HTMLElement>('.box-more-menu')){
      if(menu.hidden||menu===except)continue;
      const opener=menu.closest('.workspace-box')?.querySelector<HTMLButtonElement>('.box-more');
      menu.hidden=true;opener?.setAttribute('aria-expanded','false');
      if(returnFocus&&menu.contains(document.activeElement))opener?.focus({preventScroll:true});
    }
  };
  const positionBoxMenu=(menu:HTMLElement)=>{
    const stack=byId<HTMLElement>('boxStack').getBoundingClientRect();
    const heading=menu.closest<HTMLElement>('.workspace-box')?.querySelector<HTMLElement>('.box-heading');
    if(!heading)return;
    if(heading.closest('.c04-panel-float')){
      menu.dataset.placement='below';
      menu.style.removeProperty('--box-menu-above');
      return;
    }
    // Floating menus never resize the Box stack; select the direction with
    // adequate visible room, including when the list has been scrolled.
    menu.dataset.placement='below';
    const rect=heading.getBoundingClientRect();
    const height=menu.getBoundingClientRect().height;
    const roomBelow=stack.bottom-rect.bottom-6,roomAbove=rect.top-stack.top-6;
    if(roomBelow<height&&roomAbove>roomBelow){
      menu.dataset.placement='above';
      // Offset is measured from the Box TOP, not from its full height.
      // This keeps the opener visible even for tall expanded Boxes.
      menu.style.setProperty('--box-menu-above',Math.round(-height-4)+'px');
    }
  };
  const persistBoxes=()=>safeWrite(BOX_KEY,JSON.stringify(expanded));
  const setBoxExpansion=(section:HTMLElement,open:boolean,interactive=true)=>{
    const id=section.dataset.boxId;if(!id)return;
    const control=section.querySelector<HTMLButtonElement>('.box-toggle');
    const body=section.querySelector<HTMLElement>('.box-body');
    if(!control||!body)return;
    control.setAttribute('aria-expanded',String(open));
    control.setAttribute('aria-label',section.querySelector('.box-name')?.textContent+'を'+(open?'折りたたむ':'開く'));
    body.inert=!open;
    if(!interactive){
      stopPanelMotion(body);body.hidden=!open;
    }else if(open){
      body.hidden=false;
      panelMotion(body,true,undefined,true);
    }else if(!body.hidden)panelMotion(body,false,()=>{body.hidden=true;},true);
    if(interactive){expanded[id]=open;persistBoxes();}
  };
  for(const [id,,domId,defaultOpen] of RIGHT_BOXES){
    const section=byId(domId+'Body')?.closest<HTMLElement>('.workspace-box');if(!section)continue;
    const control=section.querySelector<HTMLButtonElement>('.box-toggle')!;
    // A dock page already has a single outer close action. A detached
    // window can still collapse independently.
    const syncHeading=()=>{
      const single=!section.closest('.c04-panel-float')&&document.body.classList.contains('studio');
      control.hidden=single;
      for(const entry of section.querySelectorAll<HTMLElement>('[data-collapse-box],[data-expand-box]'))entry.hidden=single;
      if(single&&control.ariaExpanded==='false')setBoxExpansion(section,true,false);
    };
    new MutationObserver(syncHeading).observe(section,{attributes:true,attributeFilter:['class']});
    requestAnimationFrame(syncHeading);
    // Heading text and summary are not inside a button, and never trigger it.
    control.onclick=()=>setBoxExpansion(section,control.getAttribute('aria-expanded')!=='true');
    // Titles and summaries are static labels. They must neither collapse the
    // Box nor move keyboard focus when tapped, especially on Android.
    const more=section.querySelector<HTMLButtonElement>('.box-more')!,menu=section.querySelector<HTMLElement>('.box-more-menu')!;
    more.onclick=event=>{
      const opening=menu.hidden;
      closeBoxMenus();
      menu.hidden=!opening;
      more.setAttribute('aria-expanded',String(opening));
      if(opening){
        positionBoxMenu(menu);
        if(event.detail===0)menu.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true});
      }
    };
    menu.querySelector<HTMLButtonElement>('[data-collapse-box]')!.onclick=()=>{setBoxExpansion(section,false);menu.hidden=true;more.setAttribute('aria-expanded','false');if(document.documentElement.dataset.uiInput==='hover')control.focus({preventScroll:true});};
    menu.querySelector<HTMLButtonElement>('[data-expand-box]')!.onclick=()=>{setBoxExpansion(section,true);menu.hidden=true;more.setAttribute('aria-expanded','false');if(document.documentElement.dataset.uiInput==='hover')control.focus({preventScroll:true});};
    setBoxExpansion(section,id==='right.color'||(typeof expanded[id]==='boolean'?expanded[id]:defaultOpen),false);
  }
  const splitter=byId<HTMLElement>('splitter');
  splitter.addEventListener('pointerdown',e=>{
    if(compact.matches||!dockOpen||resizing)return;
    // Pen/touch resizing must explicitly begin on the visible grip, never on canvas.
    if(e.pointerType!=='mouse'&&!(e.target instanceof Element&&e.target.closest('.resize-grip')))return;
    resizing={pointerId:e.pointerId,original:width};
    splitter.setPointerCapture(e.pointerId);splitter.classList.add('dragging');e.preventDefault();
  });
  let widthFrame=0,latestWidth=0;
  splitter.addEventListener('pointermove',e=>{
    if(resizing?.pointerId!==e.pointerId)return;
    latestWidth=document.body.classList.contains('workspace-left-handed')?e.clientX:innerWidth-e.clientX;
    if(!widthFrame)widthFrame=requestAnimationFrame(()=>{widthFrame=0;if(resizing)applyWidth(latestWidth);});
  });
  const finish=(cancel=false)=>{
    if(!resizing)return;
    if(widthFrame){
      cancelAnimationFrame(widthFrame);widthFrame=0;
      if(!cancel)applyWidth(latestWidth);
    }
    const original=resizing.original;resizing=null;splitter.classList.remove('dragging');
    if(cancel)applyWidth(original);else applyWidth(width,true);
  };
  splitter.addEventListener('pointerup',e=>{if(resizing?.pointerId===e.pointerId)finish();});
  splitter.addEventListener('pointercancel',e=>{if(resizing?.pointerId===e.pointerId)finish(true);});
  splitter.addEventListener('lostpointercapture',()=>{if(resizing)finish(true);});
  splitter.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&resizing){finish(true);return;}
    const flipped=document.body.classList.contains('workspace-left-handed');
    const keys:Record<string,number>={ArrowLeft:flipped?-10:10,ArrowRight:flipped?10:-10,Home:defaultWidth()-width};
    if(e.key in keys){e.preventDefault();applyWidth(width+keys[e.key]!,true);}
  });
  byId<HTMLInputElement>('width').oninput=e=>applyWidth(Number((e.target as HTMLInputElement).value),true);
  byId('narrower').onclick=()=>applyWidth(width-24,true);
  byId('wider').onclick=()=>applyWidth(width+24,true);
  byId('resetWidth').onclick=()=>applyWidth(defaultWidth(),true);
  byId('hideWorkspace').onclick=event=>close(event.detail===0);
  const refreshLayout=()=>{
    if(compact.matches&&resizing)finish(true);
    else applyWidth(width);
  };
  window.addEventListener('resize',refreshLayout);
  compact.addEventListener('change',()=>{
    // Keep the current edit on screen when the side panel becomes a sheet.
    // A gallery alone, a dismissed panel or a hidden draft must stay closed.
    const editing=dockOpen&&!closing&&!layerOpen&&index.hidden&&panel==='effectsBox'&&
      rightDock.querySelector('.fx-editor:not([hidden],[inert]),#effectsBoxBody details[open] > .adjustment-controls:not([hidden])')?.checkVisibility();
    stopPanelMotion(rightDock);closing=false;dockOpen=!compact.matches||!!editing;refreshLayout();
  });
  const featurePanel=byId<HTMLElement>('allFeaturesPanel'),featureButton=byId<HTMLButtonElement>('allFeatures');
  const categories=byId<HTMLElement>('featuresCategories'),actions=byId<HTMLElement>('featuresActions'),items=byId<HTMLElement>('featuresItems');
  const featureSize=menuSizeMotion(featurePanel);
  // Keep the palette beside its launcher and inside the usable viewport.
  // Its height is capped and the category list scrolls rather than covering
  // the entire artwork or opening up at an unrelated screen position.
  function positionFeature(){
    if(featurePanel.hidden)return;
    const trigger=featureButton.getBoundingClientRect();
    const styles=getComputedStyle(document.documentElement);
    const railEdge=Number.parseFloat(styles.getPropertyValue('--rail'))||68;
    const topInset=Number.parseFloat(styles.getPropertyValue('--top'))||56;
    const margin=8,left=railEdge+margin,topLimit=topInset+margin;
    const mirrored=document.body.classList.contains('workspace-left-handed');
    const dockEdge=compact.matches||document.body.classList.contains('right-collapsed')
      ?(mirrored?0:innerWidth):(mirrored?rightDock.getBoundingClientRect().right:rightDock.getBoundingClientRect().left);
    const available=Math.max(170,mirrored?innerWidth-railEdge-dockEdge-3*margin:Math.min(innerWidth,dockEdge)-left-2*margin);
    const panelWidth=Math.min(348,available);
    const limitHeight=Math.max(150,Math.min(548,innerHeight-topLimit-2*margin));
    featurePanel.style.setProperty('--features-left',left+'px');
    featurePanel.style.setProperty('--features-right',(railEdge+margin)+'px');
    featurePanel.style.setProperty('--features-width',panelWidth+'px');
    featurePanel.style.setProperty('--features-max-height',limitHeight+'px');
    // The entry scale is still below 1 on first open.
    const panelHeight=featurePanel.offsetHeight;
    const targetTop=trigger.bottom-panelHeight;
    const panelTop=Math.max(topLimit,Math.min(targetTop,innerHeight-margin-panelHeight));
    featurePanel.style.setProperty('--features-top',Math.round(panelTop)+'px');
  }
  const list=byId<HTMLElement>('workspacePanelList');
  const listTitle=byId('workspacePanelTitle');
  function showPanelList(keyboard:boolean){
    const resize=featureSize.capture();
    if(featurePanel.hidden)showFeature(true);
    categories.hidden=true;actions.hidden=true;list.hidden=false;
    populate(listTitle);
    positionFeature();featurePanel.scrollTop=0;
    resize?.();sequence(listTitle,'button','x',7);
    if(keyboard)listTitle.querySelector('button')?.focus({preventScroll:true});
  }
  function populate(container:HTMLElement){
    const entries=RIGHT_BOXES.map(([,label,id])=>[id==='layersBox'?'layers':id,label] as const);
    container.replaceChildren();
    for(const [id,label] of entries){
      const button=document.createElement('button');
      button.type='button';button.textContent=label;
      const source=id==='layers'?'workspaceLayers':id==='colorBox'?'colorPage':id==='brushBox'?'brushPage':'';
      const glyph=source?byId(source):panelButtons.find(b=>b.dataset.workspacePanel===id);
      const symbol=glyph?.querySelector('svg');
      if(symbol)button.prepend(symbol.cloneNode(true));
      else button.insertAdjacentHTML('afterbegin',icon(id==='colorBox'?'color':id==='brushBox'?'presets':'workspace'));
      if(dockOpen&&(layerOpen?id==='layers':id===panel))button.setAttribute('aria-current','true');
      button.onclick=event=>{
        const keyboardSelection=event.detail===0;
        index.hidden=true;showFeature(false,keyboardSelection);
        if(id==='layers')setLayerPage(true,keyboardSelection);
        else if(id!==panel||!dockOpen||closing||layerOpen)openBox(id??'',featureButton,keyboardSelection);
      };
      container.append(button);
    }
  }
  byId('workspacePanelBack').onclick=event=>{
    const resize=featureSize.capture();
    categories.hidden=false;list.hidden=true;positionFeature();resize?.();
    sequence(categories,'button','x');
    if(event.detail===0)toggle.focus({preventScroll:true});
  };
  let previousCategory:HTMLButtonElement|null=null;
  const showFeature=(open:boolean,returnFocus=false,keyboardOpen=false)=>{
    if(open)closeBoxMenus();
    featureSize.stop();
    const focusWasInside=featurePanel.contains(document.activeElement);
    featurePanel.hidden=!open;featureButton.setAttribute('aria-expanded',String(open));
    if(open){
      categories.hidden=false;actions.hidden=true;list.hidden=true;
      const qa=document.getElementById('qaSummary') as HTMLDetailsElement|null;
      if(qa?.open)qa.open=false; // no overlapping floating panels
      positionFeature();featurePanel.scrollTop=0;
      if(previousCategory?.isConnected)cue(previousCategory);
      sequence(categories,'button','x');
      if(keyboardOpen)categories.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true});
    }else if(focusWasInside){
      if(returnFocus)featureButton.focus({preventScroll:true});
      else if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    }
  };
  featureButton.onclick=event=>showFeature(featurePanel.hidden!==false,false,event.detail===0);
  byId('featuresClose').onclick=event=>showFeature(false,event.detail===0);
  byId('featuresBack').onclick=event=>{
    const resize=featureSize.capture();
    categories.hidden=false;actions.hidden=true;positionFeature();resize?.();
    cue(previousCategory);sequence(categories,'button','x');
    if(event.detail===0)previousCategory?.focus({preventScroll:true});
  };
  categories.querySelectorAll<HTMLButtonElement>('[data-category]').forEach(button=>{
    if(!actionLabels[button.dataset.category??'']?.length){button.hidden=true;return;}
    button.onclick=event=>{
      const resize=featureSize.capture();
      previousCategory=button;
      const id=button.dataset.category||'',cat=FEATURE_CATEGORIES.find(entry=>entry[1]===id);
      byId('featuresTitle').textContent=cat?.[0]||'機能';
      items.replaceChildren();
      const entries=(actionLabels[id]??[]).map(([label,action])=>{
        const repair=action.startsWith('repair:');
        const control=byId<HTMLButtonElement>(repair?'smudge':action);
        const targetBox=boxId(action);
        return {label,enabled:targetBox?!!byId(action+'Body'):!!control&&!control.disabled,
          run(keyboard:boolean){
            showFeature(false,keyboard);
            if(targetBox)openBox(action,featureButton,keyboard);
            else if(repair)control?.dispatchEvent(new CustomEvent('illustro:repair',{detail:action.slice(7)}));
            else control?.click();
          }};
      });
      const available=entries.filter(entry=>entry.enabled);
      if(available.length===1){available[0]!.run(event.detail===0);return;}
      for(const {label,enabled,run} of entries){
        const btn=document.createElement('button');btn.type='button';btn.textContent=label;
        btn.disabled=!enabled;btn.onclick=event=>run(event.detail===0);items.append(btn);
      }
      categories.hidden=true;actions.hidden=false;positionFeature();resize?.();
      sequence(items,'button');
      if(event.detail===0){
        (items.querySelector<HTMLButtonElement>('button')||byId<HTMLButtonElement>('featuresBack')).focus({preventScroll:true});
      }
    };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button=>button.onclick=()=>byId<HTMLButtonElement>(button.dataset.action||'')?.click());
  // Light-dismiss transient menus without moving the canvas during a stroke.
  const qaEntry=document.getElementById('qaEntry') as HTMLButtonElement|null;
  const qaCard=document.getElementById('qaSummary') as HTMLDetailsElement|null;
  const qaPanel=document.getElementById('qaPanel') as HTMLDetailsElement|null;
  // M07 QA checklist stays reachable from its topbar button. On touch-first
  // devices it must NOT open as a floating sheet over the artwork by default.
  // Desktop mouse QA retains the historically visible initial checklist.
  if(touch()&&qaCard)qaCard.open=false;
  const syncQa=()=>{if(qaEntry&&qaCard&&qaPanel)qaEntry.setAttribute('aria-expanded',String(qaCard.open&&qaPanel.open));};
  const closeQa=()=>{
    if(!qaCard?.open)return;
    qaCard.open=false;
    syncQa();
  };
  if(qaEntry&&qaCard&&qaPanel){
    qaEntry.onclick=()=>{
      const next=!(qaCard.open&&qaPanel.open);
      if(next){closeBoxMenus();showFeature(false);qaCard.open=true;qaPanel.open=true;}
      else qaCard.open=false;
      syncQa();
    };
    qaCard.addEventListener('toggle',syncQa);
    qaPanel.addEventListener('toggle',syncQa);
    syncQa();
  }
  const floatingDockOpen=()=>dockOpen&&compact.matches;
  document.addEventListener('pointerdown',event=>{
    if(document.querySelector('dialog:modal'))return; // native modal owns dismissal
    const t=event.target;
    if(!(t instanceof Node))return;
    if(!index.hidden&&!rightDock.contains(t))index.hidden=true;
    if(!featurePanel.hidden&&!featurePanel.contains(t)&&!featureButton.contains(t))showFeature(false);
    if(qaCard?.open&&!qaCard.contains(t)&&!qaEntry?.contains(t))closeQa();
    // When drawing/outside the dock, dismiss on pointerdown so the same
    // stroke reaches Canvas. Inside the dock, DON'T fold a menu until click:
    // removing its inline layout during pointerdown shifts neighboring More
    // buttons away from pointerup and silently loses the click.
    if(!rightDock.contains(t)&&!(t instanceof Element&&t.closest('.c04-panel-float')))closeBoxMenus();
  },{capture:true});
  document.addEventListener('click',event=>{
    const t=event.target;
    if(!(t instanceof Node))return;
    // Finish clicks on OTHER controls before moving a floating Workspace:
    // moving QA / feature launchers on pointerdown causes a lost pointerup
    // and accidental non-activation, especially at tablet overlay widths.
    // A swatch action may replace its button before this bubbling click arrives.
    // The event path still identifies the original dock; a detached target does not.
    const path=event.composedPath();
    if(path.some(node=>node instanceof HTMLDialogElement))return;
    const clickedInsideDock=path.includes(rightDock)||
      (t instanceof Element&&!!t.closest('.c04-panel-float'));
    if(!clickedInsideDock)return;
    if(t instanceof Element&&t.closest('.box-more'))return;
    for(const menu of document.querySelectorAll<HTMLElement>('.box-more-menu')){
      if(!menu.hidden&&!event.composedPath().includes(menu)){
        const opener=menu.closest('.workspace-box')?.querySelector<HTMLButtonElement>('.box-more');
        menu.hidden=true;opener?.setAttribute('aria-expanded','false');
      }
    }
  });
  // Keyboard Tab away from a transient surface dismisses it just as a
  // pointer tap outside does, without trapping focus or requiring Esc.
  document.addEventListener('focusin',event=>{
    const target=event.target;
    if(!(target instanceof Node)||document.querySelector('dialog:modal'))return;
    if(!featurePanel.hidden&&!featurePanel.contains(target)&&!featureButton.contains(target))showFeature(false);
    if(qaCard?.open&&!qaCard.contains(target)&&!qaEntry?.contains(target))closeQa();
    for(const menu of document.querySelectorAll<HTMLElement>('.box-more-menu')){
      if(menu.hidden||menu.contains(target))continue;
      const opener=menu.closest('.workspace-box')?.querySelector<HTMLButtonElement>('.box-more');
      if(!opener?.contains(target)){menu.hidden=true;opener?.setAttribute('aria-expanded','false');}
    }
  });
  document.addEventListener('keydown',event=>{
    if(event.target instanceof Element&&event.target.closest('#studioNumberPad,#inlineLayerFilters,.workspace-details-pane,#quickControllerPanel,input[type=number],input.layer-inline-name,#selectedLayerName'))return;
    if(event.key==='Escape'&&!index.hidden){index.hidden=true;morePages.focus({preventScroll:true});event.preventDefault();return;}
    if(event.key!=='Escape'||event.defaultPrevented||document.querySelector('dialog:modal,#viewActions:popover-open,.workspace-options:popover-open,#quickControllerPanel:not([hidden])'))return;
    if(!layerSettings.detail.hidden){
      if(activeLayerDetail){showLayerDetail(null);event.preventDefault();return;}
      layerSettings.show(false);layerTrigger.focus({preventScroll:true});event.preventDefault();return;
    }
    if(resizing){finish(true);event.preventDefault();return;}
    // Escape dismisses only the most immediate surface, then its parent.
    const openMenu=[...document.querySelectorAll<HTMLElement>('.box-more-menu')].find(menu=>!menu.hidden);
    if(openMenu){closeBoxMenus(null,true);event.preventDefault();return;}
    if(!featurePanel.hidden){showFeature(false,true);event.preventDefault();return;}
    if(qaCard?.open){closeQa();qaEntry?.focus({preventScroll:true});event.preventDefault();return;}
    if(floatingDockOpen()){close(true);event.preventDefault();return;}
    if(layerOpen){setLayerPage(false);event.preventDefault();}
  },{capture:true});

  // Keep feedback available without reserving a permanent row of status text.
  const status=byId('status');
  installFeedback(status);
  const files=byId<HTMLElement>('fileActions');
  const fileButton=byId('fileActionsOpen'),saveState=byId('saveState');
  new MutationObserver(()=>{
    const error=/保存できません|保存待ち|未保存/.test(saveState.textContent??'');
    fileButton.toggleAttribute('data-storage-error',error);
    const label=error?'作品・自動保存に問題があります':'作品';
    if(fileButton.getAttribute('aria-label')!==label)fileButton.setAttribute('aria-label',label);
  }).observe(saveState,{childList:true,characterData:true,subtree:true});
  const view=byId<HTMLElement>('viewActions'),viewTrigger=byId('viewActionsOpen');
  const panButton=byId('panView');
  const reflectPan=()=>viewTrigger.toggleAttribute('data-panning',panButton.getAttribute('aria-pressed')==='true');
  new MutationObserver(reflectPan).observe(panButton,{attributes:true,attributeFilter:['aria-pressed']});
  reflectPan();
  const positionView=()=>{
    if(!view.matches(':popover-open'))return;
    const anchor=viewTrigger.getBoundingClientRect();
    const viewport=window.visualViewport;
    const left=(viewport?.offsetLeft??0)+8,top=(viewport?.offsetTop??0)+8;
    const right=left+(viewport?.width??innerWidth)-16,bottom=top+(viewport?.height??innerHeight)-16;
    view.style.maxWidth=Math.max(0,right-left)+'px';
    view.style.maxHeight=Math.max(0,Math.max(anchor.top-top,bottom-anchor.bottom)-6)+'px';
    const {width,height}=view.getBoundingClientRect();
    view.style.left=Math.max(left,Math.min(right-width,anchor.right-width))+'px';
    view.style.top=Math.max(top,Math.min(bottom-height,anchor.top-top>=height+6?anchor.top-height-6:anchor.bottom+6))+'px';
  };
  view.addEventListener('toggle',positionView);
  window.addEventListener('resize',positionView);
  window.visualViewport?.addEventListener('resize',positionView);
  new ResizeObserver(positionView).observe(viewTrigger);
  new MutationObserver(positionView).observe(document.body,{attributes:true,attributeFilter:['class']});
  files.addEventListener('click',event=>{
    if(event.target instanceof Element&&event.target.closest('#new,#open,#recover,#saveCopy,#exportImage'))files.hidePopover();
  });
  view.addEventListener('click',event=>{
    if(event.target instanceof Element&&event.target.closest('#panView,#c04FocusToggle,#c04FullscreenToggle'))view.hidePopover();
  });
  applyWidth(width);syncPresentation();
  return {workspace,drawer,openBox,openToolPanel:()=>openBox('documentBox',undefined,false,true),close,setLayerPage,layerPageOpen:()=>dockOpen&&layerOpen,refreshWidth:()=>applyWidth(width),
    checkpoint:()=>{
      const saved={dockOpen,panel,layerOpen,dockTrigger};
      return ()=>{
        stopPanelMotion(rightDock);closing=false;
        ({dockOpen,panel,layerOpen,dockTrigger}=saved);syncPresentation();onLayerPageChange?.(layerOpen);
      };
    },
  };
}

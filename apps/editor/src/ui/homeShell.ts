import {installSettingsOverview} from './settingsOverview';
import {workTransition,type WorkTravelHost} from './workTransition';
import {accentSettings} from './accent';
import {showTipEntry,animatedTips,tipIndexFor,nextHomeTip} from './homeTips';
import {tipPlayer} from './tips/player';
import {COMPACT_EDITOR_QUERY} from './adaptive';
import {drawShape,sizeRows} from './homeSizes';
import {homeStart,newestOthers,recentStrip,standardSizes} from './homeStart';
import {installLanguageSettings,uiLocale} from './language';
import {readInputInterruptions} from '../persistence/inputInterruption';
import {organizeWorks,installWorkFilters,installTipFilters} from './homeChoices';
import './homeFlow.css';
import {galleryImages,imageKey,type PreviewStatus} from './galleryImages';
import type {PreviewSize} from '../persistence/previewImages';
import {playMotion,motion} from './motion';
import {swipeDown} from './homeGestures';
import {resizeProof,revealThumb,carryTip,holdMark,shiftLibrary,enterHome,moveCards,moveUnderline,revealHome,showCards} from './homeMotion';
import {workFeedback} from './workFeedback';
import type {WorkEntry} from '../persistence/workLibrary';
import {canRecover,shouldReview,type RecoveryHint} from '../persistence/recoveryStatus';
import {icon} from './icons';
import {resolveDocumentDimensions,pixelToMillimeters,listCreationTemplates,storeCreationTemplate,removeCreationTemplate,type DocumentUnit,type TemplateContent} from '../documentSetup';

/** Illustro first-party Home skeleton. Artwork and storage stay owned by the editor. */
export type RecoverySummary = Readonly<RecoveryHint&{
  documentId: string; writerEpochId: string; title: string; protectedThrough: string; updatedAt: number;
}>;
export type HomeActions = Readonly<{
  createDocument: (width:number,height:number,name:string,background:'transparent'|'white',dpi:number,author:string,description:string,emptyDrawingLayer?:boolean,content?:TemplateContent)=>Promise<boolean>;
  onBlankDraftChange?: (width:number,height:number,name:string,background:'transparent'|'white',dpi:number,author:string,description:string)=>void;
  listWorks:()=>Promise<{works:WorkEntry[];lastWorkId:string|null}>;
  openWork:(id:string,rescue?:boolean)=>Promise<boolean>;
  exportWorks:(works:readonly WorkEntry[])=>void;
  readThumbnail:(id:string,revisionId:string,size?:PreviewSize)=>Promise<Blob|null>;
  repairPreview:(id:string|null,reason:'manual'|'visible'|'broken')=>void;
  currentCatalog:()=>{works:WorkEntry[];lastWorkId:string|null};
  activeWork:(id:string)=>boolean;
  renameWork:(id:string,name:string,ready:()=>void)=>Promise<void>;
  duplicateWork:(id:string)=>Promise<string|undefined>;
  deleteWork:(id:string,ready:()=>boolean)=>Promise<boolean>;
  listTrashedWorks:()=>Promise<readonly WorkEntry[]>;
  restoreWork:(id:string)=>Promise<void>;
  purgeWork:(id:string)=>Promise<void>;
  updateWorkCatalog:(id:string,changes:{folder?:string;tags?:readonly string[];favorite?:boolean})=>Promise<void>;
  resetWorks:()=>Promise<void>;
  openFile: ()=>void;
  previewRecovery?: (documentId:string,writerEpochId:string)=>Promise<Blob>;
  resume: (documentId:string,writerEpochId:string)=>Promise<boolean|'cancelled'>;
  prepareHome: ()=>Promise<boolean>;
  hasDocument: ()=>boolean;
  canResumeEditor: ()=>boolean;
  travel: WorkTravelHost;
  onEditorVisible?:()=>void;
}>;
export type HomeShell = Readonly<{
  showHome: ()=>Promise<void>;
  showEditor: (activeWork?:string)=>void;
  previewEditor: (id:string)=>(ready?:boolean)=>void;
  previewStatus:(id:string,state:PreviewStatus)=>void;
  verifyPreview: (id:string,revision:string,fallback:boolean)=>void;
  showNew: (mode?:'blank'|'file')=>void;
  showRecovery: ()=>void;
  setRecoveryCandidates: (candidates:readonly RecoverySummary[])=>void;
  setWorks:(works:readonly WorkEntry[],lastWorkId:string|null)=>void;
  notify: (message:string)=>void;
}>;

export const HOME_TRIVIA=animatedTips;
export type HomeTriviaId = (typeof HOME_TRIVIA)[number]['id'];

const html = [
  '<header class="ih-header"><div class="ih-header-inner">',
    '<button type="button" class="ih-brand" id="ihBrand" aria-label="Illustro ホーム">',
      '<span class="ih-logo"><img src="./brand/illustro-logo.png" alt="" width="36" height="36"></span><span class="ih-brand-name">Illustro<span class="ih-brand-dot">.</span></span>',
    '</button>',
    '<nav class="ih-nav" aria-label="ホームの画面切替">',
      '<button class="ih-nav-item" type="button" id="ihNavHome">ホーム</button>',
      '<button class="ih-nav-item" type="button" id="ihNavWorks">マイ作品</button>',
      '<button class="ih-nav-item" type="button" id="ihNavHelp">使い方</button>',
      '<button class="ih-nav-icon" type="button" id="ihNavSettings" aria-label="設定" title="設定">',
        icon('settings'),
      '</button>',
    '</nav>',
  '</div></header>',
  '<main class="ih-main" id="ihMain">',
  '<div class="ih-notice" id="ihNotice" role="status" aria-live="polite" hidden></div>',
    homeStart,
    '<section class="ih-screen ih-inner-screen" data-ih-screen="works" hidden aria-labelledby="ihWorksTitle">',
      '<div class="ih-page-top"><h1 id="ihWorksTitle">マイ作品</h1><span class="ih-works-count"></span><button type="button" id="ihWorksRecovery" class="ih-quiet-button">復元</button></div>',
      '<button id="ihAddWork" class="ih-solid-button" aria-label="新しい作品">'+icon('plus')+'</button>',
      '<div class="ih-works-tools" id="ihSearchTools"><label>作品を検索<input id="ihWorkSearch" type="search" placeholder="作品名・タグを検索"></label><button id="ihScale" aria-label="一覧の表示サイズを変更"></button><button id="ihFilter" aria-expanded="false" aria-controls="ihFilters" aria-label="並べ替え">'+icon('tune')+'<span>並べ替え</span></button><button type="button" id="ihClearFilters" hidden>条件を解除</button></div><div class="ih-works-tools" id="ihFilters" hidden><label>並べ替え<select id="ihWorkSort"><option value="updated">更新が新しい順</option><option value="name">名前順</option><option value="created">作成が新しい順</option><option value="favorite">お気に入り優先</option></select></label><label>フォルダー<select id="ihWorkFolder"><option value="">すべてのフォルダー</option></select></label><label>表示<select id="ihWorkFavorites"><option value="all">すべて</option><option value="only">お気に入りだけ</option></select></label></div><div id="ihWorkBatch" class="ih-work-batch" hidden><strong id="ihWorkSelectionCount">0件選択</strong><button type="button" id="ihWorkSelectAll">表示中を全選択</button><button type="button" id="ihWorkExportSelected">書き出し</button><button type="button" id="ihWorkMoveSelected">フォルダーへ</button><button type="button" id="ihWorkFavoriteSelected">お気に入り</button><button id="ihDuplicateSelected" type="button">複製</button><button type="button" id="ihWorkTrashSelected">ゴミ箱へ移動</button><button type="button" id="ihWorkClearSelected">選択解除</button></div><div class="ih-library-tools"><button type="button" id="ihRepairPreviews" hidden>プレビューを一括更新</button><details id="ihWorkTrash" class="ih-work-trash"><summary>ゴミ箱</summary><div id="ihWorkTrashGrid" class="ih-work-trash-list"></div></details></div><div id="ihWorksLoading" role="status" hidden>作品を読み込んでいます。<div class="ih-placeholder" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div><div id="ihListFailure" role="alert" hidden>作品一覧を読み込めませんでした。<button type="button" id="ihRetryWorks">再読み込み</button></div><div id="ihWorkGrid" class="ih-work-grid"></div><div id="ihWorkNoResults" hidden><p></p><button type="button" class="ih-quiet-button"></button></div><div id="ihCatalogMessages" role="status" aria-live="polite"></div>',
      '<div class="ih-empty-works" hidden><h2>まだ作品がありません</h2>',
        '<button id="ihWorksStart" type="button" class="ih-solid-button">'+icon('plus')+'新しい作品</button>',
        '<button id="ihWorksFile" type="button" class="ih-quiet-button">'+icon('open')+'ファイルから開く</button>',
      '</div>',
    '</section>',
    '<section class="ih-screen ih-inner-screen" data-ih-screen="recovery" hidden aria-labelledby="ihRecoveryTitle">',
      '<div class="ih-page-top"><h1 id="ihRecoveryTitle">前回の作業</h1><p>保護された作業を確認して再開します。</p></div><div class="ih-recovery-list" id="ihRecoveryList"></div>',
    '</section>',
    '<section class="ih-screen ih-inner-screen" data-ih-screen="feature" hidden aria-labelledby="ihDetailTitle">',
      '<div class="ih-page-top"><span class="ih-overline" id="ihDetailCategory">DISCOVER ILLUSTRO</span><h1 id="ihDetailTitle">機能紹介</h1><p id="ihDetailSummary"></p></div>',
      '<div class="ih-detail-layout"><div class="ih-tip-library"><input id="ihFindTip" type="search" placeholder="使い方を検索" aria-label="使い方を検索" autocomplete="off"><nav id="ihTips" aria-label="Tips 一覧"></nav><p id="ihNoTip" role="status" hidden>該当する使い方はありません。</p></div><div class="ih-detail-copy">',
        '<p id="ihDetailRoute" hidden></p>',
        '<details id="ihGuide"><summary id="ihGuideToggle">詳しい手順</summary>',
          '<p id="ihDetailDescription"></p><h3 id="ihGuideHeading">使い方</h3><ol id="ihDetailSteps"></ol>',
        '</details>',
        '<button type="button" class="ih-solid-button" id="ihDetailEditor">描画画面へ <span aria-hidden="true">↗</span></button>',
      '</div></div>',
    '</section>',
    '<section class="ih-screen ih-inner-screen" data-ih-screen="settings" hidden aria-labelledby="ihSettingsTitle">',
      '<div class="ih-page-top"><h1 id="ihSettingsTitle">設定</h1></div>',
      '<div class="ih-settings-controls"><div id="ihDisplaySlot"></div><details name="preferences"><summary>言語</summary><div id="ihLanguageSettings"></div></details><details name="preferences"><summary>操作</summary><div id="ihCornerSettings"></div></details><details name="preferences"><summary>ショートカット</summary><div id="ihShortcutSettings"></div></details><details id="ihStorage"><summary>作品データ</summary><button id="ihRestore">作業を復元</button><button id="ihWorksReset" type="button" class="ih-debug-reset" hidden>初期化（全作品を削除）</button></details><button type="button" class="ih-quiet-button" id="ihSettingsEditor">描画画面へ</button></div>',
    '</section>',
  '</main>',
  '<dialog id="ihNewDialog" class="ih-new-dialog" aria-labelledby="ihNewTitle"><div class="ih-dialog-content">',
    '<div class="ih-dialog-head"><div><h2 id="ihNewTitle">新しい作品</h2></div><button type="button" id="ihNewClose" class="ih-dialog-close" aria-label="閉じる">'+icon('close')+'</button></div>',
    '<form id="ihBlankForm" novalidate><div id="ihPaperProof" aria-hidden="true"><i></i><strong></strong></div><div class="ih-new-body"><label class="ih-title-field">作品名<input id="ihNewName" name="name" maxlength="160" value="新しい作品" autocomplete="off"></label><details id="ihCanvasSetup" class="ih-canvas-setup" open><summary hidden>キャンバス <span id="ihSizeSummary">512 × 384 px</span></summary><div id="ihSizes"></div><div class="ih-size-controls">',
      '<div class="ih-custom"><div class="ih-dimensions"><label>幅 <span class="ih-unit"></span><input name="width" id="ihNewWidth" type="number" min="1" max="8192" step="1" required value="512" inputmode="decimal"></label><button type="button" aria-label="縦横を入れ替え" id="ihSwap"><span>⇄</span></button><label>高さ <span class="ih-unit"></span><input name="height" id="ihNewHeight" type="number" min="1" max="8192" step="1" required value="384" inputmode="decimal"></label></div></div><div class="ih-background"><button type="button" id="ihWhite"><i></i>白</button><button type="button" id="ihTransparent"><i></i>透明</button><select hidden aria-label="背景" id="ihNewBackground"><option value="transparent">透明</option><option value="white">白い背景レイヤー</option></select><span id="ihPixelPreview" aria-live="polite"></span></div></div>',
      '<details id="ihAdvanced"><summary>詳細設定</summary><div class="ih-dimensions"><label>単位<select id="ihNewUnit"><option value="px">px（画素）</option><option value="mm">mm（ミリメートル）</option></select></label><label>解像度（DPI）<input id="ihNewDpi" type="number" min="1" max="2400" step="1" value="72" inputmode="numeric"></label></div><label class="ih-name-field"><input type="checkbox" id="ihNewEmptyLayers"> 空のレイヤー構成で始める</label></details><details><summary>作品情報（任意）</summary><label class="ih-name-field">作者<input id="ihNewAuthor" maxlength="160" autocomplete="off"></label><label class="ih-name-field">説明<textarea id="ihNewDescription" maxlength="2000" rows="2"></textarea></label></details><details><summary>テンプレート</summary><label>保存した設定<select id="ihTemplateSelect"><option value="">選択してください</option></select></label><label>新しいテンプレート名<input id="ihTemplateName" maxlength="80" placeholder="例：A4 300DPI"></label><div class="ih-dialog-actions"><button type="button" id="ihTemplateSave" class="ih-quiet-button">設定を保存</button><button type="button" id="ihTemplateDelete" class="ih-quiet-button">選択した設定を削除</button></div></details></details><p id="ihNewError" class="ih-dialog-error" role="status" aria-live="polite"></p></div>',
      '<div class="ih-dialog-actions"><button type="submit" id="ihNewCreate" class="ih-solid-button">作成</button></div>',
    '</form>',
  '</div></dialog>'
].join('');

type Screen='home'|'works'|'recovery'|'feature'|'settings'|'editor';
export function installHomeShell(app:HTMLElement,actions:HomeActions):HomeShell{
  const root=document.createElement('div');root.id='ihApp';root.className='ih-root';root.innerHTML=html;document.body.append(root);
  if(location.pathname.replace(/\/+$/,'').endsWith('/qa/home')){
    const checks=document.createElement('details');checks.className='ih-checks';checks.innerHTML='<summary>今回の確認</summary><ol><li>作品を作り、線を描いてホームへ戻る</li><li>マイ作品から開き、線とレイヤーが残っているか見る</li><li>別の作品も作り、二つの絵が混ざらないか見る</li><li>アプリを閉じて開き直し、前回の作品を続ける</li><li>作品の名前を変え、複製・削除を試す</li><li>用紙を動かす・拡大する・回す。白い枠だけが残らないか見る</li></ol>';root.querySelector('.ih-main')!.after(checks);
  }
  // Show the dialog over the current screen, including when Home is hidden.
  const dialog=root.querySelector<HTMLDialogElement>('#ihNewDialog')!;
  document.body.append(dialog);
  const el=<T extends HTMLElement=HTMLElement>(id:string)=>
    (dialog.querySelector<T>('#'+id)??root.querySelector<T>('#'+id))!;
  const accent=accentSettings();
  el('ihDisplaySlot').prepend(accent);
  let screen:Screen='home',featureIndex=0,recovery:readonly RecoverySummary[]=[],works:readonly WorkEntry[]=[],lastWorkId:string|null=null;
  const searchText=new WeakMap<WorkEntry,string>();
  let workIndex=new Map<string,WorkEntry>();
  let folderList:string[]=[];
  const cards=new Map<string,HTMLElement>();
  const shown=new Map<string,WorkEntry>();
  let generation=0,requestId=0,complete=false,dirty=true;
  const nearGrid=new Set<string>();
  const images=galleryImages({
    read:actions.readThumbnail,repair:actions.repairPreview,
    visible:id=>nearGrid.has(id)||(!previewObserver&&cards.has(id))||id===lastWorkId||others.some(work=>work.documentId===id),
    changed:id=>{
      const work=workIndex.get(id);if(!work)return;
      const open=cards.get(id)?.querySelector<HTMLElement>('.ih-work-preview');
      if(open)paintPreview(open,work);
      if(screen==='home'){
        for(const cover of root.querySelectorAll<HTMLElement>('[data-home-cover]')){
          if(cover.dataset.homeCover===id)paintPreview(cover,work);
        }
      }
    }
  });
  const selectedWorkIds=new Set<string>();
  let visibleWorkIds:string[]=[],worksScroll=0,settingsScroll=0;
  const resetOverview=installSettingsOverview(root);
  let others:readonly WorkEntry[]=[];
  const renderRecent=recentStrip(el('ihRecent'),(id,button)=>{
    void run(async()=>{if(await actions.openWork(id)&&screen!=='editor')navigate('editor');},button);
  },homePreview);
  const compact=matchMedia(COMPACT_EDITOR_QUERY);
  const playTip=tipPlayer(el('ihFeatureVisual'),root.querySelector<HTMLElement>('.ih-detail-copy')!,compact);
  const refreshResume=()=>{
    if(screen!=='home')return;
    const last=lastWorkId?workIndex.get(lastWorkId):undefined;
    const candidate=recovery.find(r=>shouldReview(r,last??workIndex.get(r.documentId)));
    el('ihContinue').hidden=!last&&!candidate;
    playTip(screen,HOME_TRIVIA[featureIndex]!);
    renderRecent(others);
    el('ihResumeLabel').textContent=candidate?'復元内容を確認':'続きを描く';
    el('ihResumeName').textContent=candidate?.title||last?.name||'前回の作業';
    const modified=candidate?.updatedAt??last?.updatedAt;
    const time=modified?new Date(modified).toLocaleString(uiLocale(),{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
    el('ihResumeTime').textContent=time+(last&&!candidate?' · '+last.width+'×'+last.height:'');
    const cover=el('ihCover');
    if(!last||candidate){
      cover.replaceChildren();delete cover.dataset.homeCover;delete cover.dataset.previewState;cover.title='';return;
    }
    homePreview(last,cover);
  };
  function homePreview(work:WorkEntry,cover:HTMLElement){
    cover.dataset.homeCover=work.documentId;
    paintPreview(cover,work);
    images.request(work,cover.id==='ihCover'&&Math.max(work.width,work.height)>512);
  }
  function paintPreview(target:HTMLElement,work:WorkEntry){
    const {image,state}=images.get(work);
    const old=target.querySelector('img');
    if(image&&old?.src!==image.url){
      const img=new Image();img.alt='';
      // Keep the previous painting visible throughout an upgrade. Only animate
      // the first arrival, not every step between resolutions.
      if(!old)revealThumb(img);
      img.src=image.url;target.replaceChildren(img);
    }else if(!image&&old)old.remove();
    target.dataset.previewState=state;
    const failed=state==='failed';
    const description=failed?'プレビューを更新できませんでした。再生成できない場合は作品を開いてから一覧に戻ってください。':
      state==='updating'?(image?'プレビューを更新中':'プレビューを読み込み中'):'';
    target.title=description;
    if(!target.classList.contains('ih-work-preview'))return;
    if(description)target.setAttribute('aria-description',description);else target.removeAttribute('aria-description');
    const retry=target.parentElement?.querySelector<HTMLButtonElement>('.ih-retry-preview');
    if(failed&&!retry){
      const button=document.createElement('button');
      button.type='button';button.className='ih-retry-preview';button.textContent='再生成';
      button.setAttribute('aria-label',work.name+'のプレビューを再生成');
      button.onclick=()=>{
        target.focus({preventScroll:true});
        actions.repairPreview(work.documentId,'manual');
      };
      target.after(button);
    }else if(!failed)retry?.remove();
  }
  function fetchVisiblePreview(work:WorkEntry,width:number){
    images.request(work,width*devicePixelRatio>560&&Math.max(work.width,work.height)>512);
  }
  const previewObserver=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
    for(const entry of entries){
      const element=entry.target as HTMLElement,id=element.dataset.workId!;
      if(cards.get(id)!==element)continue;
      const work=workIndex.get(id);
      if(entry.isIntersecting&&work&&screen==='works'){
        nearGrid.add(id);fetchVisiblePreview(work,entry.boundingClientRect.width);
      }else nearGrid.delete(id);
    }
  },{root,rootMargin:'260px'});
  function scalePreviews(){
    if(screen!=='works')return;
    const width=el('ihWorkGrid').firstElementChild?.clientWidth??0;
    for(const id of nearGrid){
      const work=workIndex.get(id);if(work)fetchVisiblePreview(work,width);
    }
  }
  const setButton=(id:string,handler:()=>void)=>{el<HTMLButtonElement>(id).addEventListener('click',handler);};
  const notify=(message:string)=>{
    const notice=el('ihNotice');
    if(notice.textContent===message)return;
    notice.textContent=message;notice.hidden=!message;
    if(message&&!root.hidden){notice.scrollIntoView({block:'nearest'});revealHome(root,['#ihNotice']);}
  };
  const travel=workTransition(root,app.querySelector<HTMLElement>('#canvasArea .surface')!,actions.travel,id=>{
    const work=workIndex.get(id);
    if(!work)return null;
    const recent=others.findIndex(w=>w.documentId===id);
    const button=screen==='works'?cards.get(id)?.querySelector<HTMLButtonElement>('.ih-work-preview'):
      screen!=='home'?null:id===lastWorkId?el<HTMLButtonElement>('ihContinue'):
      recent>=0?el('ihRecentList').querySelectorAll('button')[recent]:null;
    const {image,stale}=images.get(work);
    return button?{button,work,url:stale?undefined:image?.url}:null;
  });
  const navigate=(next:Screen,writeHistory=true)=>{
    if(next==='editor'&&!actions.hasDocument()){showNew();return;}
    const move=screen!==next&&screen!=='editor'&&next!=='editor'?moveUnderline(root.querySelector<HTMLElement>('.ih-nav')!):undefined;
    const handoff=screen==='home'&&next==='feature'||screen==='feature'&&next==='home'?carryTip(root):undefined;
    const returned=screen==='editor'&&next!=='editor'?travel.returning(next):undefined;
    if(screen==='settings'&&!root.hidden)settingsScroll=root.scrollTop;
    if(screen==='works'&&!root.hidden)worksScroll=root.scrollTop;
    if(next==='works'&&screen!=='works')root.scrollTop=0;

    if(next!=='works')root.querySelector<HTMLElement>('.ih-work-menu:popover-open')?.hidePopover();
    const stayOnHome=screen==='home'&&next==='home';
    const redraw=next==='home'&&screen!=='feature'&&!stayOnHome;
    screen=next;const inEditor=next==='editor';
    root.hidden=inEditor;app.inert=!inEditor;app.setAttribute('aria-hidden',String(!inEditor));
    // The same settings and handlers serve the home screen and the editor.
    const workspace=document.getElementById('workspaceBoxBody');
    const corners=document.getElementById('studioCornerSettings');
    const keys=document.querySelector<HTMLElement>('.c04-shortcut-settings');
    if(workspace){
      const mount=(panel:HTMLElement|null,id:string)=>{
        const host=inEditor?workspace:el(id);
        if(panel&&panel.parentElement!==host)host.append(panel);
      };
      if(inEditor&&accent.parentElement!==workspace){
        const index=workspace.querySelector('.settingsIndex');
        if(index)index.after(accent);else workspace.prepend(accent);
      }else if(!inEditor&&accent.parentElement!==el('ihDisplaySlot'))el('ihDisplaySlot').prepend(accent);
      mount(corners,'ihCornerSettings');
      mount(keys,'ihShortcutSettings');
      mount(document.getElementById('ihColorSettings'),'ihDisplaySlot');
    }
    if(inEditor)requestAnimationFrame(()=>{if(screen==='editor')actions.onEditorVisible?.();});
    for(const section of root.querySelectorAll<HTMLElement>('[data-ih-screen]'))section.hidden=section.dataset.ihScreen!==next;
    const homeNav=next==='home',worksNav=next==='works';
    el('ihNavHome').classList.toggle('is-active',homeNav);el('ihNavWorks').classList.toggle('is-active',worksNav);
    el('ihNavSettings').classList.toggle('is-active',next==='settings');
    el('ihNavSettings').setAttribute('aria-current',next==='settings'?'page':'false');
    el('ihNavHelp').setAttribute('aria-current',next==='feature'?'page':'false');
    el('ihNavHome').setAttribute('aria-current',homeNav?'page':'false');el('ihNavWorks').setAttribute('aria-current',worksNav?'page':'false');
    if(redraw)chooseTrivia(nextHomeTip());
    else if(next==='home'&&!stayOnHome)chooseTrivia(featureIndex);
    if(next==='home')refreshResume();
    else playTip(next,HOME_TRIVIA[featureIndex]!);
    if(next==='works'){
      void loadWorks();
      if(dirty||!complete)renderWorks();else {root.scrollTop=worksScroll;worksScroll=0;}
    }else if(!complete){generation++;previewObserver?.disconnect();}
    if(!inEditor){notify('');el('ihMain').scrollTop=0;if(!worksNav)root.scrollTop=next==='settings'?settingsScroll:0;}
    if(dialog.open)dialog.close();
    const heading=inEditor?app.querySelector<HTMLElement>('#canvas'):root.querySelector<HTMLElement>('[data-ih-screen="'+next+'"] h1');if(heading&&!stayOnHome){heading.tabIndex=-1;heading.focus({preventScroll:true});}
    if(move)enterHome(root,next,move());
    handoff?.();
    if(inEditor)travel.arrive();else returned?.();
    if(writeHistory){
      const hash=next==='feature'?'#feature/'+HOME_TRIVIA[featureIndex]!.id:'#'+next;
      if(location.hash!==hash)history.pushState({illustroScreen:next},'',hash);
    }
  };
  const showNew=(mode:'blank'|'file'='blank')=>{
    if(mode==='file'){actions.openFile();return;}
    if(dialog.open)return;
    {
      el<HTMLInputElement>('ihNewName').value='新しい作品';
      el<HTMLInputElement>('ihNewAuthor').value='';
      el<HTMLTextAreaElement>('ihNewDescription').value='';
    }
    refillTemplates();
    templateContent=undefined;
    el<HTMLDetailsElement>('ihCanvasSetup').open=true;
    refreshPresetSelection();
    dialog.querySelector('.ih-new-body')!.scrollTop=0;
    el('ihNewError').textContent='';
    dialog.showModal();
    for(const section of dialog.querySelectorAll<HTMLDetailsElement>('#ihCanvasSetup details'))section.open=false;
    schedulePrefetch();
  };
  const chooseTrivia=(next:number,slide=false)=>{
    const direction=Math.sign(next-featureIndex);
    featureIndex=(next+HOME_TRIVIA.length)%HOME_TRIVIA.length;const card=HOME_TRIVIA[featureIndex]!;
    el('ihFeatureCounter').textContent=(featureIndex+1)+' / '+HOME_TRIVIA.length;
    el('ihFeatureTitle').textContent=card.title;
    if(card.art==='animation')showTipEntry(el('ihFeatureSummary'),card);
    else el('ihFeatureSummary').textContent=card.summary;
    el('ihFeatureVisual').setAttribute('data-art',card.art);
    playTip(screen,card);
    if(slide)revealHome(root,['#ihFeatureVisual','#ihFeatureMore','#ihFeatureSummary'],direction);
  };
  const showSteps=(card:typeof HOME_TRIVIA[number])=>{
    const labels=card.art==='animation'&&!compact.matches&&card.wideSteps?card.wideSteps:card.steps;
    const steps=el<HTMLOListElement>('ihDetailSteps');
    steps.replaceChildren(...labels.map(step=>{const li=document.createElement('li');li.textContent=step;return li;}));
  };
  const centerTip=()=>{
    const list=el('ihTips'),active=list.querySelector<HTMLElement>('[aria-current=page]');
    if(!active||active.hidden)return;
    const r=active.getBoundingClientRect(),b=list.getBoundingClientRect();
    if(list.scrollWidth>list.clientWidth)list.scrollLeft+=r.left-b.left-(b.width-r.width)/2;
    if(r.top<b.top||r.bottom>b.bottom)list.scrollTop+=r.top-b.top-(b.height-r.height)/2;
  };
  compact.addEventListener('change',()=>{
    if(screen!=='feature')return;
    const card=HOME_TRIVIA[featureIndex]!;
    if(card.art==='animation'&&card.wideSteps)showSteps(card);
    centerTip();
  });
  const findTip=el<HTMLInputElement>('ihFindTip');
  const foldTip=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
  const keywords=HOME_TRIVIA.map(t=>foldTip([t.id,t.category,t.title,t.kicker,...t.steps].join(' ')));
  const tipButtons=HOME_TRIVIA.map((tip,i)=>{
    const b=document.createElement('button');b.type='button';b.textContent=tip.kicker;
    b.title=tip.title;b.dataset.tip=tip.id;
    b.onclick=()=>{chooseTrivia(i);history.replaceState(history.state,'','#feature/'+tip.id);showFeature();};
    return b;
  });
  el('ihTips').replaceChildren(...tipButtons);
  const tipFilter=installTipFilters(findTip,()=>{
    filterTips();
    if(tipButtons[featureIndex]?.hidden)tipButtons.find(b=>!b.hidden)?.click();
    revealHome(root,[el('ihNoTip').hidden?'#ihTips':'#ihNoTip']);
  });
  const filterTips=()=>{
    const terms=foldTip(findTip.value).trim().split(/\s+/);
    tipButtons.forEach((b,i)=>{b.hidden=!tipFilter.matches(HOME_TRIVIA[i]!.category)||!terms.every(q=>keywords[i]!.includes(q));});
    el('ihNoTip').hidden=tipButtons.some(b=>!b.hidden);
    const list=el('ihTips');list.scrollTop=list.scrollLeft=0;
    if(!findTip.value)centerTip();
  };
  findTip.oninput=filterTips;
  findTip.onkeydown=event=>{
    if(event.key==='Enter'&&!event.isComposing)tipButtons.find(b=>!b.hidden)?.click();
  };
  const showFeature=()=>{const card=HOME_TRIVIA[featureIndex]!;
    if(screen!=='feature'){tipFilter.reset();findTip.value='';filterTips();}
    const previous=el('ihTips').querySelector<HTMLButtonElement>('[aria-current=page]');
    const move=screen==='feature'&&previous&&previous!==tipButtons[featureIndex]?moveUnderline(el('ihTips')):undefined;
    previous?.removeAttribute('aria-current');
    tipButtons[featureIndex]!.setAttribute('aria-current','page');
    const animated=card.art==='animation';
    el('ihDetailTitle').textContent=card.title;
    el('ihDetailSummary').textContent=card.summary;
    el('ihDetailCategory').textContent=card.kicker;
    el('ihDetailCategory').hidden=el('ihDetailSummary').hidden=animated;
    el('ihDetailRoute').hidden=!animated;
    if(animated)showTipEntry(el('ihDetailRoute'),card);
    el<HTMLDetailsElement>('ihGuide').open=!animated;
    el('ihGuideToggle').hidden=!animated;
    el('ihGuideHeading').hidden=animated;
    el('ihDetailDescription').textContent=card.details;
    showSteps(card);
    navigate('feature');
    centerTip();
    if(move)revealHome(root,['#ihDetailTitle','.ih-detail-copy'],move());
  };
  const run=async(action:()=>Promise<unknown>,button?:HTMLButtonElement)=>{if(button){button.disabled=true;button.setAttribute('aria-busy','true');}try{await action();}catch(error){notify(error instanceof Error?error.message:String(error));}finally{if(button){button.disabled=false;button.removeAttribute('aria-busy');}}};
  const updateBatch=(direct=false)=>{
    const batch=el('ihWorkBatch'),wasHidden=batch.hidden;
    const shift=direct&&wasHidden!==(selectedWorkIds.size===0)?shiftLibrary(root,onscreen):undefined;
    el('ihWorkGrid').classList.toggle('picking',selectedWorkIds.size>0);
    batch.hidden=selectedWorkIds.size===0;
    if(!batch.hidden&&wasHidden)revealHome(root,['#ihWorkBatch']);
    el('ihWorkSelectionCount').textContent=selectedWorkIds.size+'件';
    el<HTMLButtonElement>('ihWorkSelectAll').disabled=visibleWorkIds.length===0;
    shift?.();
  };
  let loading=false;
  const feedback=workFeedback({
    actions,area:el('ihCatalogMessages'),cards,selected:selectedWorkIds,
    refresh:()=>{
      const value=actions.currentCatalog();
      setWorks(value.works,value.lastWorkId,true);
      syncSelection();updateLibraryState();
    },
    reload:()=>loadWorks(true),
    trash:async()=>{if(el<HTMLDetailsElement>('ihWorkTrash').open)await loadTrash();},
    showSelection:()=>{
      if([...selectedWorkIds].some(id=>!visibleWorkIds.includes(id)))el('ihClearFilters').click();
      syncSelection();
    },
  });
  const updateLibraryState=()=>{
    const empty=works.length===0;
    const pending=loading||!el('ihListFailure').hidden||feedback.removing();
    const emptyState=root.querySelector<HTMLElement>('.ih-empty-works')!,wasHidden=emptyState.hidden;
    emptyState.hidden=!empty||pending;
    if(!emptyState.hidden&&wasHidden&&screen==='works')revealHome(root,['.ih-empty-works']);
    el('ihRepairPreviews').hidden=empty;
    el('ihSearchTools').hidden=empty;el('ihAddWork').hidden=empty&&!pending;
    if(empty){el('ihFilters').hidden=true;el('ihFilter').setAttribute('aria-expanded','false');}
    if(empty)root.querySelector('.ih-works-count')!.textContent=pending?'':'0作品';
  };
  const searchable=(work:WorkEntry)=>{
    let text=searchText.get(work);
    if(text===undefined){
      text=[work.name,work.catalogFolder??'',...(work.catalogTags??[])].join(' ').toLocaleLowerCase('ja-JP');
      searchText.set(work,text);
    }
    return text;
  };
  const syncFilters=installWorkFilters(root);
  let folderSource:readonly WorkEntry[]|undefined;
  // Restrict layout reads to cards actually in the viewport. A moving
  // card starts its next movement where the interrupted animation left it.
  const onscreen=new Set<HTMLElement>();
  const visibility=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
    for(const entry of entries){
      const node=entry.target as HTMLElement;
      if(entry.isIntersecting&&node.isConnected)onscreen.add(node);
      else onscreen.delete(node);
    }
  },{root});
  const renderWorks=(cause?:'filter'|'catalog')=>{
    const query=el<HTMLInputElement>('ihWorkSearch').value.trim().toLocaleLowerCase('ja-JP'),sort=el<HTMLSelectElement>('ihWorkSort').value;
    let folder=el<HTMLSelectElement>('ihWorkFolder').value;
    const favoriteOnly=el<HTMLSelectElement>('ihWorkFavorites').value==='only';
    const folderSelector=el<HTMLSelectElement>('ihWorkFolder');
    const folders=folderSource===works?folderList:
      [...new Set(works.map(w=>w.catalogFolder??'').filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja-JP'));
    folderSource=works;
    if(!folderSelector.options.length||folders.length!==folderList.length||folders.some((name,i)=>folderList[i]!==name)){
      folderSelector.replaceChildren(new Option('すべてのフォルダー',''),...folders.map(v=>new Option(v,v)));
      folderList=folders;
    }
    if(folders.includes(folder))folderSelector.value=folder;else folder='';
    syncFilters(folderList);
    const filtered=works.filter(work=>
      (!query||searchable(work).includes(query))&&
      (!folder||work.catalogFolder===folder)&&(!favoriteOnly||work.favorite)
    ).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'ja-JP'):
      sort==='created'?b.createdAt-a.createdAt:sort==='favorite'?(Number(!!b.favorite)-Number(!!a.favorite)||b.updatedAt-a.updatedAt):b.updatedAt-a.updatedAt);
    const move=moveCards(onscreen,cards,!!cause&&complete);
    const previousIds=visibleWorkIds;
    visibleWorkIds=filtered.map(work=>work.documentId);
    const visible=new Set(visibleWorkIds);
    for(const id of selectedWorkIds)if(!visible.has(id))selectedWorkIds.delete(id);
    updateBatch();
    const narrowed=!!query||!!folder||favoriteOnly;
    el('ihClearFilters').hidden=!narrowed&&sort==='updated';
    root.querySelector('.ih-works-count')!.textContent=(narrowed?filtered.length+' / ':'')+works.length+'作品';
    updateLibraryState();
    const noResults=el('ihWorkNoResults');
    const wasHidden=noResults.hidden;
    noResults.hidden=works.length===0||filtered.length>0;
    if(!noResults.hidden){
      if(wasHidden)revealHome(root,['#ihWorkNoResults']);
      const stars=favoriteOnly&&!query&&!folder;
      noResults.querySelector('p')!.textContent=stars?'星を付けた作品がここに並びます':'条件に合う作品がありません';
      const clear=noResults.querySelector('button')!;
      clear.textContent=stars?'すべての作品へ':'条件をクリア';
      clear.onclick=()=>el('ihClearFilters').click();
    }
    // A longer query or a sort change can leave the exact same rows in the same order.
    if(!dirty&&complete&&previousIds.length===visibleWorkIds.length&&
       previousIds.every((id,i)=>id===visibleWorkIds[i]))return;
    previewObserver?.disconnect();nearGrid.clear();
    const grid=el('ihWorkGrid'),ticket=++generation;
    grid.classList.toggle('ih-many',filtered.length>48);
    const format=new Intl.DateTimeFormat(uiLocale(),{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
    dirty=false;complete=false;
    const oldCards=new Map(cards),oldShown=new Map(shown);
    const focused=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const focusedCard=focused?.closest<HTMLElement>('.ih-work-card')?.dataset.workId;
    const scroll=worksScroll||root.scrollTop;
    cards.clear();shown.clear();
    // Remove stale commands before the first yield, keep all unchanged nodes attached.
    for(const [id,node] of oldCards){
      const old=oldShown.get(id),work=workIndex.get(id);
      if(!visible.has(id)||!old||!work||!sameCard(old,work)){
        visibility?.unobserve(node);onscreen.delete(node);node.remove();
      }
      else {cards.set(id,node);shown.set(id,work);}
    }
    grid.setAttribute('aria-busy','true');
    const makeCard=(work:WorkEntry)=>{
      const card=document.createElement('article');card.className='ih-work-card';card.dataset.workId=work.documentId;card.dataset.workRevision=work.revisionId;card.dataset.thumbnailRevision=work.thumbnailRevision??'';
      const open=document.createElement('button');open.type='button';open.className='ih-work-preview';open.setAttribute('aria-label',work.name+'を開く');
      open.onclick=()=>{
        if(selectedWorkIds.size){checkbox.click();return;}
        void run(async()=>{if(await actions.openWork(work.documentId)&&screen!=='editor')navigate('editor');},open);
      };
      const info=document.createElement('div');info.className='ih-work-info';
      const title=document.createElement('button');title.type='button';title.className='ih-work-title';title.dataset.userContent='';title.textContent=work.name;
      if(work.favorite){
        const star=document.createElement('span');star.className='ih-favorite-star';star.textContent='★';title.prepend(star);
      }
      title.setAttribute('aria-label',(work.favorite?'お気に入り、':'')+work.name+'を開く');
      title.onclick=()=>open.click();
      const meta=document.createElement('p');
      meta.textContent=[work.favorite?'★ お気に入り':'',work.catalogFolder??'',(work.catalogTags??[]).join(' / '),
        work.width+' × '+work.height+' px',format.format(work.updatedAt)].filter(Boolean).join(' · ');
      const details=document.createElement('div');details.className='ih-work-menu';details.popover='auto';
      const menuToggle=document.createElement('button');menuToggle.type='button';menuToggle.className='ih-work-menu-toggle';
      menuToggle.innerHTML=icon('more');menuToggle.setAttribute('aria-label',work.name+'の作品操作');
      menuToggle.setAttribute('aria-expanded','false');menuToggle.popoverTargetElement=details;
      details.addEventListener('beforetoggle',event=>{
        const opening=(event as ToggleEvent).newState==='open';
        menuToggle.setAttribute('aria-expanded',String(opening));
        if(!opening)return;
        if(innerWidth<=640){details.style.cssText='';return;}
        const rect=menuToggle.getBoundingClientRect();
        const width=Math.min(248,innerWidth-16);
        details.style.width=width+'px';
        details.style.left=Math.max(8,Math.min(rect.right-width,innerWidth-width-8))+'px';
        details.style.top=Math.max(8,Math.min(rect.bottom+4,innerHeight-360))+'px';
      });
      // A background catalog refresh may have arrived while this menu was in use.
      details.addEventListener('toggle',event=>{
        if((event as ToggleEvent).newState==='closed'&&dirty&&screen==='works'&&
          !root.querySelector('.ih-work-menu:popover-open'))renderWorks();
      });
      // Build each menu only on its first opening, including keyboard activation.
      details.addEventListener('beforetoggle',event=>{
        if((event as ToggleEvent).newState!=='open'||details.querySelector('button'))return;
        for(const [glyph,label,action] of [
          ['layers','複数選択',async()=>{if(!checkbox.checked)checkbox.click();}],
          ['export','書き出し',async()=>actions.exportWorks([work])],
          ['document','名前を変更',async()=>showRename(work)],
          ['effects',work.favorite?'お気に入りを解除':'お気に入り',async()=>{
            const current=workIndex.get(work.documentId);if(!current)return;
            await feedback.change([current],{favorite:!current.favorite},false,
              !!current.favorite&&el<HTMLSelectElement>('ihWorkFavorites').value==='only');
          }],
          ['open','整理する',async()=>{
            const changes=await organizeWorks(works,folderList,work);
            if(!changes)return;
            await feedback.change([work],changes);
          }],
          ['copy','複製',()=>feedback.copy([work])],
          ['rotate','プレビューを再生成',async()=>actions.repairPreview(work.documentId,'manual')],
          ['open','復元・救出',async()=>{if(await actions.openWork(work.documentId,true)&&screen!=='editor')navigate('editor');}],
          ['trash','ゴミ箱へ移動',()=>feedback.remove([work])]
        ] as const){
          const button=document.createElement('button');button.type='button';button.innerHTML=icon(glyph);
          button.append(document.createTextNode(label));button.dataset.workAction=label;
          button.onclick=()=>{details.hidePopover();menuToggle.focus({preventScroll:true});void run(action,menuToggle);};
          details.append(button);
        }
      });
      const select=document.createElement('label');select.className='ih-work-pick';
      const checkbox=document.createElement('input');checkbox.type='checkbox';
      checkbox.checked=selectedWorkIds.has(work.documentId);
      checkbox.setAttribute('aria-label',work.name+'をまとめて操作する対象に選ぶ');
      checkbox.onchange=()=>{
        if(checkbox.checked)selectedWorkIds.add(work.documentId);
        else selectedWorkIds.delete(work.documentId);
        updateBatch(true);
      };
      select.append(checkbox);details.append(meta);swipeDown(details,()=>{if(details.matches(':popover-open'))details.hidePopover();});
      info.append(title,menuToggle,details);card.append(select,open,info);feedback.mark(work.documentId,card);visibility?.observe(card);return card;
    };
    // Render the opening rows first. Use tasks after the first paint, so a
    // background tab doesn't need hundreds of animation frames to finish.
    let at=0,restore:number|null=scroll||worksScroll;worksScroll=0;
    const append=()=>{
      if(ticket!==generation)return;
      const end=Math.min(at+(at?64:16),filtered.length),chunk=document.createDocumentFragment();
      for(;at<end;at++){
        const work=filtered[at]!;
        const element=cards.get(work.documentId)??makeCard(work);
        element.querySelector('input')!.checked=selectedWorkIds.has(work.documentId);
        cards.set(work.documentId,element);shown.set(work.documentId,work);
        const current=grid.children[at];
        if(!current)chunk.append(element);
        else if(current!==element)grid.insertBefore(element,current);
        element.dataset.thumbnailRevision=work.thumbnailRevision??'';
        paintPreview(element.querySelector<HTMLElement>('.ih-work-preview')!,work);
        if(previewObserver)previewObserver.observe(element);else fetchVisiblePreview(work,0);
      }
      if(chunk.childElementCount)grid.append(chunk);
      if(cause&&!scroll&&at<=16)showCards(grid,oldCards);
      if(focused&&grid.contains(focused)&&document.activeElement===document.body)focused.focus({preventScroll:true});
      if(restore!==null){root.scrollTop=restore;if(root.scrollTop>=restore-1)restore=null;}
      if(at===filtered.length){
        complete=true;grid.removeAttribute('aria-busy');
        if(focusedCard&&document.activeElement===document.body){
          const destination=cards.get(focusedCard)??cards.get(visibleWorkIds[Math.max(0,Math.min(visibleWorkIds.length-1,previousIds.indexOf(focusedCard)))]!);
          (destination?.querySelector<HTMLElement>('.ih-work-menu-toggle')??el('ihWorkSearch')).focus({preventScroll:true});
        }
        move();
        return;
      }
      if(at===16)requestAnimationFrame(()=>setTimeout(append,0));
      else setTimeout(append,0);
    };
    append();
  };
  setButton('ihRepairPreviews',()=>actions.repairPreview(null,'manual'));
  const syncSelection=()=>{
    for(const [id,card] of cards)card.querySelector('input')!.checked=selectedWorkIds.has(id);
    updateBatch(true);
  };
  const selectedWorks=()=>works.filter(work=>selectedWorkIds.has(work.documentId));
  const batchAction=(id:string,action:()=>Promise<void>)=>{
    const button=el<HTMLButtonElement>(id);
    button.onclick=()=>void run(action,button);
  };
  el<HTMLButtonElement>('ihWorkSelectAll').onclick=()=>{
    for(const id of visibleWorkIds)selectedWorkIds.add(id);
    syncSelection();
  };
  el<HTMLButtonElement>('ihWorkClearSelected').onclick=()=>{
    selectedWorkIds.clear();syncSelection();
  };
  el<HTMLButtonElement>('ihWorkExportSelected').onclick=()=>actions.exportWorks(selectedWorks());
  batchAction('ihDuplicateSelected',()=>feedback.copy(selectedWorks()));
  batchAction('ihWorkMoveSelected',async()=>{
    const selected=selectedWorks();if(!selected.length)return;
    const changes=await organizeWorks(works,folderList,selected.length);
    if(changes)await feedback.change(selected,changes,true);
  });
  batchAction('ihWorkFavoriteSelected',()=>feedback.change(selectedWorks(),{favorite:true},true));
  batchAction('ihWorkTrashSelected',()=>feedback.remove(selectedWorks()));
  // The worker returns fresh objects on every visit. Compare only data
  // consumed by filtering, sorting, commands, tooltips and thumbnails.
  const sameCard=(a:WorkEntry,b:WorkEntry)=>
    a.documentId===b.documentId&&a.revisionId===b.revisionId&&
    a.name===b.name&&a.width===b.width&&a.height===b.height&&a.createdAt===b.createdAt&&
    a.updatedAt===b.updatedAt&&a.favorite===b.favorite&&
    a.catalogFolder===b.catalogFolder&&JSON.stringify(a.catalogTags)===JSON.stringify(b.catalogTags);
  const setWorks=(base:readonly WorkEntry[],last:string|null,local=false)=>{
    const values=feedback.apply(base);
    if(!local)el('ihWorksLoading').hidden=true;
    const previous=works;
    workIndex=new Map(values.map(work=>[work.documentId,work]));
    images.sync(workIndex);
    works=values;lastWorkId=last;others=newestOthers(works,last);refreshResume();
    if(!local)el('ihListFailure').hidden=true;
    dirty ||= previous.length!==values.length||values.some((work,i)=>!sameCard(work,previous[i]!));
    // Thumbnail delivery should never replace a focused card or its open menu.
    if(!dirty){
      for(const [index,work] of values.entries()){
        if(imageKey(work)===imageKey(previous[index]!))continue;
        if(!complete){dirty=true;break;}
        const id=work.documentId,card=cards.get(id);
        if(!card)continue;
        shown.set(id,work);card.dataset.thumbnailRevision=work.thumbnailRevision??'';
        const button=card.querySelector<HTMLButtonElement>('.ih-work-preview')!;
        paintPreview(button,work);
        if(screen==='works'&&(nearGrid.has(id)||!previewObserver))fetchVisiblePreview(work,card.clientWidth);
      }
    }
    if(screen!=='works'||!dirty)return;
    const active=root.querySelector<HTMLElement>('.ih-work-menu:popover-open')?.closest<HTMLElement>('[data-work-id]');
    if(active){
      const old=shown.get(active.dataset.workId!);
      // Keep commands bound to their original document only while still valid.
      if(old&&values.some(item=>item.documentId===old.documentId&&item.revisionId===old.revisionId&&
        item.name===old.name&&item.favorite===old.favorite&&item.catalogFolder===old.catalogFolder&&
        JSON.stringify(item.catalogTags)===JSON.stringify(old.catalogTags)))return;
    }
    renderWorks(local?'catalog':undefined);
    if(!local&&!previous.length&&values.length&&!root.scrollTop)showCards(el('ihWorkGrid'));
  };
  const loadWorks=async(afterWrite=false)=>{
    const ticket=++requestId;loading=true;
    const wait=window.setTimeout(()=>{
      if(!works.length&&ticket===requestId)el('ihWorksLoading').hidden=false;
    },150);
    el('ihListFailure').hidden=true;updateLibraryState();
    try{
      const value=await actions.listWorks();
      if(ticket===requestId)setWorks(value.works,value.lastWorkId);
      return true;
    }catch{
      if(ticket===requestId){
        el('ihListFailure').firstChild!.textContent=afterWrite?'変更後の一覧を更新できません。':'作品一覧を読み込めませんでした。';
        el('ihListFailure').hidden=false;
      }
      return false;
    }finally{
      clearTimeout(wait);
      if(ticket===requestId){loading=false;el('ihWorksLoading').hidden=true;updateLibraryState();}
    }
  };
  setButton('ihRetryWorks',()=>void loadWorks());
  // The library may have changed in another tab. Rebase pending edits on
  // return without disturbing drawing or replacing an already loaded grid.
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&screen==='works'&&!root.hidden){
      void loadWorks();
      if(el<HTMLDetailsElement>('ihWorkTrash').open)void loadTrash();
    }
  });
  setButton('ihClearFilters',()=>{
    el<HTMLInputElement>('ihWorkSearch').value='';el<HTMLSelectElement>('ihWorkSort').value='updated';
    el<HTMLSelectElement>('ihWorkFolder').value='';el<HTMLSelectElement>('ihWorkFavorites').value='all';
    renderWorks('filter');el('ihWorkSearch').focus();
  });
  let trashRequest=0;
  async function loadTrash(){
    const ticket=++trashRequest;
    const grid=el('ihWorkTrashGrid');grid.textContent='ゴミ箱を確認しています。';
    try{
      const trashed=await actions.listTrashedWorks();if(ticket!==trashRequest)return;
      grid.replaceChildren();
      revealHome(root,['#ihWorkTrashGrid']);
      if(!trashed.length){grid.textContent='ゴミ箱は空です。';return;}
      for(const work of trashed){
        const row=document.createElement('div');row.className='ih-work-trash-entry';
        const title=document.createElement('strong');title.dataset.userContent='';title.textContent=(work.favorite?'★ ':'')+work.name;
        const meta=document.createElement('small');
        meta.textContent=work.trashedAt?new Date(work.trashedAt).toLocaleString(uiLocale()):'';
        const restore=document.createElement('button');restore.type='button';restore.textContent='復元する';
        restore.onclick=()=>void run(async()=>{
          await feedback.changeTrash(work.documentId,'restore');await Promise.all([loadTrash(),loadWorks(true)]);notify('');
        },restore);
        const purge=document.createElement('button');purge.type='button';purge.textContent='完全に削除';
        const confirmation=document.createElement('div');confirmation.hidden=true;
        const warning=document.createElement('p');warning.textContent='完全に削除すると復元できません。';
        const cancel=document.createElement('button');cancel.type='button';cancel.textContent='キャンセル';
        const accept=document.createElement('button');accept.type='button';accept.textContent='完全に削除する';
        confirmation.append(warning,cancel,accept);
        purge.onclick=()=>{confirmation.hidden=false;purge.hidden=true;cancel.focus();};
        cancel.onclick=()=>{confirmation.hidden=true;purge.hidden=false;purge.focus();};
        accept.onclick=()=>void run(async()=>{
          await feedback.changeTrash(work.documentId,'purge');await Promise.all([loadTrash(),loadWorks(true)]);
          notify('');
        },accept);
        row.append(title,meta,restore,purge,confirmation);grid.append(row);
      }
    }catch(error){if(ticket===trashRequest)grid.textContent='ゴミ箱を確認できませんでした。'+String(error);}
  }
  el('ihWorkTrash').addEventListener('toggle',()=>{
    if((el('ihWorkTrash') as HTMLDetailsElement).open)void loadTrash();
  });
  let searchFrame=0;
  el('ihWorkSearch').addEventListener('input',()=>{
    if(!searchFrame)searchFrame=requestAnimationFrame(()=>{
      searchFrame=0;
      if(screen==='works')renderWorks('filter');else dirty=true;
    });
  });
  for(const id of ['ihWorkSort','ihWorkFolder','ihWorkFavorites'])el(id).addEventListener('change',()=>renderWorks('filter'));
  const grid=el('ihWorkGrid');
  let columns=0;
  const currentColumns=()=>getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const scaleGrid=(count:number)=>{
    columns=Math.max(1,Math.min(Math.floor(grid.clientWidth/110)||1,count));
    grid.style.gridTemplateColumns='repeat('+columns+',minmax(0,1fr))';
    el('ihScale').textContent=columns+'列';
    requestAnimationFrame(scalePreviews);
  };
  setButton('ihScale',()=>{
    const move=moveCards(onscreen,cards);
    scaleGrid(currentColumns()<=1?Math.floor(grid.clientWidth/110):currentColumns()-1);
    move();
  });
  el('ihScale').title='列数を変更';
  setButton('ihFilter',()=>{
    const move=shiftLibrary(root,onscreen);
    const filters=el('ihFilters');filters.hidden=!filters.hidden;
    if(!filters.hidden)revealHome(root,['#ihFilters']);
    move?.();
    el('ihFilter').setAttribute('aria-expanded',String(!filters.hidden));
  });
  new ResizeObserver(()=>{if(!grid.clientWidth)return;if(columns)scaleGrid(columns);else {el('ihScale').textContent=currentColumns()+'列';scalePreviews();}}).observe(grid);
  let hold=0,originX=0,originY=0,pinch=0,base=0,suppress=false;
  let clearMark:(()=>void)|undefined;
  const cancelHold=()=>{clearTimeout(hold);clearMark?.();clearMark=undefined;};
  grid.addEventListener('pointerdown',e=>{
    cancelHold();
    if(!e.isPrimary||e.button!==0)return;
    suppress=false;
    const card=(e.target as Element).closest<HTMLElement>('.ih-work-card');
    if(!card||!(e.target as Element).closest('.ih-work-preview,.ih-work-title'))return;
    originX=e.clientX;originY=e.clientY;
    const holdTime=430;
    if(!selectedWorkIds.has(card.dataset.workId!))clearMark=holdMark(card,holdTime);
    hold=window.setTimeout(()=>{
      cancelHold();
      if(!card.isConnected||screen!=='works')return;
      suppress=true;const input=card.querySelector('input')!;
      if(!input.checked)input.click();
    },holdTime);
  });
  grid.addEventListener('pointermove',e=>{if(Math.hypot(e.clientX-originX,e.clientY-originY)>9)cancelHold();});
  for(const name of ['pointercancel','pointerup','pointerleave'])grid.addEventListener(name,cancelHold);
  window.addEventListener('blur',cancelHold);
  root.addEventListener('scroll',cancelHold,{passive:true});
  grid.addEventListener('contextmenu',e=>e.preventDefault());
  grid.addEventListener('click',e=>{if(suppress&&e.detail){e.preventDefault();e.stopPropagation();}},true);
  const distance=(t:TouchList)=>Math.hypot(t[0]!.clientX-t[1]!.clientX,t[0]!.clientY-t[1]!.clientY);
  grid.addEventListener('touchstart',e=>{
    if(e.touches.length===2){cancelHold();suppress=true;pinch=distance(e.touches);base=currentColumns();}
  },{passive:true});
  grid.addEventListener('touchmove',e=>{
    if(!pinch||e.touches.length!==2||!e.cancelable)return;
    if(e.cancelable)e.preventDefault();
    const next=Math.round(base*pinch/Math.max(1,distance(e.touches)));
    if(next!==columns)scaleGrid(next);
  },{passive:false});
  for(const name of ['touchend','touchcancel'])grid.addEventListener(name,()=>{pinch=0;});
  const reset=el<HTMLButtonElement>('ihWorksReset');
  // The independent review build always exposes its reset control. Main builds
  // keep it hidden unless explicitly requested for debugging.
  const isMyWorksQa=location.pathname.includes('/qa/my-works-open/');
  reset.hidden=!isMyWorksQa&&new URLSearchParams(location.search).get('debugWorks')!=='1';
  const resetConfirm=document.createElement('div');resetConfirm.hidden=true;
  const resetWarning=document.createElement('p');resetWarning.textContent='アプリ内の全作品・復旧データを削除します。復元できません。書き出したファイルは削除されません。';
  const resetCancel=document.createElement('button');resetCancel.type='button';resetCancel.textContent='キャンセル';
  const resetAccept=document.createElement('button');resetAccept.type='button';resetAccept.textContent='全作品を削除する';
  resetConfirm.append(resetWarning,resetCancel,resetAccept);reset.after(resetConfirm);
  reset.onclick=()=>{resetConfirm.hidden=false;resetCancel.focus();};
  resetCancel.onclick=()=>{resetConfirm.hidden=true;reset.focus();};
  resetAccept.onclick=()=>void run(async()=>{if(feedback.hasPending())throw Error('作品の整理が終わってから初期化してください。');await actions.resetWorks();el('ihCatalogMessages').replaceChildren();resetConfirm.hidden=true;recovery=[];setWorks([],null);await loadWorks();notify('マイ作品を初期化しました。');},resetAccept);
  const rename=document.createElement('dialog');rename.className='ih-new-dialog';rename.setAttribute('aria-label','作品名を変更');rename.innerHTML='<form class="ih-dialog-content"><h2>作品名を変更</h2><label class="ih-name-field">作品名<input name="title" maxlength="120" required></label><p role="status"></p><div class="ih-dialog-actions"><button type="button" class="ih-quiet-button">キャンセル</button><button type="submit" class="ih-solid-button">変更する</button></div></form>';root.append(rename);
  let renamedWork:WorkEntry|null=null;
  const showRename=(work:WorkEntry)=>{renamedWork=work;rename.querySelector<HTMLInputElement>('input')!.value=work.name;rename.querySelector('p')!.textContent='';rename.showModal();rename.querySelector<HTMLInputElement>('input')!.focus();};
  rename.querySelector<HTMLButtonElement>('button[type=button]')!.onclick=()=>rename.close();
  rename.querySelector('form')!.onsubmit=event=>{
    event.preventDefault();if(!renamedWork)return;
    const name=rename.querySelector<HTMLInputElement>('input')!.value.trim().slice(0,120);
    if(!name){rename.querySelector('p')!.textContent='作品名を入力してください。';return;}
    rename.close();void feedback.rename(renamedWork,name);
  };
  const recoveryPreviewUrls=new Set<string>();
  const showRecovery=(continueLast=false)=>{void run(async()=>{
    const last=works.find(x=>x.documentId===lastWorkId);
    const newer=recovery.filter(item=>shouldReview(item,last??workIndex.get(item.documentId)));
    if(continueLast&&last&&!newer.length){if(await actions.openWork(last.documentId)&&screen!=='editor')navigate('editor');return;}
    const list=el('ihRecoveryList');list.replaceChildren();
    const interruptions=readInputInterruptions();
    if(interruptions.length){
      const details=document.createElement('details'),title=document.createElement('summary'),events=document.createElement('ul');
      title.textContent='入力が途切れたときの記録';
      for(const entry of interruptions){
        const item=document.createElement('li'),date=new Date(entry.at).toLocaleString(uiLocale());
        item.textContent=date+' · '+entry.work+' · '+(entry.reason?'途切れた位置まで自動で確定処理を開始':entry.keep?'途中まで残す操作を選択':'途中の線を取り消し');
        events.append(item);
      }
      details.append(title,events);list.append(details);
    }

    for(const url of recoveryPreviewUrls)URL.revokeObjectURL(url);
    recoveryPreviewUrls.clear();
    if(last){
      const button=document.createElement('button');button.type='button';button.className='ih-recovery-item';
      button.textContent=last.name+' — マイ作品の保存から続ける';
      button.onclick=()=>void run(async()=>{if(await actions.openWork(last.documentId)&&screen!=='editor')navigate('editor');},button);
      list.append(button);
    }
    const valid=continueLast?newer:recovery;
    if(!valid.length&&!last){
      const empty=document.createElement('p');empty.textContent='復元できる作業はありません。';list.append(empty);
    }
    for(const item of valid){
      const card=document.createElement('section'),title=document.createElement('h2');
      const status=document.createElement('p'),actionsRow=document.createElement('div');
      const button=document.createElement('button');button.type='button';button.className='ih-quiet-button';
      card.className='ih-recovery-item';
      title.textContent=item.title||'名前のない作品';
      const date=item.updatedAt?new Date(item.updatedAt).toLocaleString(uiLocale()):'時刻不明';
      const detail=item.protectedThrough==='0'?'取り消し・やり直し後の状態':'記録ファイル '+item.protectedThrough+'件';
      status.textContent=date+' · '+detail+'。プレビューで読める範囲を確認できます。';
      status.setAttribute('aria-live','polite');
      button.textContent='復元コピーを開く';
      button.onclick=()=>void run(async()=>{if(await actions.resume(item.documentId,item.writerEpochId)===true)navigate('editor');},button);
      if(actions.previewRecovery){
        const preview=document.createElement('button');preview.type='button';preview.className='ih-quiet-button';
        preview.textContent='プレビューを確認';
        preview.onclick=()=>void run(async()=>{
          status.textContent=date+' · 復元内容を読み込んでいます。';
          try{
            const blob=await actions.previewRecovery!(item.documentId,item.writerEpochId);
            if(!card.isConnected)return;
            const image=new Image(),url=URL.createObjectURL(blob);
            recoveryPreviewUrls.add(url);
            revealThumb(image);image.src=url;image.alt=title.textContent+'の復元プレビュー';image.className='ih-recovery-preview';
            card.insertBefore(image,actionsRow);
            status.textContent=date+' · 復元内容を読み込めました。';
            preview.remove();
          }catch{
            if(card.isConnected)status.textContent=date+' · プレビューを作成できませんでした。';
          }
        },preview);
        actionsRow.append(preview);
      }
      actionsRow.append(button);card.append(title,status,actionsRow);list.append(card);
    }
    navigate('recovery');
  });};
  const setRecoveryCandidates=(candidates:readonly RecoverySummary[])=>{
    recovery=candidates.filter(canRecover);
    refreshResume();if(screen==='recovery')showRecovery();
  };
  const showHome=async()=>{
    const leavingEditor=screen==='editor';
    if(leavingEditor)resetOverview();
    navigate('home');
    if(leavingEditor)void actions.prepareHome().catch(error=>notify('作品情報を更新できませんでした。'+String(error)));
  };

  setButton('ihContinue',()=>showRecovery(true));
  setButton('ihRestore',()=>showRecovery());
  setButton('ihAddWork',()=>showNew());
  setButton('ihBrand',()=>void showHome());setButton('ihNavHome',()=>void showHome());setButton('ihNavWorks',()=>navigate('works'));
  const showSettings=()=>{
    const leavingEditor=screen==='editor';
    navigate('settings');
    if(leavingEditor)void actions.prepareHome().catch(error=>notify('作品情報を更新できませんでした。'+String(error)));
  };
  setButton('ihNavSettings',showSettings);setButton('ihStart',()=>showNew());
  setButton('ihMyWorks',()=>navigate('works'));setButton('ihWorksRecovery',()=>showRecovery());
  setButton('ihNavHelp',showFeature);
  setButton('ihWorksFile',actions.openFile);
  for(const button of root.querySelectorAll<HTMLButtonElement>('[data-ih-size]')){
    button.onclick=()=>{
      showNew();
      const preset=dialog.querySelector<HTMLButtonElement>('[data-ih-standard="'+button.dataset.ihSize+'"]');
      preset?.click();preset?.scrollIntoView({block:'nearest',inline:'nearest'});
    };
  }
  setButton('ihWorksStart',()=>showNew());setButton('ihSettingsEditor',()=>actions.hasDocument()?navigate('editor'):showNew());
  setButton('ihFeaturePrev',()=>chooseTrivia(featureIndex-1,true));setButton('ihFeatureNext',()=>chooseTrivia(featureIndex+1,true));
  setButton('ihFeatureVisual',showFeature);setButton('ihFeatureMore',showFeature);
  setButton('ihDetailEditor',()=>actions.hasDocument()?navigate('editor'):showNew());
  setButton('ihNewClose',()=>dialog.close());
  const createButton=el<HTMLButtonElement>('ihNewCreate');
  const closeButtons=[el<HTMLButtonElement>('ihNewClose')];
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.addEventListener('cancel',event=>{if(createButton.disabled)event.preventDefault();});
  setButton('ihSelectFile',actions.openFile);
  swipeDown(dialog.querySelector('.ih-dialog-head')!,()=>{if(!createButton.disabled)dialog.close();});
  swipeDown(rename.querySelector('h2')??rename,()=>rename.close());
  let draftTimer:ReturnType<typeof setTimeout>|null=null;
  let currentUnit:DocumentUnit='px';
  const templateStore=(()=>{try{return localStorage;}catch{return null;}})();
  const templatePicker=el<HTMLSelectElement>('ihTemplateSelect');
  let templateContent:TemplateContent|undefined;
  const refillTemplates=(selected='')=>{
    const saved=listCreationTemplates(templateStore);
    templatePicker.replaceChildren(new Option('選択してください',''),...saved.map(x=>new Option(x.name,x.name)));
    templatePicker.value=selected;
    renderSizes(saved);
  };
  const size=()=>resolveDocumentDimensions(
    Number(el<HTMLInputElement>('ihNewWidth').value),
    Number(el<HTMLInputElement>('ihNewHeight').value),
    currentUnit,Number(el<HTMLInputElement>('ihNewDpi').value));
  const background=()=>el<HTMLSelectElement>('ihNewBackground').value as 'transparent'|'white';
  const author=()=>el<HTMLInputElement>('ihNewAuthor').value.trim();
  const description=()=>el<HTMLTextAreaElement>('ihNewDescription').value.trim();
  const proof=el('ihPaperProof');
  const paper=proof.querySelector('i')!;
  let dimensions='';
  const sizePreview=()=>{
    for(const label of dialog.querySelectorAll('.ih-unit'))if(label.textContent!==currentUnit)label.textContent=currentUnit;
    try{
      const d=size(),scale=d.dpi/25.4;
      const rounded=currentUnit==='mm'&&[
        [el<HTMLInputElement>('ihNewWidth').valueAsNumber,d.width],
        [el<HTMLInputElement>('ihNewHeight').valueAsNumber,d.height],
      ].some(([mm,px])=>Math.abs(mm!*scale-px!)>.0001);
      for(const swatch of dialog.querySelectorAll<HTMLElement>('.ih-background i'))drawShape(swatch,d.width,d.height,32);
      el('ihSizeSummary').textContent=d.width+' × '+d.height+' px';
      proof.hidden=false;
      const next=background();
      if(proof.dataset.base!==next){
        proof.dataset.base=next;
        if(dialog.open)playMotion(paper,'base',[{opacity:.35},{opacity:1}],{duration:motion.enter,easing:motion.settle});
      }
      const dimensionsKey=d.width+'x'+d.height;
      if(dimensionsKey!==dimensions){
        resizeProof(paper,()=>drawShape(paper,d.width,d.height,162));
        dimensions=dimensionsKey;
      }
      proof.querySelector('strong')!.textContent=el('ihSizeSummary').textContent;
      let divisor=d.width,remainder=d.height;
      while(remainder){[divisor,remainder]=[remainder,divisor%remainder];}
      el('ihPixelPreview').textContent=(currentUnit==='mm'?d.width+' × '+d.height+' px · ':'')+d.dpi+' DPI · '+
        d.width/divisor+' : '+d.height/divisor+(rounded?'（端数は最も近い画素に丸めます）':'');
      return d;
    }
    catch(error){proof.hidden=true;el('ihSizeSummary').textContent='サイズを確認';el('ihPixelPreview').textContent=error instanceof Error?error.message:String(error);return null;}
  };
  const prefetchDraft=()=>{
    if(draftTimer!==null){clearTimeout(draftTimer);draftTimer=null;}
    const d=sizePreview();if(d)actions.onBlankDraftChange?.(d.width,d.height,el<HTMLInputElement>('ihNewName').value,background(),d.dpi,author(),description());
  };
  const schedulePrefetch=()=>{
    if(draftTimer!==null)clearTimeout(draftTimer);
    draftTimer=setTimeout(()=>{if(dialog.open&&!createButton.disabled)prefetchDraft();},110);
  };
  const setFromPixels=(width:number,height:number)=>{
    const dpi=Number(el<HTMLInputElement>('ihNewDpi').value);
    el<HTMLInputElement>('ihNewWidth').value=String(currentUnit==='mm'?pixelToMillimeters(width,dpi):width);
    el<HTMLInputElement>('ihNewHeight').value=String(currentUnit==='mm'?pixelToMillimeters(height,dpi):height);
    prefetchDraft();
  };
  const recentKey='illustro-adaptive-workspace.recentSizes';
  const recentSizes=():{width:number;height:number;dpi:number}[]=>{
    try{return JSON.parse(templateStore?.getItem(recentKey)??'[]').slice(0,4)
      .map((v:{width:number;height:number;dpi:number})=>resolveDocumentDimensions(v.width,v.height,'px',v.dpi));}
    catch{return [];}
  };
  const recentStart=el<HTMLButtonElement>('ihRecentSize');
  const syncRecentStart=()=>{
    const last=recentSizes()[0];
    recentStart.hidden=!last;
    if(!last)return;
    const label=last.width+' × '+last.height+' px';
    recentStart.querySelector('small')!.textContent=label;
    drawShape(recentStart.querySelector('i')!,last.width,last.height,24);
    recentStart.title=label+' · '+last.dpi+' DPI';
    recentStart.onclick=()=>{
      showNew();
      setUnit('px');dpiInput.value=String(lastValidDpi=last.dpi);
      setFromPixels(last.width,last.height);refreshPresetSelection();
    };
  };
  syncRecentStart();
  const rows=sizeRows(el('ihSizes'),()=>refreshPresetSelection());
  const renderSizes=(saved:ReturnType<typeof listCreationTemplates>)=>{
    rows.clear();
    const {group}=rows;
    const recent=recentSizes();
    if(recent.length){
      const add=group('最近使ったサイズ');
      for(const d of recent)add(d.dpi+' DPI',d.width,d.height,()=>{
        setUnit('px');dpiInput.value=String(lastValidDpi=d.dpi);setFromPixels(d.width,d.height);
      },d.dpi);
    }
    if(saved.length){
      const add=group('保存済み');
      for(const t of saved)add(t.name,t.width,t.height,()=>{
        templatePicker.value=t.name;templatePicker.dispatchEvent(new Event('change'));
      },t.dpi);
    }
    const add=group('定番');
    for(const [name,w,h] of standardSizes)
      add(name,w,h,()=>{setUnit('px');setFromPixels(w,h);}).dataset.ihStandard=w+'x'+h;
    add('A4 · 300 DPI',2480,3508,()=>{
      setUnit('mm');dpiInput.value=String(lastValidDpi=300);
      el<HTMLInputElement>('ihNewWidth').value='210';el<HTMLInputElement>('ihNewHeight').value='297';
    },300).id='ihA4Preset';
  };
  setButton('ihSwap',()=>{
    const w=el<HTMLInputElement>('ihNewWidth'),h=el<HTMLInputElement>('ihNewHeight');
    [w.value,h.value]=[h.value,w.value];refreshPresetSelection();
    playMotion(el('ihSwap').querySelector('span')!,'swap-size',[
      {rotate:'0deg'},{rotate:'180deg'}
    ],{duration:motion.travel,easing:motion.settle});
    for(const field of [w,h])playMotion(field,'size-value',[{opacity:.48},{opacity:1}],{duration:motion.shift,easing:motion.settle});
  });
  const refreshPresetSelection=()=>{
    const d=sizePreview();
    rows.mark(d);
    schedulePrefetch();
  };
  for(const input of [el<HTMLInputElement>('ihNewWidth'),el<HTMLInputElement>('ihNewHeight')])input.addEventListener('input',refreshPresetSelection);
  const setUnit=(unit:DocumentUnit)=>{
    currentUnit=unit;el<HTMLSelectElement>('ihNewUnit').value=unit;
    for(const id of ['ihNewWidth','ihNewHeight']){
      const input=el<HTMLInputElement>(id);
      input.step=currentUnit==='mm'?'any':'1';input.min=currentUnit==='mm'?'0.000001':'1';input.max=currentUnit==='mm'?'208077':'8192';
    }
  };
  el<HTMLSelectElement>('ihNewUnit').addEventListener('change',()=>{
    const before=sizePreview();setUnit(el<HTMLSelectElement>('ihNewUnit').value as DocumentUnit);
    if(before)setFromPixels(before.width,before.height);else prefetchDraft();
    refreshPresetSelection();
  });
  const dpiInput=el<HTMLInputElement>('ihNewDpi');
  let lastValidDpi=dpiInput.valueAsNumber;
  dpiInput.addEventListener('input',()=>{
    const next=dpiInput.valueAsNumber;
    if(!Number.isInteger(next)||next<1||next>2400){sizePreview();return;}
    if(currentUnit==='mm'){
      const w=el<HTMLInputElement>('ihNewWidth').valueAsNumber,h=el<HTMLInputElement>('ihNewHeight').valueAsNumber;
      if(w>0&&h>0){
        el<HTMLInputElement>('ihNewWidth').value=String(Number((w*lastValidDpi/next).toFixed(6)));
        el<HTMLInputElement>('ihNewHeight').value=String(Number((h*lastValidDpi/next).toFixed(6)));
      }
    }
    lastValidDpi=next;refreshPresetSelection();
  });
  for(const id of ['ihNewName','ihNewDpi','ihNewAuthor','ihNewDescription'])el(id).addEventListener('input',schedulePrefetch);
  const emptyLayers=el<HTMLInputElement>('ihNewEmptyLayers');
  const refreshEmptyLayers=()=>{
    const clear=background()==='transparent';emptyLayers.disabled=!clear;
    el('ihTransparent').setAttribute('aria-pressed',String(clear));
    el('ihWhite').setAttribute('aria-pressed',String(!clear));

  };
  for(const [id,value] of [['ihTransparent','transparent'],['ihWhite','white']] as const)setButton(id,()=>{
    el<HTMLSelectElement>('ihNewBackground').value=value;refreshEmptyLayers();prefetchDraft();
  });
  el<HTMLSelectElement>('ihNewBackground').addEventListener('change',()=>{refreshEmptyLayers();prefetchDraft();});
  templatePicker.addEventListener('change',()=>{
    const template=listCreationTemplates(templateStore).find(x=>x.name===templatePicker.value);
    const previous=templateContent;
    templateContent=template?.content;
    if(!template&&!previous)return;
    const title=el<HTMLInputElement>('ihNewName'),authorInput=el<HTMLInputElement>('ihNewAuthor');
    const descriptionInput=el<HTMLTextAreaElement>('ihNewDescription');
    title.value=templateContent?.title??'新しい作品';
    authorInput.value=templateContent?.author??'';
    descriptionInput.value=templateContent?.description??'';
    if(!template){el('ihNewError').textContent='テンプレートの追加設定を解除しました。';return;}
    // Stored templates retain exact pixel dimensions even if the dialog was in mm mode.
    setUnit('px');dpiInput.value=String(lastValidDpi=template.dpi);
    el<HTMLSelectElement>('ihNewBackground').value=template.background;refreshEmptyLayers();
    setFromPixels(template.width,template.height);refreshPresetSelection();
    const items=['サイズ・背景',...(templateContent?.guides?.length?['定規']:[]),
      ...(templateContent?.palette?['作品パレット']:[]),...(templateContent?.title?['作品情報']:[])];
    el('ihNewError').textContent=items.join('、')+'を読み込みました。';
  });
  el<HTMLButtonElement>('ihTemplateSave').onclick=()=>{
    try{
      const d=size(),name=el<HTMLInputElement>('ihTemplateName').value.trim();
      storeCreationTemplate(templateStore,{...d,name,background:background()});
      refillTemplates(name);refreshPresetSelection();el('ihNewError').textContent='この端末に設定を保存しました。';
    }catch(error){el('ihNewError').textContent=error instanceof Error?error.message:String(error);}
  };
  el<HTMLButtonElement>('ihTemplateDelete').onclick=()=>{
    if(!templatePicker.value)return;
    try{removeCreationTemplate(templateStore,templatePicker.value);templateContent=undefined;refillTemplates();refreshPresetSelection();el('ihNewError').textContent='設定を削除しました。';}
    catch(error){el('ihNewError').textContent=error instanceof Error?error.message:String(error);}
  };
  const lastSetupKey='illustro.last-canvas-setup.v1';
  try{
    const last=JSON.parse(templateStore?.getItem(lastSetupKey)??'null');
    if(last){
      const d=resolveDocumentDimensions(last.width,last.height,last.unit,last.dpi);
      setUnit(last.unit);dpiInput.value=String(lastValidDpi=d.dpi);
      el<HTMLInputElement>('ihNewWidth').value=String(last.width);
      el<HTMLInputElement>('ihNewHeight').value=String(last.height);
      if(last.background==='white')el<HTMLSelectElement>('ihNewBackground').value='white';
      sizePreview();
    }
  }catch{}
  refreshEmptyLayers();
  el<HTMLFormElement>('ihBlankForm').addEventListener('invalid',event=>{
    if(!(event.target instanceof HTMLElement))return;
    const setup=event.target.closest<HTMLDetailsElement>('#ihCanvasSetup');
    if(setup)setup.open=true;
  },true);
  el<HTMLFormElement>('ihBlankForm').addEventListener('submit',event=>{event.preventDefault();void(async()=>{
    if(createButton.disabled)return;
    const submittedAt=performance.now();
    const d=sizePreview();if(!d){el<HTMLDetailsElement>('ihCanvasSetup').open=true;el('ihNewError').textContent='サイズと解像度を確認してください。';
      const dpi=el<HTMLInputElement>('ihNewDpi');
      if(!Number.isInteger(dpi.valueAsNumber)||!dpi.validity.valid){el<HTMLDetailsElement>('ihAdvanced').open=true;dpi.focus();}
      else el('ihNewWidth').focus();
      return;}
    if(draftTimer!==null){clearTimeout(draftTimer);draftTimer=null;}
    createButton.disabled=true;createButton.setAttribute('aria-busy','true');
    for(const button of closeButtons)button.disabled=true;
    el('ihNewError').textContent='';
    const slow=setTimeout(()=>{createButton.textContent='作成中';el('ihNewError').textContent='キャンバスを準備しています。';},180);
    const stalled=setTimeout(()=>{createButton.textContent='処理を継続中';el('ihNewError').textContent='作成に時間がかかっています。';},12000);
    const original=createButton.textContent;
    try{
      const name=el<HTMLInputElement>('ihNewName').value.trim()||'新しい作品';
      const setup={width:el<HTMLInputElement>('ihNewWidth').valueAsNumber,height:el<HTMLInputElement>('ihNewHeight').valueAsNumber,
        unit:currentUnit,background:background(),dpi:d.dpi};
      if(await actions.createDocument(d.width,d.height,name,setup.background,d.dpi,author(),description(),setup.background==='transparent'&&el<HTMLInputElement>('ihNewEmptyLayers').checked,templateContent)){
        try{templateStore?.setItem(lastSetupKey,JSON.stringify(setup));
          const recent=recentSizes().filter(x=>x.width!==d.width||x.height!==d.height||x.dpi!==d.dpi);
          templateStore?.setItem(recentKey,JSON.stringify([d,...recent].slice(0,4)));syncRecentStart();}catch{}
        navigate('editor');
        // click-to-editable ends inside createDocument. Include the form
        // closing and the editor becoming interactive in this second measure.
        if(new URLSearchParams(location.search).get('perf')==='1'&&!app.inert&&!dialog.open)
          performance.measure('illustro-canvas:form-to-editor',{start:submittedAt});
      }
      else el('ihNewError').textContent='作成できませんでした。描画画面の状態を確認してください。';
    }catch(error){console.error('C01_CREATE_DOCUMENT_FAULT',error instanceof Error?error.stack??error.message:error);el('ihNewError').textContent=error instanceof Error?error.message:'作成できませんでした。';}
    finally{
      clearTimeout(slow);clearTimeout(stalled);createButton.textContent=original;createButton.disabled=false;createButton.removeAttribute('aria-busy');
      for(const button of closeButtons)button.disabled=false;
    }
  })();});
  let swipeStart:number|null=null;
  el('ihFeatureVisual').addEventListener('touchstart',event=>{swipeStart=event.touches[0]?.clientX??null;},{passive:true});
  el('ihFeatureVisual').addEventListener('touchend',event=>{if(swipeStart===null)return;const delta=(event.changedTouches[0]?.clientX??swipeStart)-swipeStart;swipeStart=null;if(Math.abs(delta)>48){chooseTrivia(featureIndex+(delta<0?1:-1),true);event.preventDefault();}},{passive:false});
  addEventListener('popstate',()=>{void(async()=>{
    if(screen==='editor')void actions.prepareHome().catch(error=>notify('作品情報を更新できませんでした。'+String(error)));
    const value=location.hash.replace(/^#/,'');
    if(value.startsWith('feature/')){const index=tipIndexFor(value.slice(8));if(index>=0){chooseTrivia(index);showFeature();return;}}
    if(value==='works'||value==='recovery'||value==='settings')navigate(value,false);
    else if(value==='editor'&&actions.canResumeEditor())navigate('editor',false);
    else navigate('home',false);
  })();});
  // The old milestone QA pages do not install this shell; normal startup is Home.
  const initial=location.hash.replace(/^#/,'');
  const initialTip=initial.startsWith('feature/')?tipIndexFor(initial.slice(8)):-1;
  // Do not download a second movie before following a direct link.
  if(initialTip>=0){screen='feature';chooseTrivia(initialTip);showFeature();}
  else {
    if(!['works','settings','recovery'].includes(initial))chooseTrivia(nextHomeTip());
    const first=initial==='works'||initial==='settings'||initial==='recovery'?initial:'home';
    navigate(first,location.hash!=='#'+first);
  }
  installLanguageSettings(el('ihLanguageSettings'),()=>{dirty=true;if(screen==='works')renderWorks();});
  resetOverview();
  const previewEditor=(id:string)=>{
    if(screen==='works')worksScroll=root.scrollTop;
    travel.begin(id,screen);
    root.hidden=true;
    return (ready=false)=>{
      if(ready)return;
      travel.reset();root.hidden=screen==='editor';
      if(screen==='works')root.scrollTop=worksScroll;
    };
  };
  const showEditor=(activeWork?:string)=>{
    if(activeWork)travel.begin(activeWork,screen,true);
    navigate('editor');
  };
  return {showHome,previewEditor,previewStatus:images.status,verifyPreview:travel.verify,showEditor,showNew,showRecovery,setRecoveryCandidates,setWorks,notify};
}

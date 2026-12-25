import {installLanguageSettings,uiLocale} from './language';
import {readInputInterruptions} from '../persistence/inputInterruption';
import {appConfirm,appPrompt} from './appDialogs';
import type {WorkEntry} from '../persistence/workLibrary';
import {icon} from './icons';
import {resolveDocumentDimensions,pixelToMillimeters,listCreationTemplates,storeCreationTemplate,removeCreationTemplate,type DocumentUnit,type TemplateContent} from '../documentSetup';

/** Illustro first-party Home skeleton. Artwork and storage stay owned by the editor. */
export type RecoverySummary = Readonly<{
  documentId: string; writerEpochId: string; title: string; protectedThrough: string; updatedAt: number;
}>;
export type HomeActions = Readonly<{
  createDocument: (width:number,height:number,name:string,background:'transparent'|'white',dpi:number,author:string,description:string,emptyDrawingLayer?:boolean,content?:TemplateContent)=>Promise<boolean>;
  onBlankDraftChange?: (width:number,height:number,name:string,background:'transparent'|'white',dpi:number,author:string,description:string)=>void;
  listWorks:()=>Promise<{works:WorkEntry[];lastWorkId:string|null}>;
  openWork:(id:string)=>Promise<boolean>;
  exportWorks:(works:readonly WorkEntry[])=>void;
  readThumbnail:(id:string,revisionId:string)=>Promise<Blob|null>;
  renameWork:(id:string,name:string)=>Promise<void>;
  duplicateWork:(id:string,defer?:boolean)=>Promise<void>;
  deleteWork:(id:string,defer?:boolean)=>Promise<void>;
  listTrashedWorks:()=>Promise<readonly WorkEntry[]>;
  restoreWork:(id:string)=>Promise<void>;
  purgeWork:(id:string)=>Promise<void>;
  updateWorkCatalog:(id:string,changes:{folder?:string;tags?:readonly string[];favorite?:boolean},defer?:boolean)=>Promise<void>;
  resetWorks:()=>Promise<void>;
  openFile: ()=>void;
  previewRecovery?: (documentId:string,writerEpochId:string)=>Promise<Blob>;
  resume: (documentId:string,writerEpochId:string)=>Promise<boolean|'cancelled'>;
  prepareHome: ()=>Promise<boolean>;
  hasDocument: ()=>boolean;
  onEditorVisible?:()=>void;
}>;
export type HomeShell = Readonly<{
  showHome: ()=>Promise<void>;
  showEditor: ()=>void;
  showNew: (mode?:'blank'|'file')=>void;
  showRecovery: ()=>void;
  setRecoveryCandidates: (candidates:readonly RecoverySummary[])=>void;
  setWorks:(works:readonly WorkEntry[],lastWorkId:string|null)=>void;
  notify: (message:string)=>void;
}>;

export const HOME_TRIVIA = [
  {id:'canvas',kicker:'キャンバスの表示',title:'キャンバスは、好きな角度で。',summary:'拡大・回転しても、作品そのものの大きさや向きは変わりません。',details:'キャンバスの表示は作品のデータとは別に管理されています。描きやすい位置へ動かしたり、回転したり、100%表示で線を確認できます。',steps:['2本指の操作で表示を動かす・拡大する','角度の数値入力や回転のリセットを使う','100%表示で作品の細部を確認する'],art:'canvas'},
  {id:'taper',kicker:'ブラシ',title:'一本の線、その先端まで美しく。',summary:'強制入り抜きは、線を描き終えてから始まりと終わりの形を整えます。',details:'強制入り抜きを有効にしたブラシでは、描いた軌跡とブラシサイズを使って、線の始点と終点の形を調整します。',steps:['描画画面のブラシ設定を開く','強制入り抜きの切替を確認する','短い線と長い線を試してみる'],art:'brush'},
  {id:'layers',kicker:'レイヤー',title:'線画と色を、別々に扱う。',summary:'レイヤーを分けると、ほかの部分に触れずに描き進められます。',details:'レイヤーを追加してから選択すると、次のストロークは選択中のレイヤーへ入ります。',steps:['右側のLayersまたはレイヤーページを開く','ラスターレイヤーを追加する','描くレイヤーを選び直す'],art:'layers'},
  {id:'eraser',kicker:'消しゴム',title:'消しゴムは、透明に消します。',summary:'白い色を塗り重ねるのではなく、選んだレイヤーの線を消せます。',details:'Illustroの消しゴムはレイヤーの透明度を減らす方式です。ほかのレイヤーの絵を残しながら修正できます。',steps:['左のEraserを選ぶ','消したいレイヤーを選ぶ','消しすぎたらUndoで戻す'],art:'eraser'},
  {id:'save',kicker:'保存と復元',title:'作業を守る、二つの保存。',summary:'自動保存による復元と、持ち運べる.illustroファイルへの保存は別の役割です。',details:'描画中の状態は復元用に保護されます。上部のSaveは.illustro形式で作品を保存する操作です。',steps:['描画を続けながら自動保存状態を確認する','上部のSaveで作品ファイルを保存する','必要に応じてホームから復元する'],art:'save'},
] as const;
export type HomeTriviaId = (typeof HOME_TRIVIA)[number]['id'];

const html = [
  '<header class="ih-header"><div class="ih-header-inner">',
    '<button type="button" class="ih-brand" id="ihBrand" aria-label="Illustro ホーム">',
      '<span class="ih-logo"><img src="./brand/illustro-logo.png" alt="" width="36" height="36"></span><span class="ih-brand-name">Illustro<span class="ih-brand-dot">.</span></span>',
    '</button>',
    '<nav class="ih-nav" aria-label="ホームの画面切替">',
      '<button class="ih-nav-item" type="button" id="ihNavHome">ホーム</button>',
      '<button class="ih-nav-item" type="button" id="ihNavWorks">マイ作品</button>',
      '<button class="ih-nav-icon" type="button" id="ihNavSettings" aria-label="設定" title="設定">',
        icon('settings'),
      '</button>',
    '</nav>',
  '</div></header>',
  '<main class="ih-main" id="ihMain">',
    '<section class="ih-screen ih-home" data-ih-screen="home" aria-labelledby="ihHomeTitle">',
      '<div class="ih-main-grid">',
        '<div class="ih-welcome">',
          '<h1 id="ihHomeTitle">Illustro<span>.</span></h1>',
          '<div class="ih-home-actions"><button id="ihContinue" class="ih-action" hidden><span id="ihCover"></span><span class="ih-action-text"><small id="ihResumeLabel"></small><strong data-user-content id="ihResumeName"></strong><small id="ihResumeTime"></small></span><span aria-hidden="true">→</span></button>',
            '<button type="button" id="ihStart" class="ih-action ih-action-primary"><span class="ih-action-icon ih-primary-icon" aria-hidden="true">'+icon('plus')+'</span><span class="ih-action-text"><strong>新しい作品</strong></span><span class="ih-action-arrow" aria-hidden="true">↗</span></button>',
            '<button type="button" id="ihMyWorks" class="ih-action"><span class="ih-action-icon" aria-hidden="true">'+icon('layers')+'</span><span class="ih-action-text"><strong>マイ作品</strong></span></button>',
            '<button type="button" id="ihSelectFile" class="ih-action"><span class="ih-action-icon" aria-hidden="true">'+icon('open')+'</span><span class="ih-action-text"><strong>ファイルから開く</strong></span></button>',
          '</div>',
           '<p id="ihHomeSaveState" class="ih-save-status" role="status" aria-live="polite" hidden></p>',
        '</div>',
        '<section class="ih-discover" aria-label="機能紹介">',
          '<div class="ih-discover-top"><span class="ih-discover-count" id="ihFeatureCounter">01 / 05</span></div>',
          '<button type="button" id="ihFeatureVisual" class="ih-feature-visual" aria-label="紹介中の機能について詳しく見る">',
            '<span class="ih-glow ih-glow-a" aria-hidden="true"></span><span class="ih-glow ih-glow-b" aria-hidden="true"></span>',
            '<span class="ih-visual-frame" aria-hidden="true"><span class="ih-frame-handle"></span><span class="ih-frame-canvas"><svg viewBox="0 0 450 270" fill="none"><path d="M34 209 C105 148 120 224 180 143 S285 93 347 114 S405 89 430 55" stroke="url(#ihStroke)" stroke-width="22" stroke-linecap="round"/><path d="M39 210 C107 151 122 230 180 143 S285 93 347 114 S405 89 430 55" stroke="white" stroke-opacity=".55" stroke-width="2.5" stroke-linecap="round"/><defs><linearGradient id="ihStroke" x1="20" y1="210" x2="430" y2="56"><stop stop-color="#77B7FF"/><stop offset=".47" stop-color="#8290F8"/><stop offset="1" stop-color="#C28CE9"/></linearGradient></defs></svg></span></span>',
            '<span class="ih-visual-orbit ih-orbit-one" aria-hidden="true"></span><span class="ih-visual-orbit ih-orbit-two" aria-hidden="true"></span>',
          '</button>',
          '<div class="ih-discover-bottom"><div class="ih-feature-meta"><span class="ih-feature-category" id="ihFeatureCategory">キャンバスの表示</span></div>',
            '<h3 id="ihFeatureTitle">キャンバスは、好きな角度で。</h3><p id="ihFeatureSummary">拡大・回転しても、作品そのものの大きさや向きは変わりません。</p>',
            '<div class="ih-feature-bottom"><button type="button" id="ihFeatureMore" class="ih-more">使い方を見る <span aria-hidden="true">↗</span></button><div class="ih-feature-controls"><button type="button" id="ihFeaturePrev" aria-label="前の機能">←</button><button type="button" id="ihFeatureNext" aria-label="次の機能">→</button></div></div>',
          '</div>',
        '</section>',
      '</div>',
    '</section>',
    '<section class="ih-screen ih-inner-screen" data-ih-screen="works" hidden aria-labelledby="ihWorksTitle">',
      '<div class="ih-page-top"><h1 id="ihWorksTitle">マイ作品</h1><span class="ih-works-count"></span><button type="button" id="ihWorksRecovery" class="ih-quiet-button">復元</button></div>',
      '<button id="ihAddWork" class="ih-solid-button" aria-label="新しい作品">'+icon('plus')+'</button>',
      '<div class="ih-works-tools"><label>作品を検索<input id="ihWorkSearch" type="search" placeholder="作品名・タグを検索"></label><button id="ihScale" aria-label="一覧の表示サイズを変更"></button><button id="ihFilter" aria-expanded="false" aria-controls="ihFilters">並べ替え・絞り込み</button></div><div class="ih-works-tools" id="ihFilters" hidden><label>並べ替え<select id="ihWorkSort"><option value="updated">更新が新しい順</option><option value="name">名前順</option><option value="created">作成が新しい順</option><option value="favorite">お気に入り優先</option></select></label><label>フォルダー<select id="ihWorkFolder"><option value="">すべてのフォルダー</option></select></label><label>表示<select id="ihWorkFavorites"><option value="all">すべて</option><option value="only">お気に入りだけ</option></select></label></div><div id="ihWorkBatch" class="ih-work-batch" hidden><strong id="ihWorkSelectionCount">0件選択</strong><button type="button" id="ihWorkSelectAll">全選択</button><button type="button" id="ihWorkExportSelected">書き出し</button><button type="button" id="ihWorkMoveSelected">フォルダーへ</button><button type="button" id="ihWorkFavoriteSelected">お気に入り</button><button id="ihDuplicateSelected" type="button">複製</button><button type="button" id="ihWorkTrashSelected">ゴミ箱へ移動</button><button type="button" id="ihWorkClearSelected">選択解除</button></div><details id="ihWorkTrash" class="ih-work-trash"><summary>ゴミ箱</summary><div id="ihWorkTrashGrid" class="ih-work-trash-list"></div></details><div id="ihWorksLoading" role="status" hidden>作品を読み込んでいます。</div><div id="ihWorkGrid" class="ih-work-grid"></div><p id="ihWorkNoResults" hidden>条件に合う作品がありません。</p>',
      '<div class="ih-empty-works"><div class="ih-empty-art" aria-hidden="true"><span class="ih-empty-sheet ih-sheet-one"></span><span class="ih-empty-sheet ih-sheet-two"></span><span class="ih-empty-spark">'+icon('effects')+'</span></div>',
        '<h2>最初の作品を、ここから。</h2><p>新しく作った作品は自動保存され、ここからいつでも続きを描けます。</p>',
        '<button id="ihWorksStart" type="button" class="ih-solid-button">新しい作品を作る <span aria-hidden="true">↗</span></button>',
        '<p class="ih-empty-note">保存した .illustro ファイルは、ホームの「ファイルから開く」から読み込めます。</p>',
      '</div>',
    '</section>',
    '<section class="ih-screen ih-inner-screen" data-ih-screen="recovery" hidden aria-labelledby="ihRecoveryTitle">',
      '<div class="ih-page-top"><h1 id="ihRecoveryTitle">前回の作業<span class="ih-period">.</span></h1><p>保護された作業を確認して再開します。</p></div><div class="ih-recovery-list" id="ihRecoveryList"></div>',
    '</section>',
    '<section class="ih-screen ih-inner-screen" data-ih-screen="feature" hidden aria-labelledby="ihDetailTitle">',
      '<div class="ih-page-top"><span class="ih-overline" id="ihDetailCategory">DISCOVER ILLUSTRO</span><h1 id="ihDetailTitle">機能紹介</h1><p id="ihDetailSummary"></p></div>',
      '<div class="ih-detail-layout"><nav id="ihTips" aria-label="Tips 一覧"></nav><div class="ih-detail-copy"><p id="ihDetailDescription"></p><h3>使い方</h3><ol id="ihDetailSteps"></ol><button type="button" class="ih-solid-button" id="ihDetailEditor">描画画面へ <span aria-hidden="true">↗</span></button></div></div>',
    '</section>',
    '<section class="ih-screen ih-inner-screen" data-ih-screen="settings" hidden aria-labelledby="ihSettingsTitle">',
      '<div class="ih-page-top"><h1 id="ihSettingsTitle">設定<span class="ih-period">.</span></h1></div>',
      '<div class="ih-settings-controls"><details name="preferences"><summary>表示</summary><div id="ihColorSettings"></div></details><details name="preferences"><summary>言語</summary><div id="ihLanguageSettings"></div></details><details name="preferences"><summary>操作</summary><div id="ihCornerSettings"></div></details><details name="preferences"><summary>ショートカット</summary><div id="ihShortcutSettings"></div></details><details id="ihStorage"><summary>作品データ</summary><button id="ihRestore">作業を復元</button><button id="ihWorksReset" type="button" class="ih-debug-reset" hidden>初期化（全作品を削除）</button></details><button type="button" class="ih-quiet-button" id="ihSettingsEditor">描画画面へ</button></div>',
    '</section>',
  '</main>',
  '<div class="ih-floating-notice" id="ihNotice" role="status" aria-live="polite" hidden></div>',
  '<dialog id="ihNewDialog" class="ih-new-dialog" aria-labelledby="ihNewTitle"><div class="ih-dialog-content">',
    '<div class="ih-dialog-head"><div><h2 id="ihNewTitle">新しい作品</h2></div><button type="button" id="ihNewClose" class="ih-dialog-close" aria-label="閉じる">×</button></div>',
    '<form id="ihBlankForm" novalidate><div class="ih-new-body"><label class="ih-title-field">作品名<input id="ihNewName" name="name" maxlength="160" value="新しい作品" autocomplete="off"></label><details id="ihCanvasSetup" class="ih-canvas-setup" open><summary hidden>キャンバス <span id="ihSizeSummary">512 × 384 px</span></summary><div id="ihSizes"></div>',
      '<div class="ih-custom"><div class="ih-dimensions"><label>幅 <input name="width" id="ihNewWidth" type="number" min="1" max="8192" step="1" required value="512" inputmode="decimal"></label><button type="button" aria-label="縦横を入れ替え" id="ihSwap">⇄</button><label>高さ <input name="height" id="ihNewHeight" type="number" min="1" max="8192" step="1" required value="384" inputmode="decimal"></label></div></div><div class="ih-background"><button type="button" id="ihWhite"><i></i>白</button><button type="button" id="ihTransparent"><i></i>透明</button><select hidden aria-label="背景" id="ihNewBackground"><option value="transparent">透明</option><option value="white">白い背景レイヤー</option></select><span id="ihPixelPreview" aria-live="polite"></span></div>',
      '<details id="ihAdvanced"><summary>詳細設定</summary><div class="ih-dimensions"><label>単位<select id="ihNewUnit"><option value="px">px（画素）</option><option value="mm">mm（ミリメートル）</option></select></label><label>解像度（DPI）<input id="ihNewDpi" type="number" min="1" max="2400" step="1" value="72" inputmode="numeric"></label></div><label class="ih-name-field"><input type="checkbox" id="ihNewEmptyLayers"> 空のレイヤー構成で始める</label></details><details><summary>作品情報（任意）</summary><label class="ih-name-field">作者<input id="ihNewAuthor" maxlength="160" autocomplete="off"></label><label class="ih-name-field">説明<textarea id="ihNewDescription" maxlength="2000" rows="2"></textarea></label></details><details><summary>テンプレート</summary><label>保存した設定<select id="ihTemplateSelect"><option value="">選択してください</option></select></label><label>新しいテンプレート名<input id="ihTemplateName" maxlength="80" placeholder="例：A4 300DPI"></label><div class="ih-dialog-actions"><button type="button" id="ihTemplateSave" class="ih-quiet-button">設定を保存</button><button type="button" id="ihTemplateDelete" class="ih-quiet-button">選択した設定を削除</button></div></details></details><p id="ihNewError" class="ih-dialog-error" role="status" aria-live="polite"></p></div>',
      '<div class="ih-dialog-actions"><button type="submit" id="ihNewCreate" class="ih-solid-button">作成</button></div>',
    '</form>',
  '</div></dialog>'
].join('');

type Screen='home'|'works'|'recovery'|'feature'|'settings'|'editor';
export function installHomeShell(app:HTMLElement,actions:HomeActions):HomeShell{
  const root=document.createElement('div');root.id='ihApp';root.className='ih-root';root.innerHTML=html;document.body.append(root);
  if(location.pathname.replace(/\/+$/,'').endsWith('/qa/home')){
    const checks=document.createElement('details');checks.className='ih-checks';checks.innerHTML='<summary>今回の確認</summary><ol><li>作品を作り、線を描いてホームへ戻る</li><li>マイ作品から開き、線とレイヤーが残っているか見る</li><li>別の作品も作り、二つの絵が混ざらないか見る</li><li>アプリを閉じて開き直し、前回の作品を続ける</li><li>作品の名前を変え、複製・削除を試す</li><li>用紙を動かす・拡大する・回す。白い枠だけが残らないか見る</li></ol>';root.querySelector('.ih-footer')!.after(checks);
  }
  // Show the dialog over the current screen, including when Home is hidden.
  const dialog=root.querySelector<HTMLDialogElement>('#ihNewDialog')!;
  document.body.append(dialog);
  const el=<T extends HTMLElement=HTMLElement>(id:string)=>
    (dialog.querySelector<T>('#'+id)??root.querySelector<T>('#'+id))!;
  let screen:Screen='home',featureIndex=0,recovery:readonly RecoverySummary[]=[],works:readonly WorkEntry[]=[],lastWorkId:string|null=null,workUrls=new Map<string,{revision:string|null;url:string}>();
  const searchText=new WeakMap<WorkEntry,string>();
  let workIndex=new Map<string,WorkEntry>();
  let folderList:string[]=[];
  const cards=new Map<string,HTMLElement>();
  const shown=new Map<string,WorkEntry>();
  let generation=0,requestId=0,complete=false,dirty=true;
  const previewPending=new Set<string>();
  const selectedWorkIds=new Set<string>();
  let visibleWorkIds:string[]=[],worksScroll=0;
  const refreshResume=()=>{
    if(screen!=='home')return;
    const last=lastWorkId?workIndex.get(lastWorkId):undefined;
    const candidate=recovery.find(r=>!last||(r.documentId===last.documentId&&r.writerEpochId!==last.writerEpochId&&r.updatedAt>last.updatedAt));
    el('ihContinue').hidden=!last&&!candidate;
    el('ihResumeLabel').textContent=candidate?'復元内容を確認':'続きを描く';
    el('ihResumeName').textContent=candidate?.title||last?.name||'前回の作業';
    const modified=candidate?.updatedAt??last?.updatedAt;
    const time=modified?new Date(modified).toLocaleString(uiLocale(),{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
    el('ihResumeTime').textContent=time+(last&&!candidate?' · '+last.width+'×'+last.height:'');
    const cover=el('ihCover');
    if(!last||candidate){cover.replaceChildren();return;}
    const cached=workUrls.get(last.documentId);
    if(cached?.revision===last.revisionId){
      if(cover.querySelector('img')?.src!==cached.url){
        const img=new Image();img.alt='';img.src=cached.url;cover.replaceChildren(img);
      }
    }else{cover.replaceChildren();void fetchVisiblePreview(last);}
  };
  const paintPreview=(button:HTMLButtonElement,work:WorkEntry)=>{
    const cached=workUrls.get(work.documentId);
    if(cached&&cached.revision===work.thumbnailRevision&&cached.revision===work.revisionId){
      const image=document.createElement('img');image.alt='';image.loading='lazy';image.src=cached.url;
      button.replaceChildren(image);return true;
    }
    button.textContent='プレビューを準備中';return false;
  };
  const fetchVisiblePreview=async(work:WorkEntry)=>{
    if(!work.thumbnailRevision||work.thumbnailRevision!==work.revisionId)return;
    const id=work.documentId,revision=work.thumbnailRevision,key=id+':'+revision;
    if(previewPending.has(key)||workUrls.get(id)?.revision===revision)return;
    previewPending.add(key);
    try{
      const blob=await actions.readThumbnail(id,revision);if(!blob)return;
      const card=cards.get(id);
      const current=workIndex.get(id);
      if(current?.revisionId!==revision||current.thumbnailRevision!==revision)return;
      const existing=workUrls.get(id);if(existing)URL.revokeObjectURL(existing.url);
      const url=URL.createObjectURL(blob);workUrls.set(id,{revision,url});
      if(id===lastWorkId)refreshResume();
      if(!card||card.dataset.workRevision!==revision||card.dataset.thumbnailRevision!==revision)return;
      const button=card.querySelector<HTMLButtonElement>('.ih-work-preview');if(!button)return;
      const img=document.createElement('img');img.alt='';img.loading='lazy';img.src=url;button.replaceChildren(img);
    }catch(error){console.warn('Preview read deferred:',error);}
    finally{previewPending.delete(key);}
  };
  const previewObserver=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
      const element=entry.target as HTMLElement,work=shown.get(element.dataset.workId!);
      if(work&&cards.get(work.documentId)===element)void fetchVisiblePreview(work);previewObserver?.unobserve(element);
    }
  },{rootMargin:'280px'});
  const setButton=(id:string,handler:()=>void)=>{el<HTMLButtonElement>(id).addEventListener('click',handler);};
  const notify=(message:string)=>{const notice=el('ihNotice');notice.textContent=message;notice.hidden=!message;};
  const navigate=(next:Screen,writeHistory=true)=>{
    if(next==='editor'&&!actions.hasDocument()){showNew();return;}
    if(screen==='works')worksScroll=root.scrollTop;
    if(next==='works'&&screen!=='works')root.scrollTop=0;
    if(next==='home'&&screen!=='home'&&screen!=='feature')chooseTrivia(featureIndex+1);
    if(next!=='works')root.querySelector<HTMLElement>('.ih-work-menu:popover-open')?.hidePopover();
    const stayOnHome=screen==='home'&&next==='home';
    screen=next;const inEditor=next==='editor';
    root.hidden=inEditor;app.inert=!inEditor;app.setAttribute('aria-hidden',String(!inEditor));
    // The same settings and handlers serve the home screen and the editor.
    const workspace=document.getElementById('workspaceBoxBody');
    const corners=document.getElementById('studioCornerSettings');
    const keys=document.querySelector<HTMLElement>('.c04-shortcut-settings');
    if(workspace){
      if(corners)(inEditor?workspace:el('ihCornerSettings')).append(corners);
      if(keys)(inEditor?workspace:el('ihShortcutSettings')).append(keys);
    }
    if(inEditor)requestAnimationFrame(()=>{if(screen==='editor')actions.onEditorVisible?.();});
    for(const section of root.querySelectorAll<HTMLElement>('[data-ih-screen]'))section.hidden=section.dataset.ihScreen!==next;
    const homeNav=next==='home',worksNav=next==='works';
    el('ihNavHome').classList.toggle('is-active',homeNav);el('ihNavWorks').classList.toggle('is-active',worksNav);
    el('ihNavSettings').classList.toggle('is-active',next==='settings');
    el('ihNavHome').setAttribute('aria-current',homeNav?'page':'false');el('ihNavWorks').setAttribute('aria-current',worksNav?'page':'false');
    if(next==='home')refreshResume();
    if(next==='works'){
      if(dirty||!complete)renderWorks();else {root.scrollTop=worksScroll;worksScroll=0;}
      void loadWorks();
    }else if(!complete){generation++;previewObserver?.disconnect();}
    if(!inEditor){notify('');el('ihMain').scrollTop=0;if(!worksNav)root.scrollTop=0;}
    if(dialog.open)dialog.close();
    const heading=inEditor?app.querySelector<HTMLElement>('#canvas'):root.querySelector<HTMLElement>('[data-ih-screen="'+next+'"] h1');if(heading&&!stayOnHome){heading.tabIndex=-1;heading.focus({preventScroll:true});}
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
  const chooseTrivia=(next:number)=>{
    featureIndex=(next+HOME_TRIVIA.length)%HOME_TRIVIA.length;const card=HOME_TRIVIA[featureIndex]!;
    el('ihFeatureCounter').textContent=String(featureIndex+1).padStart(2,'0')+' / '+String(HOME_TRIVIA.length).padStart(2,'0');
    el('ihFeatureTitle').textContent=card.title;el('ihFeatureSummary').textContent=card.summary;el('ihFeatureCategory').textContent=card.kicker;
    el('ihFeatureVisual').setAttribute('data-art',card.art);
  };
  const showFeature=()=>{const card=HOME_TRIVIA[featureIndex]!;
    el('ihTips').replaceChildren(...HOME_TRIVIA.map((tip,i)=>{
      const b=document.createElement('button');b.textContent=tip.kicker;
      b.setAttribute('aria-current',i===featureIndex?'page':'false');
      b.onclick=()=>{chooseTrivia(i);history.replaceState(history.state,'','#feature/'+tip.id);showFeature();};
      return b;
    }));
    el('ihDetailTitle').textContent=card.title;el('ihDetailSummary').textContent=card.summary;el('ihDetailCategory').textContent=card.kicker;
    el('ihDetailDescription').textContent=card.details;const steps=el<HTMLOListElement>('ihDetailSteps');steps.replaceChildren(...card.steps.map(step=>{const li=document.createElement('li');li.textContent=step;return li;}));navigate('feature');
  };
  const run=async(action:()=>Promise<unknown>,button?:HTMLButtonElement)=>{if(button){button.disabled=true;button.setAttribute('aria-busy','true');}try{await action();}catch(error){notify(error instanceof Error?error.message:String(error));}finally{if(button){button.disabled=false;button.removeAttribute('aria-busy');}}};
  const updateBatch=()=>{

    el('ihWorkGrid').classList.toggle('picking',selectedWorkIds.size>0);
    el('ihWorkBatch').hidden=selectedWorkIds.size===0;
    el('ihWorkSelectionCount').textContent=selectedWorkIds.size+'件';
    el<HTMLButtonElement>('ihWorkSelectAll').disabled=visibleWorkIds.length===0;
  };
  const renderWorks=()=>{
    const query=el<HTMLInputElement>('ihWorkSearch').value.trim().toLocaleLowerCase('ja-JP'),sort=el<HTMLSelectElement>('ihWorkSort').value;
    let folder=el<HTMLSelectElement>('ihWorkFolder').value;
    const favoriteOnly=el<HTMLSelectElement>('ihWorkFavorites').value==='only';
    const folderSelector=el<HTMLSelectElement>('ihWorkFolder');
    const folders=[...new Set(works.map(w=>w.catalogFolder??'').filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja-JP'));
    if(!folderSelector.options.length||folders.length!==folderList.length||folders.some((name,i)=>folderList[i]!==name)){
      folderSelector.replaceChildren(new Option('すべてのフォルダー',''),...folders.map(v=>new Option(v,v)));
      folderList=folders;
    }
    if(folders.includes(folder))folderSelector.value=folder;else folder='';
    const filtered=works.filter(work=>
      (!query||searchText.get(work)!.includes(query))&&
      (!folder||work.catalogFolder===folder)&&(!favoriteOnly||work.favorite)
    ).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'ja-JP'):
      sort==='created'?b.createdAt-a.createdAt:sort==='favorite'?(Number(!!b.favorite)-Number(!!a.favorite)||b.updatedAt-a.updatedAt):b.updatedAt-a.updatedAt);
    visibleWorkIds=filtered.map(work=>work.documentId);
    const visible=new Set(visibleWorkIds);
    for(const id of selectedWorkIds)if(!visible.has(id))selectedWorkIds.delete(id);
    updateBatch();
    root.querySelector('.ih-works-count')!.textContent=works.length+'作品';(root.querySelector('.ih-empty-works') as HTMLElement).hidden=works.length>0;
    el('ihWorkNoResults').hidden=works.length===0||filtered.length>0;
    previewObserver?.disconnect();
    const grid=el('ihWorkGrid'),ticket=++generation;
    grid.classList.toggle('ih-many',filtered.length>48);
    const format=new Intl.DateTimeFormat(uiLocale(),{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
    dirty=false;complete=false;
    const oldCards=new Map(cards),oldShown=new Map(shown);
    const scroll=worksScroll||root.scrollTop;
    cards.clear();shown.clear();grid.replaceChildren();
    grid.setAttribute('aria-busy','true');
    const makeCard=(work:WorkEntry)=>{
      const card=document.createElement('article');card.className='ih-work-card';card.dataset.workId=work.documentId;card.dataset.workRevision=work.revisionId;card.dataset.thumbnailRevision=work.thumbnailRevision??'';
      const open=document.createElement('button');open.type='button';open.className='ih-work-preview';open.setAttribute('aria-label',work.name+'を開く');
      paintPreview(open,work);
      open.onclick=()=>{
        if(selectedWorkIds.size){checkbox.click();return;}
        void run(async()=>{if(await actions.openWork(work.documentId)&&screen!=='editor')navigate('editor');},open);
      };
      const info=document.createElement('div');info.className='ih-work-info';
      const title=document.createElement('button');title.type='button';title.className='ih-work-title';title.dataset.userContent='';title.textContent=(work.favorite?'★ ':'')+work.name;title.setAttribute('aria-label',work.name+'を開く');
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
            await actions.updateWorkCatalog(work.documentId,{favorite:!work.favorite});await loadWorks();
          }],
          ['open','整理する',async()=>{
            const folder=await appPrompt('フォルダー名（空欄なら未分類）',work.catalogFolder??'');if(folder===null)return;
            const tags=await appPrompt('タグ（カンマで区切ってください）',(work.catalogTags??[]).join(', '));if(tags===null)return;
            await actions.updateWorkCatalog(work.documentId,{folder,tags:tags.split(/[,、，]+/)});await loadWorks();
          }],
          ['copy','複製',async()=>{await actions.duplicateWork(work.documentId);await loadWorks();}],
          ['trash','ゴミ箱へ移動',async()=>{await actions.deleteWork(work.documentId);await loadWorks();await loadTrash();}]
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
        updateBatch();
      };
      select.append(checkbox);details.append(meta);swipeDown(details,()=>{if(details.matches(':popover-open'))details.hidePopover();});
      info.append(title,menuToggle,details);card.append(select,open,info);return card;
    };
    // Render the opening rows first. Use tasks after the first paint, so a
    // background tab doesn't need hundreds of animation frames to finish.
    let at=0,restore:number|null=scroll||worksScroll;worksScroll=0;
    const append=()=>{
      if(ticket!==generation)return;
      const end=Math.min(at+(at?64:16),filtered.length),chunk=document.createDocumentFragment();
      for(;at<end;at++){
        const work=filtered[at]!,old=oldShown.get(work.documentId);
        const element=old&&sameCard(old,work)&&old.thumbnailRevision===work.thumbnailRevision
          ?oldCards.get(work.documentId)!:makeCard(work);
        element.querySelector('input')!.checked=selectedWorkIds.has(work.documentId);
        cards.set(work.documentId,element);shown.set(work.documentId,work);chunk.append(element);
        if(workUrls.get(work.documentId)?.revision===work.thumbnailRevision)continue;
        if(previewObserver)previewObserver.observe(element);else void fetchVisiblePreview(work);
      }
      grid.append(chunk);
      if(restore!==null){root.scrollTop=restore;if(root.scrollTop>=restore-1)restore=null;}
      if(at===filtered.length){complete=true;grid.removeAttribute('aria-busy');return;}
      if(at===16)requestAnimationFrame(()=>setTimeout(append,0));
      else setTimeout(append,0);
    };
    append();
  };
  const syncSelection=()=>{
    for(const [id,card] of cards)card.querySelector('input')!.checked=selectedWorkIds.has(id);
    updateBatch();
  };
  const selectedWorks=()=>works.filter(work=>selectedWorkIds.has(work.documentId));
  const batchAction=(id:string,action:()=>Promise<void>)=>{
    const button=el<HTMLButtonElement>(id);
    button.onclick=()=>void run(async()=>{
      const bar=el('ihWorkBatch');
      bar.inert=true;grid.inert=true;
      try{await action();}
      finally{bar.inert=false;grid.inert=false;await loadWorks();syncSelection();}
    },button);
  };
  el<HTMLButtonElement>('ihWorkSelectAll').onclick=()=>{
    for(const id of visibleWorkIds)selectedWorkIds.add(id);
    syncSelection();
  };
  el<HTMLButtonElement>('ihWorkClearSelected').onclick=()=>{
    selectedWorkIds.clear();syncSelection();
  };
  el<HTMLButtonElement>('ihWorkExportSelected').onclick=()=>actions.exportWorks(selectedWorks());
  batchAction('ihDuplicateSelected',async()=>{
    for(const work of selectedWorks()){
      await actions.duplicateWork(work.documentId,true);
      selectedWorkIds.delete(work.documentId);
    }
  });
  batchAction('ihWorkMoveSelected',async()=>{
    const selected=selectedWorks();if(!selected.length)return;
    const folder=await appPrompt(selected.length+'件の作品を移動するフォルダー名（空欄なら未分類）');
    if(folder===null)return;
    for(const work of selected){
      await actions.updateWorkCatalog(work.documentId,{folder},true);
      selectedWorkIds.delete(work.documentId);
    }
    notify(selected.length+'件のフォルダーを変更しました。');
  });
  batchAction('ihWorkFavoriteSelected',async()=>{
    const selected=selectedWorks();if(!selected.length)return;
    for(const work of selected){
      await actions.updateWorkCatalog(work.documentId,{favorite:true},true);
      selectedWorkIds.delete(work.documentId);
    }
    notify(selected.length+'件をお気に入りにしました。');
  });
  batchAction('ihWorkTrashSelected',async()=>{
    const selected=selectedWorks();if(!selected.length)return;
    for(const work of selected){
      await actions.deleteWork(work.documentId,true);
      selectedWorkIds.delete(work.documentId);
    }
    await loadTrash();
    notify(selected.length+'件をゴミ箱へ移動しました。');
  });
  // The worker returns fresh objects on every visit. Compare only data
  // consumed by filtering, sorting, commands, tooltips and thumbnails.
  const sameCard=(a:WorkEntry,b:WorkEntry)=>
    a.documentId===b.documentId&&a.revisionId===b.revisionId&&
    a.name===b.name&&a.width===b.width&&a.height===b.height&&a.createdAt===b.createdAt&&
    a.updatedAt===b.updatedAt&&a.favorite===b.favorite&&
    a.catalogFolder===b.catalogFolder&&JSON.stringify(a.catalogTags)===JSON.stringify(b.catalogTags);
  const setWorks=(values:readonly WorkEntry[],last:string|null)=>{
    const previous=works;
    workIndex=new Map(values.map(work=>[work.documentId,work]));
    for(const work of values)if(!searchText.has(work))searchText.set(work,
      [work.name,work.catalogFolder??'',...(work.catalogTags??[])].join(' ').toLocaleLowerCase('ja-JP'));
    for(const [id,cached] of workUrls)if(workIndex.get(id)?.revisionId!==cached.revision){
      URL.revokeObjectURL(cached.url);workUrls.delete(id);
    }
    works=values;lastWorkId=last;refreshResume();
    dirty ||= previous.length!==values.length||values.some((work,i)=>!sameCard(work,previous[i]!));
    // Thumbnail delivery should never replace a focused card or its open menu.
    if(!dirty){
      for(const [index,work] of values.entries()){
        if(work.thumbnailRevision===previous[index]!.thumbnailRevision)continue;
        if(!complete){dirty=true;break;}
        const id=work.documentId,card=cards.get(id);
        if(!card)continue;
        shown.set(id,work);card.dataset.thumbnailRevision=work.thumbnailRevision??'';
        const button=card.querySelector<HTMLButtonElement>('.ih-work-preview')!;
        if(!paintPreview(button,work)){
          if(previewObserver)previewObserver.observe(card);else void fetchVisiblePreview(work);
        }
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
    renderWorks();
  };
  const loadWorks=async()=>{
    const ticket=++requestId;
    el('ihWorksLoading').hidden=false;
    try{const value=await actions.listWorks();if(ticket===requestId)setWorks(value.works,value.lastWorkId);}
    catch(error){if(ticket===requestId)notify('作品一覧を読み込めませんでした。'+String(error));}
    finally{if(ticket===requestId)el('ihWorksLoading').hidden=true;}
  };
  async function loadTrash(){
    const grid=el('ihWorkTrashGrid');grid.textContent='ゴミ箱を確認しています。';
    try{
      const trashed=await actions.listTrashedWorks();
      grid.replaceChildren();
      if(!trashed.length){grid.textContent='ゴミ箱は空です。';return;}
      for(const work of trashed){
        const row=document.createElement('div');row.className='ih-work-trash-entry';
        const title=document.createElement('strong');title.dataset.userContent='';title.textContent=(work.favorite?'★ ':'')+work.name;
        const meta=document.createElement('small');
        meta.textContent=work.trashedAt?new Date(work.trashedAt).toLocaleString(uiLocale()):'';
        const restore=document.createElement('button');restore.type='button';restore.textContent='復元する';
        restore.onclick=()=>void run(async()=>{
          await actions.restoreWork(work.documentId);await loadTrash();await loadWorks();notify('作品を元に戻しました。');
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
          await actions.purgeWork(work.documentId);await loadTrash();await loadWorks();
          notify('作品を完全に削除しました。');
        },accept);
        row.append(title,meta,restore,purge,confirmation);grid.append(row);
      }
    }catch(error){grid.textContent='ゴミ箱を確認できませんでした。'+String(error);}
  }
  el('ihWorkTrash').addEventListener('toggle',()=>{
    if((el('ihWorkTrash') as HTMLDetailsElement).open)void loadTrash();
  });
  let searchFrame=0;
  el('ihWorkSearch').addEventListener('input',()=>{
    if(!searchFrame)searchFrame=requestAnimationFrame(()=>{
      searchFrame=0;
      if(screen==='works')renderWorks();else dirty=true;
    });
  });
  for(const id of ['ihWorkSort','ihWorkFolder','ihWorkFavorites'])el(id).addEventListener('change',renderWorks);
  const grid=el('ihWorkGrid');
  let columns=0;
  const currentColumns=()=>getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const scaleGrid=(count:number)=>{
    columns=Math.max(1,Math.min(Math.floor(grid.clientWidth/110)||1,count));
    grid.style.gridTemplateColumns='repeat('+columns+',minmax(0,1fr))';
    el('ihScale').textContent=columns+'列';
  };
  setButton('ihScale',()=>scaleGrid(currentColumns()<=1?Math.floor(grid.clientWidth/110):currentColumns()-1));
  el('ihScale').title='列数を変更';
  setButton('ihFilter',()=>{
    const filters=el('ihFilters');filters.hidden=!filters.hidden;
    el('ihFilter').setAttribute('aria-expanded',String(!filters.hidden));
  });
  new ResizeObserver(()=>{if(!grid.clientWidth)return;if(columns)scaleGrid(columns);else el('ihScale').textContent=currentColumns()+'列';}).observe(grid);
  let hold=0,originX=0,originY=0,pinch=0,base=0,suppress=false;
  const cancelHold=()=>clearTimeout(hold);
  grid.addEventListener('pointerdown',e=>{
    cancelHold();
    if(!e.isPrimary||e.button!==0)return;
    suppress=false;
    const card=(e.target as Element).closest<HTMLElement>('.ih-work-card');
    if(!card||!(e.target as Element).closest('.ih-work-preview,.ih-work-title'))return;
    originX=e.clientX;originY=e.clientY;
    hold=window.setTimeout(()=>{
      if(!card.isConnected||screen!=='works')return;
      suppress=true;const input=card.querySelector('input')!;
      if(!input.checked)input.click();
    },430);
  });
  grid.addEventListener('pointermove',e=>{if(Math.hypot(e.clientX-originX,e.clientY-originY)>9)cancelHold();});
  for(const name of ['pointercancel','pointerup','pointerleave'])grid.addEventListener(name,cancelHold);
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
  resetAccept.onclick=()=>void run(async()=>{await actions.resetWorks();resetConfirm.hidden=true;recovery=[];setWorks([],null);await loadWorks();notify('マイ作品を初期化しました。');},resetAccept);
  const rename=document.createElement('dialog');rename.className='ih-new-dialog';rename.setAttribute('aria-label','作品名を変更');rename.innerHTML='<form class="ih-dialog-content"><h2>作品名を変更</h2><label class="ih-name-field">作品名<input name="title" maxlength="120" required></label><p role="status"></p><div class="ih-dialog-actions"><button type="button" class="ih-quiet-button">キャンセル</button><button type="submit" class="ih-solid-button">変更する</button></div></form>';root.append(rename);
  let renamedWork:WorkEntry|null=null;
  const showRename=(work:WorkEntry)=>{renamedWork=work;rename.querySelector<HTMLInputElement>('input')!.value=work.name;rename.querySelector('p')!.textContent='';rename.showModal();rename.querySelector<HTMLInputElement>('input')!.focus();};
  rename.querySelector<HTMLButtonElement>('button[type=button]')!.onclick=()=>rename.close();
  rename.querySelector('form')!.onsubmit=event=>{event.preventDefault();if(!renamedWork)return;const work=renamedWork,button=rename.querySelector<HTMLButtonElement>('button[type=submit]')!;void run(async()=>{try{await actions.renameWork(work.documentId,rename.querySelector<HTMLInputElement>('input')!.value);rename.close();await loadWorks();}catch(error){rename.querySelector('p')!.textContent=error instanceof Error?error.message:String(error);}},button);};
  const recoveryPreviewUrls=new Set<string>();
  const showRecovery=(continueLast=false)=>{void run(async()=>{
    const last=works.find(x=>x.documentId===lastWorkId);
    const newer=last?recovery.filter(x=>x.documentId===last.documentId&&x.writerEpochId!==last.writerEpochId&&x.updatedAt>last.updatedAt):recovery;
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
      status.textContent=date+' · 記録 '+item.protectedThrough+'件。プレビューで復元内容を確認できます。';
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
            image.src=url;image.alt=title.textContent+'の復元プレビュー';image.className='ih-recovery-preview';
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
    recovery=candidates.filter(x=>{try{return BigInt(x.protectedThrough)>0n;}catch{return false;}});
    refreshResume();if(screen==='recovery')showRecovery();
  };
  const showHome=async()=>{
    const leavingEditor=screen==='editor';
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
  const colorSettings=document.getElementById('workspaceColorSettings');
  if(colorSettings)el('ihColorSettings').append(colorSettings);
  setButton('ihWorksStart',()=>showNew());setButton('ihSettingsEditor',()=>actions.hasDocument()?navigate('editor'):showNew());
  setButton('ihFeaturePrev',()=>chooseTrivia(featureIndex-1));setButton('ihFeatureNext',()=>chooseTrivia(featureIndex+1));
  setButton('ihFeatureVisual',showFeature);setButton('ihFeatureMore',showFeature);
  setButton('ihDetailEditor',()=>actions.hasDocument()?navigate('editor'):showNew());
  setButton('ihNewClose',()=>dialog.close());
  const createButton=el<HTMLButtonElement>('ihNewCreate');
  const closeButtons=[el<HTMLButtonElement>('ihNewClose')];
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.addEventListener('cancel',event=>{if(createButton.disabled)event.preventDefault();});
  setButton('ihSelectFile',actions.openFile);
  dialog.oncancel=e=>{if(createButton.disabled)e.preventDefault();};
  const swipeDown=(handle:HTMLElement,close:()=>void)=>{
    let y=0;
    handle.addEventListener('touchstart',e=>{y=e.touches[0]!.clientY;},{passive:true});
    handle.addEventListener('touchend',e=>{
      if(innerWidth<=640&&e.changedTouches[0]!.clientY-y>56)close();
    },{passive:true});
  };
  swipeDown(dialog.querySelector('.ih-dialog-head')!,()=>{if(!createButton.disabled)dialog.close();});
  swipeDown(rename.querySelector('h2')??rename,()=>rename.close());
  let draftTimer:ReturnType<typeof setTimeout>|null=null;
  let currentUnit:DocumentUnit='px';
  const templateStore=(()=>{try{return localStorage;}catch{return null;}})();
  const templatePicker=el<HTMLSelectElement>('ihTemplateSelect');
  let templateContent:TemplateContent|undefined;
  const refillTemplates=(selected='')=>{
    templatePicker.replaceChildren(new Option('選択してください',''),...listCreationTemplates(templateStore).map(x=>new Option(x.name,x.name)));
    templatePicker.value=selected;
    renderSizes();
  };
  const size=()=>resolveDocumentDimensions(
    Number(el<HTMLInputElement>('ihNewWidth').value),
    Number(el<HTMLInputElement>('ihNewHeight').value),
    currentUnit,Number(el<HTMLInputElement>('ihNewDpi').value));
  const background=()=>el<HTMLSelectElement>('ihNewBackground').value as 'transparent'|'white';
  const author=()=>el<HTMLInputElement>('ihNewAuthor').value.trim();
  const description=()=>el<HTMLTextAreaElement>('ihNewDescription').value.trim();
  const sizePreview=()=>{
    try{
      const d=size(),scale=d.dpi/25.4;
      const rounded=currentUnit==='mm'&&[
        [el<HTMLInputElement>('ihNewWidth').valueAsNumber,d.width],
        [el<HTMLInputElement>('ihNewHeight').valueAsNumber,d.height],
      ].some(([mm,px])=>Math.abs(mm!*scale-px!)>.0001);
      for(const swatch of dialog.querySelectorAll<HTMLElement>('.ih-background i'))drawShape(swatch,d.width,d.height,32);
      el('ihSizeSummary').textContent=d.width+' × '+d.height+' px';
      let divisor=d.width,remainder=d.height;
      while(remainder){[divisor,remainder]=[remainder,divisor%remainder];}
      el('ihPixelPreview').textContent=currentUnit+' · '+d.dpi+' DPI · '+
        d.width/divisor+' : '+d.height/divisor+(rounded?'（端数は最も近い画素に丸めます）':'');
      return d;
    }
    catch(error){el('ihSizeSummary').textContent='サイズを確認';el('ihPixelPreview').textContent=error instanceof Error?error.message:String(error);return null;}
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
  const drawShape=(node:HTMLElement,w:number,h:number,max:number)=>{
    const scale=max/Math.max(w,h);
    node.style.width=Math.max(1,w*scale)+'px';node.style.height=Math.max(1,h*scale)+'px';
  };
  const renderSizes=()=>{
    const host=el('ihSizes');host.replaceChildren();
    const group=(label:string)=>{
      const line=document.createElement('div');line.className='ih-size-presets';
      const heading=document.createElement('small');heading.textContent=label;host.append(heading,line);
      return (name:string,w:number,h:number,apply:()=>void)=>{
        const b=document.createElement('button');b.type='button';b.dataset.ihPreset=w+'x'+h;
        const frame=document.createElement('span'),shape=document.createElement('i'),size=document.createElement('small');
        drawShape(shape,w,h,32);frame.append(shape);size.textContent=w+' × '+h;
        b.title=name;b.append(frame,name,size);b.onclick=()=>{apply();refreshPresetSelection();};line.append(b);
        return b;
      };
    };
    const recent=recentSizes(),saved=listCreationTemplates(templateStore);
    if(recent.length){
      const add=group('最近使ったサイズ');
      for(const d of recent)add(d.dpi+' DPI',d.width,d.height,()=>{
        setUnit('px');dpiInput.value=String(lastValidDpi=d.dpi);setFromPixels(d.width,d.height);
      });
    }
    if(saved.length){
      const add=group('保存済み');
      for(const t of saved)add(t.name,t.width,t.height,()=>{
        templatePicker.value=t.name;templatePicker.dispatchEvent(new Event('change'));
      });
    }
    const add=group('定番');
    for(const [name,w,h] of [['標準',512,384],['正方形',2048,2048],['縦長',1080,1920],['フルHD',1920,1080],['高解像度',2048,1536],['正方形 大',4000,4000]] as const)
      add(name,w,h,()=>{setUnit('px');setFromPixels(w,h);});
    add('A4 · 300 DPI',2480,3508,()=>{
      setUnit('mm');dpiInput.value=String(lastValidDpi=300);
      el<HTMLInputElement>('ihNewWidth').value='210';el<HTMLInputElement>('ihNewHeight').value='297';
    }).id='ihA4Preset';
  };
  setButton('ihSwap',()=>{
    const w=el<HTMLInputElement>('ihNewWidth'),h=el<HTMLInputElement>('ihNewHeight');
    [w.value,h.value]=[h.value,w.value];refreshPresetSelection();
  });
  const refreshPresetSelection=()=>{
    const d=sizePreview();
    for(const preset of dialog.querySelectorAll<HTMLButtonElement>('[data-ih-preset]')){
      const [w,h]=preset.dataset.ihPreset!.split('x').map(Number);
      preset.setAttribute('aria-pressed',String(d!==null&&d.width===w&&d.height===h));
    }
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
      refillTemplates(name);el('ihNewError').textContent='この端末に設定を保存しました。';
    }catch(error){el('ihNewError').textContent=error instanceof Error?error.message:String(error);}
  };
  el<HTMLButtonElement>('ihTemplateDelete').onclick=()=>{
    if(!templatePicker.value)return;
    try{removeCreationTemplate(templateStore,templatePicker.value);templateContent=undefined;refillTemplates();el('ihNewError').textContent='設定を削除しました。';}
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
  refillTemplates();refreshEmptyLayers();
  el<HTMLFormElement>('ihBlankForm').addEventListener('invalid',event=>{
    if(!(event.target instanceof HTMLElement))return;
    const setup=event.target.closest<HTMLDetailsElement>('#ihCanvasSetup');
    if(setup)setup.open=true;
  },true);
  el<HTMLFormElement>('ihBlankForm').addEventListener('submit',event=>{event.preventDefault();void(async()=>{
    if(createButton.disabled)return;
    const submittedAt=performance.now();
    const d=sizePreview();if(!d){el<HTMLDetailsElement>('ihCanvasSetup').open=true;el('ihNewError').textContent='サイズと解像度を確認してください。';return;}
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
          templateStore?.setItem(recentKey,JSON.stringify([d,...recent].slice(0,4)));}catch{}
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
  el('ihFeatureVisual').addEventListener('touchend',event=>{if(swipeStart===null)return;const delta=(event.changedTouches[0]?.clientX??swipeStart)-swipeStart;swipeStart=null;if(Math.abs(delta)>48){chooseTrivia(featureIndex+(delta<0?1:-1));event.preventDefault();}},{passive:false});
  addEventListener('popstate',()=>{void(async()=>{
    if(screen==='editor')void actions.prepareHome().catch(error=>notify('作品情報を更新できませんでした。'+String(error)));
    const value=location.hash.replace(/^#/,'');
    if(value.startsWith('feature/')){const index=HOME_TRIVIA.findIndex(x=>x.id===value.slice(8));if(index>=0){chooseTrivia(index);showFeature();return;}}
    if(value==='works'||value==='recovery'||value==='settings')navigate(value,false);
    else if(value==='editor'&&actions.hasDocument())navigate('editor',false);
    else navigate('home',false);
  })();});
  chooseTrivia(0);setRecoveryCandidates([]);
  // The old milestone QA pages do not install this shell; normal startup is Home.
  const initial=location.hash.replace(/^#/,'');
  navigate(initial==='works'||initial==='settings'||initial==='recovery'?initial:'home',location.hash!==('#'+(initial==='works'||initial==='settings'||initial==='recovery'?initial:'home')));
  installLanguageSettings(el('ihLanguageSettings'),renderWorks);
  return {showHome,showEditor:()=>navigate('editor'),showNew,showRecovery,setRecoveryCandidates,setWorks,notify};
}

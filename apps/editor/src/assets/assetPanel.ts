import {measureRows,sequence} from '../ui/flowMotion';
import {motion,playMotion} from '../ui/motion';
import {removeAfterExit} from '../ui/surfaceMotion';
import {icon,type IconName} from '../ui/icons';
import {installBrushAssetPicker,thumbnailObserver,thumbnail} from './imageChoices';
import {appConfirm} from '../ui/appDialogs';
/** C05 personal asset library, independent of artwork layers. */
import {ASSET_KINDS,ASSET_LABELS,type AssetInfo,type AssetEntry,type AssetKind,listAssets,getAsset,addAsset,
  updateAsset,removeAsset,restoreAsset,markAssetUsed,duplicateAsset,createAssetVersion} from './library';
import {exportAssetPack,readAssetPack,previewAssetPack,importAssetPack} from './packs';
import {boardsUsingAsset} from './referenceBoardStore';
import {ensureFont} from '../artwork/fonts';
import {materialUseRoute,materialUseLabel} from './materialUseRouting';
import {
  type ImportRecovery,initialImportRecovery,updateImportRecovery,
  readImportRecovery,writeImportRecovery,clearImportRecovery
} from './assetImportRecovery';

type PanelOptions=Readonly<{
  openReference:(assetId:string)=>Promise<void>;
  flushReferences:()=>Promise<void>;
  placeImage:(file:File)=>Promise<void>;
  applyEditable:(asset:AssetEntry)=>Promise<void>;
  applyBrushMaterial:(asset:AssetEntry)=>Promise<void>;
  importMacro:(text:string)=>Promise<number>;
  importWorkspace:(text:string)=>Promise<number>;
}>;
function button(text:string,handler:()=>void,css=''){
  const b=document.createElement('button');b.type='button';b.textContent=text;b.className=css;b.onclick=handler;return b;
}
const saveBlob=(name:string,file:Blob)=>{
  const url=URL.createObjectURL(file),a=document.createElement('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
};
export function installAssetPanel(opts:PanelOptions){
  const host=document.getElementById('assetsBoxBody');
  if(!host)return {refresh:async()=>{}};
  host.replaceChildren();
  const root=document.createElement('section');root.className='c05-asset-panel';
  const title=document.createElement('h4');title.textContent='素材庫';
  const lead=document.createElement('p');
  lead.textContent='手元の素材を種類ごとに整理します。作品から独立して保存します。';
  const query=document.createElement('input');query.type='search';query.placeholder='素材名・フォルダー・タグで検索';
  query.setAttribute('aria-label','素材を検索');
  const kind=document.createElement('select');kind.setAttribute('aria-label','素材の種類');
  kind.add(new Option('すべての素材','all'));
  for(const type of ASSET_KINDS)kind.add(new Option(ASSET_LABELS[type],type));
  const filter=document.createElement('select');filter.setAttribute('aria-label','素材の絞り込み');
  for(const [value,label] of [['normal','保存した素材'],['favorites','お気に入り'],['hidden','非表示'],['trash','ゴミ箱'],['recent','最近使った']] as const)
    filter.add(new Option(label,value));
  const labelled=(label:string,control:HTMLElement)=>{
    const field=document.createElement('label');
    field.append(label,control);
    return field;
  };
  const search=document.createElement('div');search.className='c05-asset-search';
  search.append(query,labelled('素材の種類',kind),labelled('絞り込み',filter));
  const importFile=document.createElement('input');importFile.type='file';importFile.hidden=true;importFile.multiple=true;
  const packFile=document.createElement('input');packFile.type='file';packFile.accept='application/json,.json';packFile.hidden=true;
  const importKind=document.createElement('select');importKind.setAttribute('aria-label','取り込む素材の種類');
  for(const type of ASSET_KINDS)importKind.add(new Option(ASSET_LABELS[type],type));
  const kinds:Record<AssetKind,IconName>={brush:'brush',tip:'presets',paper:'document',texture:'gradient',pattern:'shape',
    gradient:'gradient',palette:'color',macro:'automation',workspace:'workspace',reference:'reference',shape:'shape',font:'rename'};
  const addChoices=document.createElement('div');addChoices.className='asset-add-choices';addChoices.hidden=true;
  const add=button('',()=>{
    const reflow=measureRows(root);
    addChoices.hidden=!addChoices.hidden;add.ariaExpanded=String(!addChoices.hidden);
    const plus=add.querySelector('svg');
    if(plus)playMotion(plus,'asset-toggle',[{rotate:'0deg'},{rotate:addChoices.hidden?'-45deg':'45deg',offset:.52},{rotate:addChoices.hidden?'-90deg':'90deg'}],
      {duration:motion.enter,easing:motion.settle});
    if(!addChoices.hidden)sequence(addChoices,'button','x');
    reflow?.();
  },'asset-add');
  add.innerHTML=icon('plus');add.append('素材を追加');add.ariaExpanded='false';
  importKind.hidden=true;
  for(const type of ASSET_KINDS){
    const option=button('',()=>{
      if(busy)return;
      importKind.value=type;syncImportAccept();importFile.click();
    });
    option.innerHTML=icon(kinds[type]);option.append(ASSET_LABELS[type]);
    option.dataset.importKind=type;addChoices.append(option);
  }
  installBrushAssetPicker();
  const importPack=button('素材セットを読み込む',()=>packFile.click());
  const exportPack=button('表示中をまとめて書き出す',()=>void doExport());
  const retryButton=button('保存した続きから再開',()=>void run(resumePendingImport));
  retryButton.hidden=true;
  const discardButton=button('再開記録を破棄',()=>void run(async()=>{
    if(!recovery)return;
    if(!await appConfirm('読み込みの再開情報を削除しますか？ すでに素材庫に入った素材はそのまま残ります。'))return;
    await clearImportRecovery();
    recovery=null;refreshRecoveryControls();
    status.textContent='再開記録を破棄しました。保存済みの素材は削除していません。';
  }));
  discardButton.hidden=true;
  const actions=document.createElement('div');actions.className='c05-asset-actions';
  const packs=document.createElement('details'),packTitle=document.createElement('summary');
  packTitle.textContent='素材セットの読み込み・書き出し';packs.className='fine-controls';
  actions.append(importPack,exportPack);packs.append(packTitle,actions);
  const resume=document.createElement('div');resume.className='c05-asset-actions';resume.append(retryButton,discardButton);
  const results=document.createElement('div');results.className='c05-asset-results';
  const count=document.createElement('small'),status=document.createElement('output');status.setAttribute('role','status');
  const failedBox=document.createElement('details'),failedTitle=document.createElement('summary'),failedList=document.createElement('pre');
  failedTitle.textContent='読み込めなかった素材の詳細';
  failedBox.append(failedTitle,failedList);failedBox.hidden=true;
  const info=document.createElement('small');info.textContent='削除はゴミ箱へ移動します。資料やブラシの実際の適用先は種類ごとに確認します。';
  let addedIds=new Set<string>(),showAdded=false,selectedAsset:string|null=null;
  const viewAdded=button('追加した素材を見る',()=>{showAdded=true;render();restoreFilters.hidden=false;results.querySelector<HTMLElement>('[data-round3-new]')?.scrollIntoView({block:'nearest'});});
  const restoreFilters=button('元の絞り込みに戻す',()=>{showAdded=false;restoreFilters.hidden=true;render();});
  viewAdded.hidden=restoreFilters.hidden=true;
  const importNotice=document.createElement('div');importNotice.className='c05-asset-actions';importNotice.append(viewAdded,restoreFilters);
  root.append(title,lead,search,add,addChoices,resume,status,importNotice,count,results,packs,info,failedBox,importFile,importKind,packFile);host.append(root);
  function importedAssets(ids:readonly string[]){
    if(!ids.length)return;
    addedIds=new Set(ids);viewAdded.hidden=false;showAdded=false;restoreFilters.hidden=true;
  }
  let all:AssetInfo[]=[],visible:AssetInfo[]=[],busy=false,displayLimit=200;
  let recovery:ImportRecovery|null=null;
  let recoveryBoot:Promise<ImportRecovery|null>|null=null;
  const error=(e:unknown)=>status.textContent=e instanceof Error?e.message:String(e);
  const run=async(action:()=>Promise<void>)=>{
    if(busy)return;
    busy=true;add.disabled=importPack.disabled=exportPack.disabled=retryButton.disabled=discardButton.disabled=true;
    try{await action();}catch(e){error(e);}
    finally{busy=false;add.disabled=importPack.disabled=exportPack.disabled=retryButton.disabled=discardButton.disabled=false;}
  };
  let readVersion=0;
  async function refresh(){
    const version=++readVersion;
    try{
      const entries=await listAssets(true);
      if(version===readVersion){all=entries;render();}
    }catch(e){if(version===readVersion)error(e);}
  }
  // The reference board also adds materials. Reopen with an up-to-date index.
  const tab=document.getElementById('workspaceAssets');
  if(tab){
    let open=tab.ariaPressed==='true';
    new MutationObserver(()=>{
      const active=tab.ariaPressed==='true';
      if(active&&!open)void refresh();
      open=active;
    }).observe(tab,{attributes:true,attributeFilter:['aria-pressed']});
  }
  const sort=(a:AssetInfo,b:AssetInfo)=>b.updatedAt-a.updatedAt;
  const thumbnails=thumbnailObserver();
  function render(){
    const q=query.value.trim().toLocaleLowerCase('ja-JP');
    visible=all.filter(a=>{
      if(showAdded)return addedIds.has(a.id)&&!a.deleted;
      if(kind.value!=='all'&&a.kind!==kind.value)return false;
      if(filter.value==='trash'){
        if(!a.deleted)return false;
      }else{
        if(a.deleted)return false;
        if(filter.value==='favorites'&&!a.favorite)return false;
        if(filter.value==='hidden'&&!a.hidden)return false;
        if(filter.value==='normal'&&a.hidden)return false;
      }
      const haystack=[a.name,a.kind,a.folder,a.tags.join(' '),a.notes].join(' ').toLocaleLowerCase('ja-JP');
      return !q||haystack.includes(q);
    }).sort(filter.value==='recent'?(a,b)=>(b.lastUsedAt??0)-(a.lastUsedAt??0):sort);
    const previousScroll=results.scrollTop;
    if(selectedAsset&&!visible.some(item=>item.id===selectedAsset))selectedAsset=null;
    const reflow=measureRows(results);
    thumbnails.disconnect();results.replaceChildren();
    count.textContent=visible.length+'件 / '+all.length+'件（ゴミ箱を含む）';
    if(!visible.length){
      const empty=document.createElement('p');
      empty.textContent=all.length?'この条件に合う素材はありません。絞り込みを変えてください。':'素材はまだありません。画像や素材ファイルを追加できます。';
      results.append(empty);reflow?.();return;
    }
    for(const item of visible.slice(0,showAdded?visible.length:displayLimit)){
      const card=document.createElement('article');card.className='c05-asset-entry';card.dataset.flowId=item.id;
      const head=document.createElement('div');head.className='c05-asset-entry-head';
      const h=button(item.name,()=>{
        selectedAsset=selectedAsset===item.id?null:item.id;
        render();
        [...results.querySelectorAll<HTMLButtonElement>('[data-asset-card]')]
          .find(control=>control.dataset.assetCard===item.id)?.focus({preventScroll:true});
      },'c05-asset-name');
      h.dataset.assetCard=item.id;h.dataset.userContent='';
      h.setAttribute('aria-pressed',String(selectedAsset===item.id));
      if(addedIds.has(item.id)){card.dataset.round3New='true';h.textContent+='（新しく追加）';}
      const meta=document.createElement('small');
      meta.textContent=[ASSET_LABELS[item.kind],item.folder,item.tags.join(' / '),
        '第'+item.version+'版',item.parentId?'旧版あり':'',
        Math.round(item.bytes/1024)+'KB',item.license?'利用条件あり':''].filter(Boolean).join(' · ');
      if(item.mime.startsWith('image/'))head.append(thumbnail(thumbnails,item.id));
      const row=document.createElement('div');row.className='c05-asset-title';
      row.append(h);
      if(!item.deleted){
        const star=button(item.favorite?'★':'☆',()=>void run(async()=>{
          const index=visible.findIndex(entry=>entry.id===item.id);
          await updateAsset(item.id,{favorite:!item.favorite});
          const restore=document.activeElement===star;
          await refresh();
          status.textContent='「'+item.name+'」をお気に入り'+(item.favorite?'から外しました。':'に追加しました。');
          if(!restore||document.activeElement!==document.body)return;
          const stars=[...results.querySelectorAll<HTMLButtonElement>('[data-favorite-id]')];
          const focus=stars.find(entry=>entry.dataset.favoriteId===item.id)??stars[index]??stars.at(-1)
            ??filter.parentElement?.querySelector<HTMLButtonElement>('.workspace-choice')??filter;
          focus.focus();
        }),'c05-favorite');
        star.dataset.favoriteId=item.id;
        star.setAttribute('aria-label',item.name+'のお気に入り');
        star.setAttribute('aria-pressed',String(item.favorite));
        star.title=item.favorite?'お気に入り解除':'お気に入りに追加';
        row.append(star);
      }
      head.append(row);
      if(selectedAsset===item.id)head.append(meta);
      const useRoute=materialUseRoute(item);
      if(selectedAsset===item.id&&(useRoute==='brush-tip'||useRoute==='brush-texture')){
        const hint=document.createElement('small');
        hint.textContent=useRoute==='brush-tip'?
          '透明部分のある画像は形を、白背景の画像は暗い部分を筆先に使います。現在のブラシを複製して保存します。':
          '画像の明暗を繰り返す紙質として使います。現在の質感を置き換えたブラシを複製して保存します。';
        head.append(hint);
      }else if(selectedAsset===item.id&&!useRoute&&!['brush','palette','reference','font'].includes(item.kind)){
        const hint=document.createElement('small');
        hint.textContent='保管・整理・書き出しに対応。現在の形式を制作へ直接適用する機能はありません。';
        head.append(hint);
      }
      const controls=document.createElement('div');controls.className='c05-asset-entry-actions';
      const management=document.createElement('details');
      const managementTitle=document.createElement('summary');managementTitle.textContent='素材の管理';
      const managementActions=document.createElement('div');managementActions.className='c05-asset-entry-actions';
      management.append(managementTitle,managementActions);
      const edit=button('整理',()=>void run(async()=>editMetadata(item)));
      if(item.deleted){
        controls.append(button('ゴミ箱から戻す',()=>void run(async()=>{
          await restoreAsset(item.id);status.textContent='素材を元に戻しました。';await refresh();
        })));
      }else{
        managementActions.append(edit);
        managementActions.append(button('複製',()=>void run(async()=>{
          const copy=await duplicateAsset(item.id);status.textContent='「'+copy.name+'」を複製しました。';await refresh();
        })));
        managementActions.append(button('新版を保存',()=>chooseNewVersion(item)));
        managementActions.append(button(item.hidden?'再表示':'非表示',()=>void run(async()=>{
          await updateAsset(item.id,{hidden:!item.hidden});await refresh();
        })));
        if(item.mime.startsWith('image/'))controls.append(button('プレビュー',()=>void run(async()=>previewAsset(item.id))));
        if(item.kind==='reference')controls.append(button('参考資料として開く',()=>void run(async()=>{
          await opts.openReference(item.id);await markAssetUsed(item.id);await refresh();
        })));
        if(item.kind==='brush'||item.kind==='palette')controls.append(button(
          item.kind==='brush'?'ブラシに読み込む':'色セットに読み込む',()=>void run(async()=>{
          await useAsset(item);await markAssetUsed(item.id);await refresh();
        })));
        if(item.kind==='font')controls.append(button('文字に使う準備',()=>void run(async()=>{
          // Reuse the existing font asset: importing a duplicate here would
          // break the identity already referenced by editable text layers.
          await ensureFont(item.id);
          await markAssetUsed(item.id);
          status.textContent='フォントを使用できるようにしました。「文字」の設定から選べます。';
          await refresh();
        })));
        if(useRoute)controls.append(button(materialUseLabel(useRoute),()=>void run(async()=>{
          const entry=await getAsset(item.id);
          if(!entry||entry.deleted)throw Error('素材が見つからないため適用できません。');
          if(useRoute==='image-layer'){
            await opts.placeImage(new File([entry.data],entry.name,{type:entry.mime}));
            status.textContent='画像を新しいレイヤーに配置しました。';
          }else if(useRoute==='editable-artwork'){
            await opts.applyEditable(entry);
            status.textContent='編集できる図形・グラデーションを新しいレイヤーに追加しました。';
          }else if(useRoute==='brush-tip'||useRoute==='brush-texture'){
            await opts.applyBrushMaterial(entry);
            status.textContent='素材を使う自作ブラシを保存して選択しました。';
          }else{
            const text=await entry.data.text();
            const imported=await (useRoute==='macro'?opts.importMacro(text):opts.importWorkspace(text));
            status.textContent=imported?imported+'件の設定を読み込みました。':'読み込みはキャンセルされました。';
          }
          await markAssetUsed(entry.id);await refresh();
        })));
        managementActions.append(button('ファイルを出す',()=>void run(async()=>{
          const saved=await getAsset(item.id);if(!saved)throw Error('素材がありません。');
          saveBlob(saved.name,saved.data);await markAssetUsed(item.id);
        })));
        managementActions.append(button('ゴミ箱へ',()=>void run(async()=>{
          if(item.kind==='reference'){
            // Protect references queued moments ago and references in other works.
            // A failed scan also blocks removal rather than assuming no users.
            await opts.flushReferences();
            const usedBy=await boardsUsingAsset(item.id);
            if(usedBy.length){
              status.textContent='この参考画像は'+usedBy.length+
                '件の作品で使用中です。先に各作品の参考資料から外してください。素材は削除していません。';
              return;
            }
          }
          const descendants=all.filter(other=>other.parentId===item.id&&!other.deleted).length;
          const warning=descendants?'この素材を旧版として参照する新版が'+descendants+'件あります。\n':'';
          if(!await appConfirm('「'+item.name+'」をゴミ箱へ移しますか？\n'+warning+
            '作品や参考資料で使用中の可能性は確認できません。\n'+
            'ゴミ箱へ移しても素材の中身は消さず、後から復元できます。'))return;
          await removeAsset(item.id);status.textContent='素材をゴミ箱へ移しました。';await refresh();
        })));
      }
      card.append(head,controls);
      if(!item.deleted&&selectedAsset===item.id)card.append(management);
      results.append(card);
    }
    if(!showAdded&&visible.length>displayLimit){
      results.append(button('さらに'+Math.min(200,visible.length-displayLimit)+'件表示',()=>{
        displayLimit+=200;render();
      }));
    }
    results.scrollTop=previousScroll;reflow?.();
  }
  async function editMetadata(item:AssetInfo){
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const dialog=document.createElement('dialog');dialog.className='illustro-app-dialog';
    dialog.setAttribute('aria-label','素材の整理');
    dialog.addEventListener('keydown',event=>event.stopPropagation());
    const form=document.createElement('form');form.className='illustro-app-dialog-content';
    form.style.cssText='max-height:80dvh;overflow:auto';
    const heading=document.createElement('h2');heading.textContent='素材の整理';form.append(heading);
    const field=(label:string,value:string,maxLength:number,multiline=false)=>{
      const wrap=document.createElement('label');wrap.textContent=label;
      wrap.style.cssText='display:grid;gap:4px;min-width:0';
      const input=multiline?document.createElement('textarea'):document.createElement('input');
      input.value=value;input.maxLength=maxLength;input.style.cssText='width:100%;box-sizing:border-box';
      wrap.append(input);form.append(wrap);return input;
    };
    const name=field('素材名',item.name,100),folder=field('フォルダー',item.folder,100);
    const tags=field('タグ（カンマ区切り）',item.tags.join(', '),560);
    const license=field('利用条件',item.license,200),origin=field('出典・作成元',item.origin,600,true);
    const notes=field('メモ',item.notes,1200,true);
    name.required=true;
    const message=document.createElement('output');message.setAttribute('role','alert');
    const buttons=document.createElement('div');buttons.className='illustro-app-dialog-actions';
    const save=document.createElement('button');save.type='submit';save.textContent='保存';save.className='illustro-app-dialog-primary';
    const cancel=button('キャンセル',()=>dialog.close());buttons.append(cancel,save);form.append(message,buttons);dialog.append(form);
    await new Promise<void>((resolve,reject)=>{
      let saving=false;
      dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
      dialog.addEventListener('close',()=>{removeAfterExit(dialog);if(previous?.isConnected)previous.focus({preventScroll:true});resolve();},{once:true});
      form.onsubmit=async event=>{
        event.preventDefault();if(saving)return;
        if(!name.value.trim()){message.textContent='素材名は空にできません。';name.focus();return;}
        saving=true;save.disabled=cancel.disabled=true;
        try{
          await updateAsset(item.id,{name:name.value,folder:folder.value,tags:tags.value.split(/[,、，]+/),license:license.value,origin:origin.value,notes:notes.value});
          status.textContent='素材の情報を更新しました。';await refresh();dialog.close();
        }catch(e){message.textContent=e instanceof Error?e.message:String(e);}
        finally{saving=false;save.disabled=cancel.disabled=false;}
      };
      document.body.append(dialog);
      try{dialog.showModal();name.focus();}catch(e){dialog.remove();reject(e);}
    });
  }
  async function useAsset(item:AssetInfo){
    const targetId=item.kind==='brush'?'brushImportFile':'colorPaletteFile';
    const target=document.getElementById(targetId) as HTMLInputElement|null;
    if(!target)throw Error('この素材を使用する機能がまだ開かれていません。');
    const entry=await getAsset(item.id);if(!entry)throw Error('素材が見つかりません。');
    const blob=new File([entry.data],entry.name.endsWith('.json')?entry.name:entry.name+'.json',{
      type:entry.mime||'application/json'
    });
    const transfer=new DataTransfer();transfer.items.add(blob);
    target.files=transfer.files;
    target.dispatchEvent(new Event('change',{bubbles:true}));
    status.textContent=item.kind==='brush'?'ブラシの読み込み画面へ渡しました。':'色パレットの読み込み画面へ渡しました。';
  }
  async function previewAsset(assetId:string){
    const item=await getAsset(assetId);if(!item||!item.mime.startsWith('image/'))return;
    const dialog=document.createElement('dialog');dialog.className='c05-asset-preview';
    const title=document.createElement('h3');title.textContent=item.name;
    const image=document.createElement('img');image.alt=item.name;
    const url=URL.createObjectURL(item.data);image.src=url;
    const metadata=document.createElement('p');
    metadata.textContent=[ASSET_LABELS[item.kind],item.license,item.origin,item.notes].filter(Boolean).join(' · ');
    const close=button('閉じる',()=>dialog.close());
    dialog.append(title,image,metadata,close);document.body.append(dialog);
    dialog.addEventListener('close',()=>{URL.revokeObjectURL(url);removeAfterExit(dialog);},{once:true});
    dialog.showModal();
  }
  function chooseNewVersion(item:AssetInfo){
    const file=document.createElement('input');file.type='file';file.hidden=true;file.accept=item.mime||'*/*';
    document.body.append(file);
    file.onchange=()=>{
      const blob=file.files?.[0];file.remove();if(!blob)return;
      void run(async()=>{
        if(!await appConfirm('「'+item.name+'」の新版として別の素材IDで保存します。旧版は残ります。続けますか？'))return;
        const next=await createAssetVersion(item.id,blob);
        status.textContent='新版「'+next.name+'」を保存しました。旧版も使えます。';
        await refresh();
      });
    };
    file.addEventListener('cancel',()=>file.remove(),{once:true});
    file.click();
  }
  const resetView=()=>{showAdded=false;restoreFilters.hidden=true;displayLimit=200;results.scrollTop=0;render();};
  query.oninput=kind.onchange=filter.onchange=resetView;
  const syncImportAccept=()=>{
    importFile.accept=importKind.value==='reference'?'image/png,image/jpeg,image/webp,image/avif,image/gif':
      'image/*,application/json,.json';
  };
  importKind.onchange=syncImportAccept;
  syncImportAccept();
  importFile.onchange=()=>{
    const files=[...(importFile.files??[])];importFile.value='';
    addChoices.hidden=true;add.ariaExpanded='false';
    void run(async()=>{
      const ids:string[]=[];
      for(const file of files){
        try{
          const added=await addAsset({kind:importKind.value as AssetKind,name:file.name,data:file});
          ids.push(added.id);status.textContent='「'+added.name+'」を保存しました。';
        }catch(e){error(e);}
      }
      importedAssets(ids);await refresh();
      if(ids.length)status.textContent=ids.length+'件の素材を保存しました。';
    });
  };
  async function doExport(){
    await run(async()=>{
      const ids=visible.filter(a=>!a.deleted).map(a=>a.id);
      if(!ids.length){status.textContent='書き出す素材がありません。';return;}
      const pack=await exportAssetPack(ids,{includeAncestors:true});
      const included=(await readAssetPack(pack)).items.length;
      saveBlob('illustro-assets-'+new Date().toISOString().slice(0,10)+'.json',pack);
      status.textContent=included+'件（旧版を含む）の書き出しを開始しました。保存先を確認してください。';
    });
  }
  function refreshRecoveryControls(){
    const incomplete=!!recovery&&recovery.remainingIds.length>0;
    retryButton.hidden=!incomplete;
    discardButton.hidden=!recovery;
    if(incomplete)retryButton.textContent='残り'+recovery!.remainingIds.length+'件の読み込みを再開';
  }
  async function resumePendingImport():Promise<void>{
    const state=recovery??await readImportRecovery();
    if(!state){recovery=null;refreshRecoveryControls();return;}
    recovery=state;
    if(!state.remainingIds.length){
      await clearImportRecovery();recovery=null;refreshRecoveryControls();
      status.textContent='素材セットの読み込みが完了しています。';return;
    }
    const result=await importAssetPack(state.manifest,{
      onlyIds:state.remainingIds,
      resolvedIds:state.resolvedIds,
      resumeExisting:true,
      onResolvedIds:async mapping=>{
        recovery=updateImportRecovery(recovery!,{resolvedIds:mapping});
        await writeImportRecovery(recovery);
      },
      onItemSucceeded:async originalId=>{
        recovery=updateImportRecovery(recovery!,{importedId:originalId});
        await writeImportRecovery(recovery);
      },
      onItem:(index,total)=>{status.textContent='素材を読み込み中 '+index+'/'+total;}
    });
    if(!recovery?.remainingIds.length){
      await clearImportRecovery();recovery=null;
    }
    refreshRecoveryControls();
    failedBox.hidden=!result.failures.length;
    failedList.textContent=result.failures.join('\n');
    status.textContent='今回'+result.imported.length+'件確認・追加。'+
      (recovery?'未完了'+recovery.remainingIds.length+'件。アプリを閉じても再開できます。':'すべて完了しました。')+
      (result.unresolvedParents.length?' 旧版不足'+result.unresolvedParents.length+'件。':'');
    importedAssets(result.imported.map(item=>item.id));await refresh();
  }
  packFile.onchange=()=>{
    const file=packFile.files?.[0];packFile.value='';if(!file)return;
    void run(async()=>{
      const manifest=await readAssetPack(file),summary=await previewAssetPack(manifest);
      const titles=summary.items.slice(0,12).map(i=>
        '・'+i.name+(i.conflict?'（同じIDあり：別IDで保存）':'')).join('\n');
      if(!await appConfirm(summary.items.length+'件の素材を読み込みます。合計'+Math.round(summary.totalBytes/1024)+'KB。\n'+
        '元の素材を上書きしません。\n'+titles+'\n\n読み込みますか？'))return;
      // Resolve startup recovery before allowing a new import to overwrite it.
      await recoveryBoot;
      const previous=await readImportRecovery();
      if(previous){
        recovery=previous;refreshRecoveryControls();
        throw Error('前の素材セットの読み込みが未完了です。先に再開するか、再開記録を破棄してください。');
      }
      recovery=initialImportRecovery(manifest);
      // Do not import anything unless the entire source file can first be
      // stored for a later restart. A storage quota error is reported here.
      await writeImportRecovery(recovery,true);
      refreshRecoveryControls();
      await resumePendingImport();
    });
  };
  recoveryBoot=readImportRecovery();
  void recoveryBoot.then(saved=>{
    recovery=saved;refreshRecoveryControls();
    if(saved?.remainingIds.length){
      status.textContent='前回の素材セットが残っています。'+saved.remainingIds.length+
        '件を「読み込みを再開」から続けられます。';
    }else if(saved){
      void clearImportRecovery().then(()=>{recovery=null;refreshRecoveryControls();})
        .catch(error);
    }
  }).catch(error);
  void refresh();
  return {refresh};
}

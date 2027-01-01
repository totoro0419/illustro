import {listLayout,revealListItem} from '../ui/listMotion';
import {liveText} from '../ui/liveText';
import {layerBlendNames} from '../ui/layerBlendDialog';
import type {DocumentRoot,LayerGroup,LayerId,LayerNode} from '@illustro/core';
import type {EditorController} from '../controller';
import {drawMaskPreview} from '../layerMaskEditing';
import {layerEditingStates,layerEditingTargets} from '../transform/layerEditingStates';
import {icon} from '../ui/icons';
import {layerListSignature} from '../ui/layerListSignature';
import {bindLayerReorder} from '../ui/layerReorder';
import {singleRowMove} from './rowOrder';
import {byId,layerTagNames,type LayerHost,type LayerListState} from './listState';

export type RowHost=LayerHost&{
  app:HTMLElement;
  selectLayer:(id:LayerId)=>void;
  selectCanvasTool:(id:string,start:()=>void)=>void;
  showStorageError:(error:unknown)=>void;
};

function sameParent(root:DocumentRoot,a:LayerId,b:LayerId){
  return root.groupsForLayer(a).at(-1)?.id===root.groupsForLayer(b).at(-1)?.id;
}

export function layerListing(controller:EditorController){
  const root=controller.document.root;
  const rows=[...controller.layers].reverse().filter(layer=>!layer.implicitRaster);
  const selectedLayer=controller.selectedLayer,selectedName=selectedLayer.implicitRaster?'最初の一筆で描画レイヤーを作成':selectedLayer.name;
  const query=byId<HTMLInputElement>('layerSearch').value.trim().toLocaleLowerCase();
  const tagFilter=byId<HTMLSelectElement>('layerTagFilter').value;
  const kindFilter=byId<HTMLSelectElement>('layerKindFilter').value;
  const filtering=!!(query||tagFilter||kindFilter);
  const matches=(layer:LayerNode)=>
    (!tagFilter||(layer.colorTag??'none')===tagFilter)&&
    (!kindFilter||kindFilter===(layer.baseColor==='white'?'background':layer.kind))&&layer.name.toLocaleLowerCase().includes(query);
  return {rows,selectedName,query,tagFilter,kindFilter,filtering,matches,
    sameParent:(a:LayerId,b:LayerId)=>sameParent(root,a,b)};
}

export function installLayerRows(host:RowHost,batch:LayerListState,
  groupLayerRow:(group:LayerGroup,depth:number)=>HTMLElement,
  renameLayerSafely:(id:LayerId,name:string)=>Promise<boolean>){
  const {changeLayer}=host;
  let clipFrame=0;
  let last:{document:WeakRef<EditorController['document']>;root:WeakRef<DocumentRoot>;ready:boolean;id:LayerId;
    simple:boolean;hasClips:boolean;batchMode:boolean;batchIds:Set<LayerId>;key:string}|undefined;
  // A rename temporarily detaches the name button. Keep its description
  // reachable through the entry, without pinning removed rows or documents.
  const descriptions=new WeakMap<Element,HTMLElement>();
  const masks=new WeakMap<object,number>();
  let nextMask=0;
  function maskVersion(mask:LayerNode['vectorMask']){
    if(!mask)return;
    if(!masks.has(mask))masks.set(mask,++nextMask);
    return masks.get(mask);
  }
  function updateMix(description:HTMLElement,layer:LayerNode){
    const mode=layer.blend?.mode??'normal';
    let mix=description.querySelector('small.layer-mix');
    if(layer.opacity===1&&mode==='normal'){mix?.remove();return;}
    if(!mix){
      mix=document.createElement('small');mix.className='layer-mix';
      description.insertBefore(mix,description.querySelector('.layer-state-icons'));
    }
    const text=(mode==='normal'?'':layerBlendNames[mode]+'  ')+Math.round(layer.opacity*100)+'%';
    liveText(mix,text);
  }

  for(const listId of ['layerList','layerPageList']){
    const list=byId(listId);
    list.setAttribute('role','group');list.setAttribute('aria-label','レイヤー一覧');
    list.addEventListener('keydown',event=>{
      if(event.ctrlKey||event.altKey||event.metaKey||event.shiftKey||
        !(event.target instanceof HTMLButtonElement)||!event.target.dataset.layerId)return;
      const rows=[...list.querySelectorAll<HTMLButtonElement>('.layer-row[data-layer-id]')];
      if(!rows.length)return;
      const index=rows.indexOf(event.target);
      let next:number;
      switch(event.key){
        case 'ArrowUp':next=Math.max(0,index-1);break;
        case 'ArrowDown':next=Math.min(rows.length-1,index+1);break;
        case 'Home':next=0;break;
        case 'End':next=rows.length-1;break;
        default:return;
      }
      event.preventDefault();event.stopPropagation();rows[next]?.focus();
    });
  }

  async function selectRow(id:LayerId,range:readonly LayerId[]|null,extend:boolean){
    const {surface,controller}=host;
    if(surface?.paintPending){
      try{await surface.settlePaint();}catch(error){host.showStorageError(error);return;}
      if(host.surface!==surface||host.controller!==controller||!controller.document.root.hasLayer(id))return;
    }
    if(range){
      if(!batch.batchMode)return;
      batch.select(id,range,extend);
      host.renderLayers();
      byId('layerPageList').querySelector<HTMLButtonElement>(`[data-layer-id="${id}"]`)?.focus();
    }else host.selectLayer(id);
  }

  function startRename(id:string,layerId:LayerId,name:string){
    const liveList=byId(id),liveRow=liveList.querySelector<HTMLButtonElement>(`[data-layer-id="${layerId}"]`);
    const liveButton=liveRow?.parentElement?.querySelector<HTMLButtonElement>('.layer-inline-name');
    if(!liveButton||liveButton.disabled)return;
    const artwork=host.controller.document;
    const field=document.createElement('input');
    field.type='text';field.className='layer-inline-name';field.value=name;field.maxLength=4096;
    field.setAttribute('aria-label','レイヤー名');
    let done=false;
    const finish=(save:boolean)=>{
      if(done)return;done=true;
      const value=field.value.trim();
      field.replaceWith(liveButton);
      if(save&&value&&value!==name&&host.controller.document===artwork)
        void renameLayerSafely(layerId,value);
    };
    field.onkeydown=event=>{
      if(event.key!=='Enter'&&event.key!=='Escape')return;
      event.stopPropagation();
      if(event.isComposing||event.keyCode===229)return;
      event.preventDefault();finish(event.key==='Enter');
      liveList.querySelector(`[data-layer-id="${layerId}"]`)?.parentElement?.querySelector<HTMLButtonElement>('.layer-inline-name')?.focus();
    };
    field.onblur=()=>finish(true);
    liveButton.replaceWith(field);field.focus();field.select();
  }

  // Handlers on reused rows retain IDs only. Resolve group/order from the current
  // root, not the tile snapshots from whichever revision created the button.
  function bindGrip(layerId:LayerId,grip:HTMLButtonElement,list:HTMLElement,entry:HTMLElement){
    bindLayerReorder(grip,list,entry,target=>{
      const root=host.controller.document.root;
      if(target.dataset.groupDrop){
        const group=root.layerGroups.find(group=>group.id===target.dataset.groupDrop);
        return !!group&&!group.members.includes(layerId)&&!group.locked;
      }
      const id=target.dataset.layerDrop as LayerId;
      return root.hasLayer(id)&&root.getLayer(id).baseColor!=='white'&&sameParent(root,layerId,id);
    },target=>{
      const root=host.controller.document.root;
      if(target.dataset.groupDrop){
        const groupId=target.dataset.groupDrop as LayerId;
        changeLayer('レイヤーをグループに移動しました。',tx=>tx.moveLayersIntoGroup(new Set([layerId]),groupId));
      }else{
        const index=root.rootLayerIds.indexOf(target.dataset.layerDrop as LayerId);
        changeLayer('レイヤーの順番を変更しました。',tx=>tx.moveRasterLayerTo(layerId,index));
      }
    },direction=>{
      const {root}=host.controller.document;
      const neighbor=root.rootLayerIds[root.rootLayerIds.indexOf(layerId)+direction];
      if(!neighbor||!root.hasLayer(neighbor))return;
      if(root.getLayer(neighbor).baseColor==='white'||!sameParent(root,layerId,neighbor))return;
      const finish=root.layerGroups.length?undefined:listLayout(list);
      changeLayer('レイヤーの順番を変更しました。',tx=>tx.moveRasterLayer(layerId,direction));
      const moved=list.querySelector<HTMLElement>(`[data-layer-drop="${layerId}"]`);
      moved?.querySelector<HTMLButtonElement>('.layer-grip')?.focus({preventScroll:true});
      if(root.layerGroups.length)revealListItem(list,moved);
      finish?.();
    });
  }

  function layerShortcuts(layer:LayerNode,row:HTMLButtonElement,description:HTMLElement,selected:boolean,batchRow:boolean,id:string){
    const {controller}=host,{root}=controller.document,layerId=layer.id;
    const stateIcons=document.createElement('span');stateIcons.className='layer-state-icons';
    const targets=layerEditingTargets(layer);
    for(const item of targets){
      const mark=document.createElement('span');mark.innerHTML=icon(item.kind==='transform'?'transform':item.kind==='mask'?'mask':'reference');mark.title=item.label;stateIcons.append(mark);
    }
    if(layer.blend?.effect){const mark=document.createElement('span');mark.innerHTML=icon('effects');mark.title='色の効果';stateIcons.append(mark);}
    if(stateIcons.childElementCount&&(!selected||batchRow))description.append(stateIcons);
    const editingTargets=id==='layerPageList'&&selected&&!batch.batchMode?targets:[];
    const editable=id==='layerPageList'&&selected&&!batch.batchMode&&!root.isLayerContentLocked(layerId)?layer.editable:null;
    const partial=id==='layerPageList'&&selected&&!batch.batchMode&&(layer.positionLocked||layer.contentLocked);
    if(editingTargets.length||editable||partial){
      const shortcuts=document.createElement('div');shortcuts.className='layer-edit-shortcuts';
      const buttons=editingTargets.map(item=>{
        const edit=document.createElement('button');
        edit.type='button';edit.className='layer-edit-shortcut';edit.innerHTML=icon(item.kind==='transform'?'transform':item.kind==='mask'?'mask':'reference');edit.title=item.label;
        if(item.kind==='image-link'){
          edit.classList.add('linked-image-edit');edit.append('画像を編集');
        }
        edit.setAttribute('aria-label',layer.name+'の'+item.label+'設定を開く');
        edit.onclick=()=>{
          // Reuse the normal layer selection first. In batch mode these
          // buttons do not exist, so a shortcut never mutates a batch.
          row.click();
          if(controller.selectedLayerId!==layerId)return;
          const box=item.kind==='mask'?'layersBox':'documentBox';
          if(item.kind==='mask')host.shellUi.setLayerPage(true);else host.shellUi.openBox(box);
          const destination=item.kind==='mask'
            ?byId<HTMLDetailsElement>('layerVectorMask')
            :byId(box+'Body').querySelector<HTMLDetailsElement>(
              '[data-edit-panel="'+item.kind+'"]');
          if(!destination){
            byId('status').textContent='この設定を開けませんでした。レイヤーを選んで設定画面から開いてください。';
            return;
          }
          destination.dispatchEvent(new Event('illustro:open-layer-settings'));
          destination.open=true;
          destination.scrollIntoView({block:'nearest'});
          destination.querySelector<HTMLElement>('summary')?.focus({preventScroll:true});
        };
        return edit;
      });
      if(editable){
        const reopen=document.createElement('button'),tool=editable.kind==='text'?'text':'shapes';
        reopen.type='button';reopen.className='layer-edit-shortcut';
        reopen.textContent=tool==='text'?'文字を編集':editable.kind==='gradient'?'グラデーションを編集':'図形を編集';
        reopen.onclick=()=>{
          // An unrelated revision can reuse these rows. Guard the time
          // spent waiting for the tool, not the age of the button.
          if(host.controller!==controller||controller.selectedLayerId!==layerId)return;
          const doc=controller.document,head=doc.head;
          host.selectCanvasTool(tool,()=>{
            if(host.controller!==controller||controller.document!==doc||doc.head!==head||controller.selectedLayerId!==layerId)return;
            byId('documentBoxBody').querySelector('[data-tool-panel="'+tool+'"]')?.dispatchEvent(new Event('studio:edit-layer'));
          });
        };
        buttons.unshift(reopen);
      }
      if(partial)for(const [enabled,key,name] of [
        [layer.contentLocked,'layerContentLock','内容'],[layer.positionLocked,'layerPositionLock','位置']
      ] as const){
        if(!enabled)continue;
        const unlock=document.createElement('button');unlock.type='button';unlock.className='layer-edit-shortcut';
        unlock.innerHTML=icon('unlock')+name+'を解除';
        const origin=byId<HTMLButtonElement>(key);
        unlock.disabled=origin.disabled;
        unlock.onclick=()=>{if(controller.selectedLayerId===layerId&&origin.ariaPressed==='true')origin.click();};
        buttons.push(unlock);
      }
      if(editingTargets.length===1&&buttons.length===1)shortcuts.classList.add('single-setting');
      shortcuts.append(...buttons);
      return shortcuts;
    }
    return null;
  }

  function updateRowLabels(row:HTMLButtonElement,rename:HTMLButtonElement,layer:LayerNode,batchRow:boolean){
    const {documentReady,controller}=host,root=controller.document.root;
    const selected=layer.id===controller.selectedLayerId,batchSelected=batchRow&&batch.ids.has(layer.id);
    const locked=root.isLayerLocked(layer.id);
    const states=[batchSelected?'操作対象':'',selected?'描画先':'',locked?'全体ロック中':'',
      layer.contentLocked?'内容ロック中':'',layer.positionLocked?'位置ロック中':'',layer.alphaLocked?'不透明度ロック中':'',
      ...layerEditingStates(layer),layer.blend?.effect?'色の効果':'',
      layer.clipSourceId?(root.clippingSource(layer.id)?'クリップ中':'クリップ元なし'):'',
      root.isLayerVisible(layer.id)?'':'非表示',layer.vectorMask?(layer.vectorMask.enabled?'マスク有効':'マスク停止'):''
    ].filter(Boolean);
    const choice=batchRow?(batchSelected?'、まとめて操作する対象':''):(selected?'、選択中':'');
    const tag=layer.colorTag?'、'+layerTagNames[layer.colorTag]+'タグ':'';
    row.setAttribute('aria-pressed',String(batchRow?batchSelected:selected));
    row.setAttribute('aria-label',layer.name+choice+tag+(states.length?'、'+states.join('、'):''));
    if(states.length)row.title=states.join('・');else row.removeAttribute('title');
    rename.title=layer.name+(batchRow?'の選択を切り替える':selected?'の名前を変更':'を描画先にする');
    rename.ariaLabel=rename.title;
    rename.disabled=!batchRow&&(!documentReady||selected&&(layer.baseColor==='white'||locked));
  }

  function createEntry(id:string,list:HTMLElement,layer:LayerNode,depth:number,filtering:boolean){
    const {documentReady,controller}=host,root=controller.document.root;
    const {id:layerId,name:layerName,visible,locked,clipSourceId}=layer;
    const selected=layerId===controller.selectedLayerId,row=document.createElement('button'),name=document.createElement('span');
    const batchRow=id==='layerPageList'&&batch.batchMode;
    const effectiveLocked=root.isLayerLocked(layerId),effectiveVisible=root.isLayerVisible(layerId);
    row.type='button';row.className='layer-row';row.dataset.layerId=layerId;
    name.className='layer-name';name.textContent=layerName;
    if(layer.colorTag)row.dataset.colorTag=layer.colorTag;
    const thumb=document.createElement('span'),preview=document.createElement('canvas');
    thumb.className='layer-preview';
    preview.width=preview.height=96;
    preview.dataset.thumbnailLayer=layerId;
    const location=document.createElement('span');location.className='layer-preview-position';location.dataset.empty='';
    location.append(document.createElement('i'));thumb.append(preview,location);
    if(layer.vectorMask){
      const mask=document.createElement('canvas');mask.width=mask.height=48;mask.className='layer-mask-mini';
      drawMaskPreview(mask,layer.vectorMask,root.width,root.height,'grayscale');
      thumb.append(mask);
    }
    thumb.setAttribute('aria-hidden','true');
    const description=document.createElement('span');description.className='layer-description';description.append(name);
    if(effectiveLocked||layer.contentLocked||layer.positionLocked||layer.alphaLocked){
      const locked=document.createElement('span');locked.className='layer-lock-indicator';locked.innerHTML=icon('lock');description.append(locked);
    }
    const rename=document.createElement('button');
    rename.type='button';rename.className='layer-inline-name';rename.append(description);
    updateRowLabels(row,rename,layer,batchRow);
    // Rows survive a reorder. Shift ranges use the currently displayed
    // order, excluding filtered and collapsed children.
    const choose=(event:MouseEvent)=>selectRow(layerId,batchRow?(event.shiftKey?
      Array.from(list.querySelectorAll<HTMLElement>('.layer-row[data-layer-id]'),entry=>entry.dataset.layerId as LayerId):[]):null,event.shiftKey);
    rename.onclick=event=>{
      if(batchRow||host.controller.selectedLayerId!==layerId)return choose(event);
      startRename(id,layerId,layerName);
    };
    row.append(thumb);
    row.onclick=choose;
    const entry=document.createElement('div');
    entry.className='layer-entry';
    entry.dataset.clipSource=clipSourceId??'';
    if(!effectiveVisible)entry.classList.add('layer-not-visible');
    descriptions.set(entry,description);
    if(layer.opacity!==1||layer.blend&&layer.blend.mode!=='normal')updateMix(description,layer);
    if(id==='layerPageList'&&depth)entry.style.marginInlineStart=Math.min(depth,8)*10+'px';
    entry.dataset.layerDrop=layerId;
    const grip=document.createElement('button');
    grip.type='button';grip.className='layer-grip';grip.innerHTML=icon('grip');
    grip.setAttribute('aria-label',layerName+'の順番を変更');grip.title='ドラッグ、または上下の矢印キーで移動';
    grip.disabled=!documentReady||batch.batchMode||filtering||layer.baseColor==='white'||root.isLayerPositionLocked(layerId);
    if(!grip.disabled)bindGrip(layerId,grip,list,entry);
    const visibility=document.createElement('button'),lock=document.createElement('button');
    visibility.type=lock.type='button';
    visibility.innerHTML=icon(effectiveVisible?'eye':'eyeOff');
    visibility.title=visible?'非表示にする':'表示する';
    lock.innerHTML=icon('lock');lock.setAttribute('aria-pressed',String(Boolean(locked)));
    lock.title=locked?'ロックを解除':'ロック';
    lock.disabled=!documentReady||layer.baseColor==='white';
    visibility.setAttribute('aria-label',layerName+(visible?'を非表示にする':'を表示する'));
    lock.setAttribute('aria-label',layerName+(locked?'のロックを解除する':'をロックする'));
    visibility.onclick=()=>{
      changeLayer(visible?'レイヤーを非表示にしました。':'レイヤーを表示しました。',tx=>tx.setLayerVisibility(layerId,!visible));
      list.querySelector<HTMLButtonElement>(`[data-layer-id="${layerId}"]`)?.parentElement?.querySelector<HTMLButtonElement>('.layer-visibility')?.focus();
    };
    lock.onclick=()=>{
      changeLayer(locked?'レイヤーのロックを解除しました。':'レイヤーをロックしました。',tx=>tx.setLayerLocked(layerId,!locked));
      list.querySelector<HTMLButtonElement>(`[data-layer-id="${layerId}"]`)?.parentElement?.querySelector<HTMLButtonElement>('.layer-lock')?.focus();
    };
    visibility.className='layer-visibility';
    lock.className='layer-lock';lock.hidden=!locked;
    const clipButton=document.createElement('button');clipButton.type='button';clipButton.className='layer-row-clip';
    const clipSource=root.clippingSource(layerId),potential=root.availableClippingSource(layerId);
    clipButton.hidden=true;clipButton.innerHTML=icon('clip');clipButton.setAttribute('aria-pressed',String(!!clipSourceId));
    clipButton.disabled=!documentReady||batchRow||effectiveLocked||layer.baseColor==='white'||(!clipSourceId&&!potential);
    clipButton.title=clipSourceId?(clipSource?'クリップ元：'+clipSource.name+'（解除）':'クリップ元なし（解除）'):'下の絵にクリップ';
    clipButton.ariaLabel=layerName+'：'+clipButton.title;
    clipButton.onclick=()=>changeLayer(clipSourceId?'クリッピングを解除しました。':'クリッピングを設定しました。',tx=>tx.setLayerClipping(layerId,!clipSourceId));
    if(clipSourceId){entry.classList.add('layer-clipped');if(!clipSource)entry.classList.add('layer-clip-missing');}
    const shortcuts=layerShortcuts(layer,row,description,selected,batchRow,id);
    entry.append(visibility,row,rename,clipButton,lock,grip);
    if(shortcuts)entry.append(shortcuts);
    return entry;
  }

  function updateClipping(id:string,list:HTMLElement,selectedLayer:LayerNode,root:DocumentRoot){
    const clipRows=Array.from(list.querySelectorAll<HTMLElement>(':scope > .layer-entry[data-layer-drop]'));
    const byLayer=new Map(clipRows.map(row=>[row.dataset.layerDrop,row]));
    const focus=byLayer.get(selectedLayer.id)?.dataset.clipSource||selectedLayer.id;
    for(const child of clipRows){
      const key=child.dataset.clipSource,base=key&&byLayer.get(key);
      if(!base||child.classList.contains('layer-clip-missing'))continue;
      base.classList.add('clip-base');
      if(key===focus){child.classList.add('clip-focus');base.classList.add('clip-focus');}
      const next=child.nextElementSibling as HTMLElement|null;
      if(next===base)base.classList.add('clip-end');
      if(next===base||next?.dataset.clipSource===key)child.classList.add('clip-link');
      if((child.previousElementSibling as HTMLElement|null)?.dataset.clipSource!==key)child.classList.add('clip-start');
    }
    if(id==='layerPageList'){
      const link=document.getElementById('clipJump')??document.createElement('button');link.id='clipJump';
      if(!link.isConnected)list.before(link);
      const source=root.clippingSource(selectedLayer.id),base=source&&byLayer.get(source.id),sourceName=source?.name;
      if(!base){
        cancelAnimationFrame(clipFrame);
        link.hidden=true;link.onclick=null;list.onscroll=null;liveText(link,'');
        return;
      }
      liveText(link,source?'↓ '+source.name:'');
      link.onclick=()=>base?.scrollIntoView({block:'nearest'});
      const syncLink=()=>{
        const item=base?.getBoundingClientRect(),view=list.getBoundingClientRect();
        link.hidden=!item||!view.height||item.bottom<=view.bottom&&item.top>=view.top;
        const label=sourceName&&item?(item.top<view.top?'↑ ':'↓ ')+sourceName:'';
        liveText(link,label);
      };
      list.onscroll=syncLink;
      cancelAnimationFrame(clipFrame);
      clipFrame=requestAnimationFrame(syncLink);
    }
  }

  function renderRows(view:ReturnType<typeof layerListing>){
    const {controller,documentReady}=host,{root}=controller.document,{selectedLayer}=controller;
    const {rows,selectedName,query,tagFilter,kindFilter,filtering,matches}=view;
    const previous=last,old=previous?.root.deref();
    const simple=!filtering&&!root.layerGroups.length&&rows.length===root.rootLayerIds.length;
    const stable=simple&&previous?.simple&&previous.ready===documentReady&&previous.document.deref()===controller.document&&
      previous.batchMode===batch.batchMode&&old&&old.width===root.width&&old.height===root.height;
    const batchIds=[...batch.ids].sort();
    const nextLayerListKey=stable&&old===root?previous.key:layerListSignature({
      documentId:root.documentId,
      selectedId:'',documentReady,
      batchMode:batch.batchMode,batchIds:[],
      collapsedGroups:[...batch.collapsed].sort(),
      query,tagFilter,kindFilter,
      groups:root.layerGroups.map(group=>[group.id,group.name,group.members,group.visible,group.locked,group.compositing]),
      rows:rows.map(layer=>[
        layer.id,layer.name,layer.kind,layer.editable?.kind,layer.baseColor,layer.visible,layer.locked,
        layer.contentLocked,layer.positionLocked,layer.alphaLocked,layer.colorTag,
        maskVersion(layer.vectorMask),
        layer.deformation?.enabled,layer.deformation?.mode,!!layer.blend?.effect,
        layer.imageLink?.kind,layer.imageLink?.kind==='linked'?layer.imageLink.fileKey:undefined,
        layer.imageLink?.kind==='instance'?layer.imageLink.sourceId:undefined,layer.imageLink?.digest,
        layer.clipSourceId,
        root.isLayerVisible(layer.id),root.isLayerLocked(layer.id),
        root.isLayerContentLocked(layer.id),root.isLayerPositionLocked(layer.id),
        root.groupsForLayer(layer.id).map(group=>group.id),
      ]),
    });
    // Ink-only revisions keep the same layer metadata; avoid allocating hundreds
    // of buttons and destroying touch/focus state after every completed brush stroke.
    const hasClips=rows.some(layer=>layer.clipSourceId);
    last={document:new WeakRef(controller.document),root:new WeakRef(root),ready:documentReady,id:selectedLayer.id,
      simple,hasClips,batchMode:batch.batchMode,batchIds:new Set(batchIds),key:nextLayerListKey};
    if(!batch.needsRows(selectedLayer.id+':'+batchIds.join(',')+':'+root.width+'x'+root.height+':'+nextLayerListKey)){
      // Opacity and mode affect only the mix label. Keep thumbnails, mask
      // previews, controls and focus even in filtered or collapsed groups.
      if(old===root)return;
      let edits:Map<LayerId,LayerNode>|undefined;
      for(const layer of rows){
        const prior=old?.getLayer(layer.id);
        if(prior?.opacity!==layer.opacity||prior?.blend?.mode!==layer.blend?.mode)
          (edits??=new Map()).set(layer.id,layer);
      }
      if(edits)for(const id of ['layerList','layerPageList']){
        const list=byId(id);
        for(const entry of list.children){
          const layer=edits.get(entry.getAttribute('data-layer-drop') as LayerId);
          const description=layer&&descriptions.get(entry);
          if(layer&&description)updateMix(description,layer);
        }
      }
      return;
    }
    // ID-bound commands and thumbnails can follow their existing DOM rows
    // across a reorder. Recompute clip availability and source labels when
    // the base moves above its dependent, disappears or is renamed.
    const reordered=stable&&old!==root&&(old.rootLayerIds.length!==rows.length||
      root.rootLayerIds.some((key,i)=>old.rootLayerIds[i]!==key));
    const move=reordered?singleRowMove(old.rootLayerIds,root.rootLayerIds):null;
    // Match the result by its ID, never an index that belonged to a removed
    // row. Metadata/paint updates and temporary filters do not move the view.
    // Adjacent swaps have two equivalent representations. Follow the grip
    // for keyboard moves and the selected layer for toolbar moves.
    const moving=move&&document.activeElement?.closest<HTMLElement>('[data-layer-drop]')?.dataset.layerDrop;
    const swapped=move&&Math.abs(move.to-move.from)===1&&rows[move.from]?.id===(moving||selectedLayer.id);
    const follow=previous?.id!==selectedLayer.id?selectedLayer.id:
      move?rows[swapped?move.from:move.to]?.id:undefined;
    const clipsChanged=stable&&old!==root&&(reordered||
      rows.some(layer=>old.getLayer(layer.id).clipSourceId!==layer.clipSourceId));
    const changed=stable?rows.flatMap((layer,i)=>{
      if(!old.hasLayer(layer.id))return [i];
      const targetChanged=previous.id!==selectedLayer.id&&(layer.id===previous.id||layer.id===selectedLayer.id);
      const toggled=previous.batchIds.has(layer.id)!==batch.ids.has(layer.id);
      const prior=old.getLayer(layer.id);
      const clipChanged=layer.clipSourceId?
        old.clippingSource(layer.id)?.name!==root.clippingSource(layer.id)?.name:
        clipsChanged&&(!hasClips&&!previous.hasClips
          ?(old.rootLayerIds[0]===layer.id)!==(root.rootLayerIds[0]===layer.id)
          :!!old.availableClippingSource(layer.id)!==!!root.availableClippingSource(layer.id));
      return toggled||targetChanged||layer!==prior||clipChanged?[i]:[];
    }):null;
    for(const id of ['layerList','layerPageList']){
      const list=byId<HTMLDivElement>(id);
      const focused=document.activeElement;
      const focusedRow=focused instanceof HTMLButtonElement&&list.contains(focused)?focused.dataset.layerId:null;
      // This runs after the ink-only fast path. Ordinary drag reorders already
      // moved their neighbours. Collapse, filtering and folder insertion may
      // change the visible order even when the layer count stays constant.
      const animateRows=previous?.document.deref()===controller.document&&old&&
        (old.rootLayerIds.length!==root.rootLayerIds.length||
          id==='layerPageList'&&(!simple||!previous.simple)&&previous.key!==nextLayerListKey)
        ?listLayout(list,old.hasLayer(selectedLayer.id)?undefined:selectedLayer.id):undefined;
      const matching=id==='layerPageList'&&filtering?rows.filter(matches):rows;
      const finishRows=()=>{
        if(follow&&documentReady&&!host.app.inert&&!batch.batchMode)
          revealListItem(list,list.querySelector<HTMLElement>('[data-layer-drop="'+CSS.escape(follow)+'"]'));
        animateRows?.();
      };
      if(id==='layerPageList'){
        liveText(byId('layerPageSelected'),selectedName+(matching.includes(selectedLayer)?'':'（絞り込みで一覧に表示されていません）'));
      }
      if(changed&&old&&list.childElementCount===old.rootLayerIds.length&&
        (reordered?old.rootLayerIds.every((key,i)=>list.children[old.rootLayerIds.length-i-1]?.getAttribute('data-layer-drop')===key):
          changed.every(i=>list.children[i]?.getAttribute('data-layer-drop')===rows[i]!.id))){
        if(move){
          const {from,to}=move;
          list.insertBefore(list.children[from]!,list.children[from<to?to+1:to]??null);
        }else if(reordered){
          const entries=new Map(Array.from(list.children,entry=>[entry.getAttribute('data-layer-drop') as LayerId,entry]));
          for(const [key,entry] of entries)if(!root.hasLayer(key))entry.remove();
          for(let i=0;i<rows.length;i++){
            const layer=rows[i]!,entry=entries.get(layer.id)??createEntry(id,list,layer,0,false);
            if(entry!==list.children[i])list.insertBefore(entry,list.children[i]??null);
          }
        }
        for(const i of changed){
          const entry=list.children[i]!,layer=rows[i]!;
          if(!old.hasLayer(layer.id))continue;
          const prior=old.getLayer(layer.id),batchRow=id==='layerPageList'&&batch.batchMode;
          if(reordered&&!hasClips&&!previous?.hasClips&&prior===layer&&previous?.id===selectedLayer.id&&
             previous.batchIds.has(layer.id)===batch.ids.has(layer.id)){
            // Only the bottom row has no possible clipping source.
            const clip=entry.querySelector<HTMLButtonElement>('button.layer-row-clip');
            if(clip){
              clip.disabled=!documentReady||batchRow||root.isLayerLocked(layer.id)||layer.baseColor==='white'||i===rows.length-1;
              continue;
            }
          }
          // A selection-only change on a plain layer needs no new nodes.
          if(old===root&&(batchRow||!layer.deformation&&!layer.imageLink&&!layer.vectorMask&&!layer.editable&&
            !layer.positionLocked&&!layer.contentLocked&&!layer.blend?.effect)){
            const row=entry.querySelector<HTMLButtonElement>('button.layer-row');
            const rename=entry.querySelector<HTMLButtonElement>('button.layer-inline-name');
            if(row&&rename){updateRowLabels(row,rename,layer,batchRow);continue;}
          }
          const next=createEntry(id,list,layer,0,false);
          // LayerThumbnailList tracks each painted image by canvas identity.
          const thumb=entry.querySelector('.layer-preview');
          if(thumb&&prior.surface===layer.surface&&prior.vectorMask===layer.vectorMask&&prior.baseColor===layer.baseColor)
            next.querySelector('.layer-preview')?.replaceWith(thumb);
          entry.replaceWith(next);
        }
        if(hasClips||previous?.hasClips){
          for(const row of list.querySelectorAll('.clip-focus,.clip-base,.clip-link,.clip-start,.clip-end'))
            row.classList.remove('clip-focus','clip-base','clip-link','clip-start','clip-end');
          updateClipping(id,list,selectedLayer,root);
        }
        if(focusedRow&&!focused?.isConnected)list.querySelector<HTMLElement>('[data-layer-id="'+CSS.escape(focusedRow)+'"]')?.focus({preventScroll:true});
        finishRows();
        continue;
      }
      const seenGroups=new Set<LayerId>();
      const entries:HTMLElement[]=[];
      if(id==='layerPageList'&&kindFilter==='group'){
        for(const layer of rows){
          if(tagFilter&&(layer.colorTag??'none')!==tagFilter)continue;
          for(const [depth,group] of root.groupsForLayer(layer.id).entries()){
            if(seenGroups.has(group.id)||!group.name.toLocaleLowerCase().includes(query))continue;
            seenGroups.add(group.id);entries.push(groupLayerRow(group,depth));
          }
        }
      }
      for(const layer of matching){
        const groups=root.groupsForLayer(layer.id);
        if(id==='layerPageList'){
          for(const [depth,group] of groups.entries()){
            if(!seenGroups.has(group.id)){
              entries.push(groupLayerRow(group,depth));
              seenGroups.add(group.id);
            }
            if(!filtering&&batch.collapsed.has(group.id))break;
          }
          if(!filtering&&groups.some(group=>batch.collapsed.has(group.id)))continue;
        }
        entries.push(createEntry(id,list,layer,groups.length,filtering));
      }
      const scrollTop=(!documentReady||host.app.inert)?null:list.scrollTop;
      list.replaceChildren(...entries);
      updateClipping(id,list,selectedLayer,root);
      if(focusedRow)list.querySelector<HTMLElement>('[data-layer-id="'+CSS.escape(focusedRow)+'"]')?.focus({preventScroll:true});
      if(scrollTop!==null)list.scrollTop=scrollTop;
      if(!entries.length)list.textContent=filtering&&id==='layerPageList'?'条件に合うレイヤーはありません。絞り込みを解除すると全件表示します。':selectedLayer.implicitRaster?'ひと筆描くとレイヤーができます。':'一致するレイヤーがありません。';
      finishRows();
    }
  }

  return {renderRows,selectSingle:(id:LayerId)=>selectRow(id,null,false),cancel:()=>cancelAnimationFrame(clipFrame)};
}

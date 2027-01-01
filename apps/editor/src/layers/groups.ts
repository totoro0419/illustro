import type {LayerGroup,LayerId} from '@illustro/core';
import {appPrompt,showEditorDialog} from '../ui/appDialogs';
import {icon} from '../ui/icons';
import {byId,type LayerHost,type LayerListState} from './listState';

export function installLayerGroups(host:LayerHost,state:LayerListState){
  const {changeLayer,renderLayers}=host;

  function chooseLayerGroupDestination(action:(id:LayerId|null)=>void){
    const dialog=document.createElement('dialog'),form=document.createElement('form');
    const label=document.createElement('label'),select=document.createElement('select');
    const cancel=document.createElement('button'),apply=document.createElement('button');
    form.method='dialog';
    label.textContent='移動先 ';
    select.add(new Option('グループの外（一番上）',''));
    for(const group of host.controller.document.root.layerGroups){
      const depth=host.controller.document.root.groupsForLayer(group.members[0]!).findIndex(parent=>parent.id===group.id);
      select.add(new Option('　'.repeat(Math.max(0,depth))+group.name,group.id));
    }
    label.append(select);
    cancel.type='submit';cancel.value='cancel';cancel.textContent='取消';
    apply.type='submit';apply.value='apply';apply.textContent='移動';
    form.append(label,cancel,apply);
    dialog.className='export-dialog';
    dialog.setAttribute('aria-label','レイヤーの移動先');
    dialog.append(form);
    document.body.append(dialog);
    const artwork=host.controller.document;
    dialog.addEventListener('close',()=>{
      dialog.remove();
      if(dialog.returnValue==='apply'&&artwork===host.controller.document)action((select.value||null) as LayerId|null);
    },{once:true});
    showEditorDialog(dialog);
  }

  function groupLayerRow(group:LayerGroup,depth:number){
    const row=document.createElement('div');
    row.className='layer-group-row';
    row.style.marginInlineStart=Math.min(depth,8)*10+'px';
    let actions:HTMLElement=row;
    const button=(text:string,label:string,action:()=>void)=>{
      const control=document.createElement('button');
      control.type='button';
      control.textContent=text;
      control.setAttribute('aria-label',label);
      control.onclick=action;
      actions.append(control);
      return control;
    };
    const expanded=!state.collapsed.has(group.id);
    row.dataset.groupDrop=group.id;
    const summary=button(group.name,group.name,()=>{
      if(expanded)state.collapsed.add(group.id);
      else state.collapsed.delete(group.id);
      renderLayers();
      byId('layerPageList').querySelector<HTMLButtonElement>(`[data-group-id="${group.id}"]`)?.focus();
    });
    summary.className='layer-folder-toggle';
    const folderGlyph=document.createElement('span');
    folderGlyph.innerHTML=icon('open')+icon('down');
    folderGlyph.className='layer-folder-icons';
    summary.prepend(folderGlyph);
    summary.dataset.groupId=group.id;
    summary.setAttribute('aria-expanded',String(expanded));
    const visibility=button('',group.name+'の表示を切り替える',()=>{
      changeLayer('グループの表示を切り替えました。',tx=>tx.updateLayerGroup(group.id,{visible:!group.visible}));
    });
    visibility.innerHTML=icon(group.visible?'eye':'eyeOff');
    visibility.className='layer-visibility';
    visibility.title=group.visible?'グループを非表示':'グループを表示';
    const menu=document.createElement('details'),trigger=document.createElement('summary');
    menu.className='layer-folder-actions';trigger.innerHTML=icon('more');
    trigger.setAttribute('aria-label',group.name+'の操作');trigger.title=group.name+'の操作';
    actions=document.createElement('div');menu.append(trigger,actions);row.append(menu);
    button(group.locked?'ロックを解除':'ロック',group.name+'のロックを切り替える',()=>{
      changeLayer('グループのロックを切り替えました。',tx=>tx.updateLayerGroup(group.id,{locked:!group.locked}));
    });
    button('改名',group.name+'の名前を変更する',async()=>{
      const artwork=host.controller.document;
      const name=(await appPrompt('グループ名',group.name))?.trim();
      if(name&&name!==group.name&&artwork===host.controller.document&&artwork.root.layerGroups.some(item=>item.id===group.id&&item.name===group.name))changeLayer('グループ名を変更しました。',tx=>tx.updateLayerGroup(group.id,{name}));
    });
    button('合成範囲',group.name+'の合成範囲を見比べる',()=>editGroupStructure(group));
    button('上へ',group.name+'を一段上へ移動する',()=>{
      changeLayer('グループを上へ移動しました。',tx=>tx.moveLayerGroup(group.id,1));
    });
    button('下へ',group.name+'を一段下へ移動する',()=>{
      changeLayer('グループを下へ移動しました。',tx=>tx.moveLayerGroup(group.id,-1));
    });
    button('移動先',group.name+'の移動先を指定する',()=>{
      chooseLayerGroupDestination(destination=>changeLayer('グループを移動しました。',tx=>tx.moveGroupIntoGroup(group.id,destination)));
    });
    button('解除',group.name+'をグループ解除する',()=>{
      changeLayer('グループを解除しました。',tx=>tx.dissolveLayerGroup(group.id));
    });
    return row;
  }

  let groupStructurePreview:HTMLDialogElement|null=null;

  function editGroupStructure(group:LayerGroup){
    const drawing=host.surface,artwork=host.controller.document,head=artwork.head;
    if(!drawing||drawing.busy||host.busy)return;
    groupStructurePreview?.close('cancel');
    const dialog=document.createElement('dialog'),body=document.createElement('form');
    dialog.className='layer-blend-dialog';dialog.setAttribute('aria-label','グループ構造を見比べる');
    const title=document.createElement('strong');title.textContent=group.name+'の合成範囲';
    body.method='dialog';
    const mode=document.createElement('select');
    mode.add(new Option('下のレイヤーまで合成する','pass-through'));mode.add(new Option('グループの中で合成する','isolated'));
    mode.value=group.compositing??'pass-through';
    const choose=document.createElement('label');choose.append('合成する範囲',mode);
    const detail=document.createElement('output');detail.setAttribute('role','status');
    const stages=document.createElement('details'),stageName=document.createElement('summary');
    stageName.textContent='変化が出るレイヤーと処理の順番';stages.append(stageName);
    const rows=document.createElement('ul');
    for(const id of group.members){
      const layer=artwork.root.getLayer(id),clip=artwork.root.clippingSource(id);
      const sequence=[
        layer.deformation?'保持した変形を適用':'元の絵',
        ...(layer.blend?.effect?.enabled?['効果用マスクで色を調整']:[]),
        ...(layer.vectorMask?.enabled?['レイヤーマスク']:[]),
        ...(clip?['「'+clip.name+'」でクリップ']:[]),
        layer.blend?.tone?'色の範囲に応じて合成':'合成'
      ];
      const row=document.createElement('li');
      row.textContent=layer.name+'  '+sequence.join(' → ');
      rows.append(row);
    }
    stages.append(rows);
    const compare=document.createElement('button');compare.type='button';
    const cancel=document.createElement('button');cancel.type='submit';cancel.value='cancel';cancel.textContent='取り消す';
    const apply=document.createElement('button');apply.type='submit';apply.value='apply';apply.textContent='構造を確定';
    let before=false;
    const reflect=()=>{
      drawing.setIsolationPreview(before?null:{id:group.id,isolated:mode.value==='isolated'});
      compare.textContent=before?'変更後を見る':'変更前を見る';
      compare.setAttribute('aria-pressed',String(before));
      const count=group.members.filter(id=>{
        const blend=artwork.root.getLayer(id).blend;
        return blend&&(blend.mode!=='normal'||blend.tone?.source==='backdrop');
      }).length;
      detail.textContent=(before?'変更前。':'変更後の仮表示。')+
        (count?count+'枚で下の色との混ざり方が変わる可能性があります。':'現在の処理順で、元のレイヤーと関連を保持します。');
      apply.disabled=mode.value===(group.compositing??'pass-through');
    };
    compare.onclick=()=>{before=!before;reflect();};
    mode.onchange=()=>{before=false;reflect();};
    const actions=document.createElement('menu');actions.append(compare,cancel,apply);
    body.append(title,choose,detail,stages,actions);dialog.append(body);document.body.append(dialog);
    groupStructurePreview=dialog;
    dialog.addEventListener('close',()=>{
      dialog.remove();
      if(groupStructurePreview!==dialog)return;
      groupStructurePreview=null;
      if(host.surface===drawing)drawing.setIsolationPreview(null);
      if(dialog.returnValue!=='apply')return;
      if(host.controller.document!==artwork||artwork.head!==head||host.surface!==drawing){
        byId('status').textContent='作品が変更されたため構造を確定できませんでした。開き直してください。';return;
      }
      changeLayer('グループの合成範囲を変更しました。',tx=>tx.updateLayerGroup(group.id,{
        compositing:mode.value==='isolated'?'isolated':'pass-through'
      }));
    },{once:true});
    host.shellUi.setLayerPage(false);showEditorDialog(dialog,false);reflect();mode.focus();
  }
  byId<HTMLButtonElement>('layerDestination').onclick=()=>{
    const ids=new Set([host.controller.selectedLayerId]);
    chooseLayerGroupDestination(destination=>changeLayer('レイヤーを移動しました。',tx=>tx.moveLayersIntoGroup(ids,destination)));
  };
  byId<HTMLButtonElement>('layerBatchDestination').onclick=()=>{
    const ids=new Set(state.ids);
    chooseLayerGroupDestination(destination=>changeLayer('選んだレイヤーを移動しました。',tx=>tx.moveLayersIntoGroup(ids,destination)));
  };
  function createLayerGroup(ids:ReadonlySet<LayerId>){
    const artwork=host.controller.document,root=artwork.root;
    const positions=root.rootLayerIds.flatMap((id,index)=>ids.has(id)?[index]:[]);
    if(!positions.length)return;
    const separated=positions.at(-1)!-positions[0]!+1!==positions.length;
    let count=1;while(root.layerGroups.some(group=>group.name==='グループ '+count))count++;
    const name='グループ '+count;
    changeLayer(separated?'レイヤーを移動してグループにまとめました。':'レイヤーをグループにまとめました。',
      tx=>tx.createLayerGroup(ids,name,separated));
  }
  byId<HTMLButtonElement>('layerBatchGroup').onclick=()=>void createLayerGroup(new Set(state.ids));
  byId<HTMLButtonElement>('layerGroupSelected').onclick=()=>void createLayerGroup(new Set([host.controller.selectedLayerId]));

  return {groupLayerRow,cancel:()=>groupStructurePreview?.close('cancel')};
}

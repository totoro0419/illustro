import {appConfirm,appPrompt} from '../ui/appDialogs';
import {combineSelection,type CombineMode,type MaskData} from './mask';
import type {SelectionJobs} from './jobs';
import {listSavedSelections,saveNamedSelection,loadNamedSelection,deleteNamedSelection} from './store';

type NamedState={
  source:()=>{id:string;width:number;height:number}|null;
  jobs:SelectionJobs;
  active:()=>MaskData|null;
  mode:()=>CombineMode;
  publish:(mask:MaskData)=>void;
};
export function installNamedSelections(saveArea:HTMLElement,status:HTMLElement,state:NamedState){
  const {source,jobs}=state;
  function asButton(label:string,run:()=>void){
    const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=run;
    return button;
  }
  const named=document.createElement('select');named.setAttribute('aria-label','保存した選択範囲');
  const save=asButton('名前を付けて保存',()=>void saveCurrent());
  const overwrite=asButton('選んだ保存を上書き',()=>void saveCurrent(true));
  const load=asButton('保存した範囲を使う',()=>void loadCurrent());
  const remove=asButton('保存した範囲を削除',()=>void deleteCurrent());
  const savedPreview=document.createElement('canvas');
  savedPreview.width=112;savedPreview.height=80;
  savedPreview.hidden=true;savedPreview.setAttribute('role','img');
  savedPreview.setAttribute('aria-label','保存した選択範囲の形');
  savedPreview.style.cssText='grid-column:1/-1;width:112px;height:80px;max-width:100%;image-rendering:pixelated;border:1px solid var(--a-border,#aaa);border-radius:6px;';
  let previewRequest=0,listRequest=0;
  function refresh(){
    const hasSaved=named.options.length>1, chosen=!!named.value;
    save.disabled=!state.active();overwrite.disabled=save.disabled||!chosen;
    load.hidden=remove.hidden=overwrite.hidden=!chosen;
    picker.hidden=!hasSaved;
    const fold=saveArea.closest('details');
    if(fold)fold.hidden=!hasSaved&&save.disabled;
  }
  async function updateNamedPreview(){
    const id=named.value,doc=source(),current=++previewRequest;
    savedPreview.hidden=true;
    if(!id||!doc)return;
    try{
      const entry=(await listSavedSelections(doc.id)).find(item=>item.id===id);
      if(!entry||current!==previewRequest||source()?.id!==doc.id||named.value!==id)return;
      const mask=await loadNamedSelection(entry);
      if(current!==previewRequest||source()?.id!==doc.id||named.value!==id)return;
      const ctx=savedPreview.getContext('2d');
      if(!ctx)return;
      const image=ctx.createImageData(savedPreview.width,savedPreview.height);
      const pixels=image.data;
      for(let y=0;y<savedPreview.height;y++)for(let x=0;x<savedPreview.width;x++){
        const sx=Math.min(mask.width-1,Math.floor((x+.5)*mask.width/savedPreview.width));
        const sy=Math.min(mask.height-1,Math.floor((y+.5)*mask.height/savedPreview.height));
        const value=mask.alpha[sy*mask.width+sx]!;
        const i=(y*savedPreview.width+x)*4;
        const base=(x+y)%2?242:223;
        pixels[i]=Math.round(base*(255-value)/255+49*value/255);
        pixels[i+1]=Math.round(base*(255-value)/255+154*value/255);
        pixels[i+2]=Math.round(base*(255-value)/255+207*value/255);
        pixels[i+3]=255;
      }
      ctx.putImageData(image,0,0);
      savedPreview.hidden=false;
    }catch{
      if(current===previewRequest)savedPreview.hidden=true;
    }
  }
  named.onchange=()=>{refresh();void updateNamedPreview();};
  const picker=document.createElement('div');picker.style.gridColumn='1/-1';
  picker.append(named);
  saveArea.append(save,picker,savedPreview,load,overwrite,remove);
  async function update(preferred?:string){
    const doc=source();if(!doc)return;
    const request=++listRequest;
    try{
      const list=await listSavedSelections(doc.id);
      if(request!==listRequest||source()?.id!==doc.id)return;
      const selected=preferred??named.value;
      named.replaceChildren(new Option('保存した範囲を選ぶ',''),...list.map(x=>new Option(x.name,x.id)));
      if(list.some(item=>item.id===selected))named.value=selected;
      refresh();void updateNamedPreview();
    }catch(error){if(request===listRequest&&source()?.id===doc.id)status.textContent=String(error);}
  }
  async function saveCurrent(replace=false){
    const doc=source(),mask=state.active(),id=named.value;
    if(!doc||!mask||replace&&!id)return;
    const valid=()=>source()?.id===doc.id&&state.active()===mask&&(!replace||named.value===id);
    try{
      let name:string|null;
      if(replace){
        const entry=(await listSavedSelections(doc.id)).find(item=>item.id===id);
        if(!valid())return;
        if(!entry)throw Error('上書きする保存済み範囲が見つかりません。');
        if(!await appConfirm('「'+entry.name+'」の保存内容を現在の選択範囲に置き換えますか？'))return;
        name=entry.name;
      }else name=await appPrompt('選択範囲の名前','選択範囲');
      if(!name||!valid())return;
      const saved=await saveNamedSelection(doc.id,name,mask,replace?id:undefined);
      if(source()?.id!==doc.id)return;
      await update(saved.id);
      if(valid())status.textContent=replace?'「'+name+'」を上書きしました。':'選択範囲を保存しました。';
    }catch(error){if(valid())status.textContent=String(error);}
  }
  async function loadCurrent(){
    const doc=source(),id=named.value;if(!doc)return;
    const request=jobs.start('named'),previous=state.active(),mode=state.mode();
    const valid=()=>jobs.owns(request)&&source()?.id===doc.id&&named.value===id;
    try{
      const entry=(await listSavedSelections(doc.id)).find(x=>x.id===id);
      if(!valid())return;
      if(!entry)throw Error('保存した範囲が見つかりません。');
      const mask=await loadNamedSelection(entry);
      if(!valid())return;
      if(mask.width!==doc.width||mask.height!==doc.height)throw Error('キャンバスサイズが違います。移し替えるときは座標を調整してください。');
      state.publish(combineSelection(previous,mask,mode));
    }catch(error){if(valid())status.textContent=String(error);}
    finally{jobs.finish(request);}
  }
  async function deleteCurrent(){
    const doc=source(),id=named.value;if(!doc||!id)return;
    try{
      if(!await appConfirm('保存した選択範囲を削除しますか？ 現在の選択は維持します。'))return;
      if(source()?.id!==doc.id||named.value!==id)return;
      await deleteNamedSelection(id);
      if(source()?.id===doc.id)await update();
    }catch(error){if(source()?.id===doc.id)status.textContent=String(error);}
  }
  return {refresh,update,saveCurrent};
}

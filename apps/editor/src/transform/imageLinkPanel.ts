import {icon} from '../ui/icons';
import {toolConfirmation} from '../ui/toolConfirmation';
import type {LayerId,LayerImageLink} from '@illustro/core';
import {button,labelledField,numberField,selectField} from '../artwork/tools';

type ImageDraft=Readonly<{before:ImageData|null;after:ImageData;description:string;apply:()=>Promise<void>}>;
type ImageActions=Readonly<{
  current:()=>{name:string;link:LayerImageLink|null;missing:boolean};
  sources:()=>readonly {id:LayerId;name:string}[];
  prepare:(action:'link'|'embed'|'update'|'reselect'|'instance'|'rebind'|'move',source?:LayerId,position?:{x:number;y:number})=>Promise<ImageDraft|null>;
  finish:(action:'embed'|'independent')=>Promise<void>;
}>;
export function installImageLinkPanel(host:HTMLElement,api:ImageActions){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';panel.dataset.editPanel='image-link';panel.dataset.studioPanel='links';
  panel.dataset.toolPanel='links';
  const heading=document.createElement('summary');heading.textContent='画像を配置・編集';
  const meta=document.createElement('output');meta.setAttribute('role','status');
  const options=document.createElement('div');options.className='c06-clipboard-grid';
  const source=selectField(options,'元にする画像レイヤー',[]);
  const positioned=document.createElement('input');positioned.type='checkbox';labelledField(options,'配置する座標を指定',positioned);
  const x=numberField(options,'左端 X（px）',0,0,8192),y=numberField(options,'上端 Y（px）',0,0,8192);
  const status=document.createElement('output');status.setAttribute('role','status');
  const images=document.createElement('div');images.className='c06-clipboard-grid';
  const pre=document.createElement('canvas'),post=document.createElement('canvas');
  function figure(canvas:HTMLCanvasElement,label:string){
    const holder=document.createElement('figure'),caption=document.createElement('figcaption');caption.textContent=label;
    canvas.style.maxWidth='100%';holder.append(canvas,caption);images.append(holder);return holder;
  }
  const prior=figure(pre,'現在の画像');figure(post,'適用後の候補');images.hidden=true;
  let draft:ImageDraft|null=null,generation=0,previousLink:LayerImageLink|null|undefined;
  function positionFields(){
    x.closest('label')!.hidden=y.closest('label')!.hidden=!positioned.checked;
    move.hidden=!positioned.checked||!previousLink;
  }
  function refresh(){
    if(!panel.open)return;
    const {name,link,missing}=api.current(),list=api.sources(),previous=source.value;
    if(previousLink!==link){
      previousLink=link;clear();status.textContent='';
      positioned.checked=false;x.value=String(link?.x??0);y.value=String(link?.y??0);
    }
    positionFields();
    source.closest('label')!.hidden=copy.hidden=list.length===0;
    update.hidden=reselect.hidden=link?.kind!=='linked';
    rebind.hidden=link?.kind!=='instance'||list.length===0;
    independent.hidden=!link;embed.hidden=!link||link.kind==='embedded';
    meta.hidden=!link;
    source.replaceChildren(...(list.length===1?[]:[new Option('選択してください','')]),...list.map(item=>new Option(item.name,item.id)));
    if(list.some(item=>item.id===previous))source.value=previous;
    meta.textContent=link?name+'　'+(link.kind==='linked'?'外部リンク':link.kind==='embedded'?'作品に埋め込み':'同じ元画像の複製')+
      ' ／ '+link.name+(missing?' ／ 元の画像が見つかりません。保存済みの絵は表示されます。':''):name+'。画像の参照なし';
  }
  function render(canvas:HTMLCanvasElement,image:ImageData){
    canvas.width=image.width;canvas.height=image.height;canvas.getContext('2d')?.putImageData(image,0,0);
  }
  async function prepare(action:Parameters<ImageActions['prepare']>[0],sourceId?:LayerId){
    clear();
    const request=generation;
    const candidate=await api.prepare(action,sourceId,positioned.checked?{x:x.valueAsNumber,y:y.valueAsNumber}:undefined);
    if(request!==generation||!panel.open)return;
    draft=candidate;
    if(!draft){status.textContent='見つかった元画像は現在の版と同じです。';return;}
    if(draft.before)render(pre,draft.before);
    render(post,draft.after);prior.hidden=!draft.before;
    images.hidden=apply.hidden=cancel.hidden=false;apply.disabled=false;status.textContent=draft.description;
    images.scrollIntoView({block:'nearest'});
  }
  function clear(){generation++;draft=null;images.hidden=apply.hidden=cancel.hidden=true;apply.disabled=true;}
  const apply=button('表示した候補を確定',async()=>{
    if(!draft)return;
    await draft.apply();clear();refresh();status.textContent='画像の設定を反映しました。';
  },status);
  apply.disabled=true;
  const act=(label:string,action:Parameters<ImageActions['prepare']>[0])=>button(label,()=>prepare(action),status);
  const target=(label:string,action:'instance'|'rebind')=>button(label,()=>{
    if(!source.value)throw Error('元にする画像レイヤーを選んでください。');
    return prepare(action,source.value as LayerId);
  },status);
  const update=act('更新を確認','update'),reselect=act('元ファイルを選び直す','reselect');
  const copy=target('同じ画像を参照する複製を作る','instance'),move=act('位置を変更','move'),rebind=target('複製の元を選び直す','rebind');
  const embed=button('現在の画像を埋め込む',async()=>{await api.finish('embed');refresh();},status);
  const independent=button('独立した描画レイヤーにする',async()=>{await api.finish('independent');refresh();},status);
  const cancel=button('候補を取り消す',()=>{clear();status.textContent='';},status);
  const files=document.createElement('div');files.className='image-link-files';
  const linked=act('リンクして配置','link'),embedded=act('埋め込んで配置','embed');
  linked.insertAdjacentHTML('afterbegin',icon('open'));embedded.insertAdjacentHTML('afterbegin',icon('reference'));
  linked.title='ファイルの更新を反映できる画像を配置';embedded.title='元ファイルがなくても使える画像を配置';
  files.append(embedded,linked);
  options.append(move,update,reselect,copy,rebind,embed,independent);
  const actions=document.createElement('div');actions.className='layout-confirm';
  actions.append(toolConfirmation(cancel,'cancel'),toolConfirmation(apply,'apply'));
  options.addEventListener('change',()=>{positionFields();clear();status.textContent='';});
  clear();
  panel.append(heading,files,meta,options,images,actions,status);
  host.append(panel);
  panel.ontoggle=()=>{if(panel.open)refresh();else clear();};
  panel.addEventListener('illustro:open-layer-settings',()=>{
    host.dataset.activeToolPanel='links';
    panel.open=true;refresh();
    requestAnimationFrame(()=>panel.scrollIntoView({block:'start'}));
  });
  return {refresh};
}

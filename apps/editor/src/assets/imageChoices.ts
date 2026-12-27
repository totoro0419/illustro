import {showEditorDialog} from '../ui/appDialogs';
import {getAsset,listAssets,markAssetUsed,type AssetInfo} from './library';
import {materialUseRoute} from './materialUseRouting';
import './imageChoices.css';

export function thumbnailObserver(read=getAsset){
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting||!(entry.target instanceof HTMLCanvasElement))continue;
      const canvas=entry.target,assetId=canvas.dataset.assetThumbnail;
      observer.unobserve(canvas);
      if(assetId&&canvas.isConnected)void drawAssetThumbnail(canvas,assetId,read);
    }
  });
  return observer;
}

export function thumbnail(observer:IntersectionObserver,id:string){
  const canvas=document.createElement('canvas');
  canvas.className='asset-card-thumbnail';canvas.width=112;canvas.height=80;
  canvas.dataset.assetThumbnail=id;canvas.ariaHidden='true';
  observer.observe(canvas);return canvas;
}

async function drawAssetThumbnail(canvas:HTMLCanvasElement,assetId:string,read:typeof getAsset){
  try{
    const entry=await read(assetId);
    if(!entry||!canvas.isConnected)return;
    const bitmap=await createImageBitmap(entry.data);
    try{
      const context=canvas.getContext('2d');
      if(!context||!canvas.isConnected)return;
      const scale=Math.min(canvas.width/bitmap.width,canvas.height/bitmap.height);
      const width=bitmap.width*scale,height=bitmap.height*scale;
      context.drawImage(bitmap,(canvas.width-width)/2,(canvas.height-height)/2,width,height);
    }finally{bitmap.close();}
  }catch{canvas.hidden=true;}
}

type BrushChoice={kind:'tip'|'texture';onChoose:(file:File)=>void};
export function installBrushAssetPicker(){
  document.addEventListener('studio:choose-brush-asset',event=>{
    const choice=(event as CustomEvent<BrushChoice>).detail;
    if(!choice||!['tip','texture'].includes(choice.kind)||typeof choice.onChoose!=='function')return;
    chooseImage(choice.kind,asset=>choice.onChoose(new File([asset.data],asset.name,{type:asset.mime})));
  });
}

// Filter by the receiving tool's actual decoder limits, including the smaller
// file limit when the user is editing an existing brush.
function allowed(kind:BrushChoice['kind']|'reference',item:AssetInfo){
  if(item.deleted||item.hidden)return false;
  if(kind==='reference')return item.kind==='reference'&&item.mime.startsWith('image/');
  return materialUseRoute(item)==='brush-'+kind&&item.bytes<=8*1024*1024&&['image/png','image/jpeg','image/webp'].includes(item.mime);
}

export function chooseImage(kind:BrushChoice['kind']|'reference',apply:(asset:AssetInfo&{data:Blob})=>void|Promise<void>){
  const dialog=document.createElement('dialog');dialog.className='illustro-app-dialog studio-image-picker';
  const body=document.createElement('section');body.className='illustro-app-dialog-content';
  const title=document.createElement('h2');title.textContent=kind==='reference'?'参考画像を選ぶ':kind==='tip'?'先端を選ぶ':'質感を選ぶ';
  dialog.ariaLabel=title.textContent;
  const close=document.createElement('button');close.type='button';close.textContent='戻る';close.onclick=()=>dialog.close();
  const query=document.createElement('input');query.type='search';query.placeholder='素材名・タグで検索';query.ariaLabel=query.placeholder;
  const list=document.createElement('div');list.className='studio-image-grid';
  const message=document.createElement('output');message.role='status';message.textContent='素材を読み込んでいます…';
  const thumbs=thumbnailObserver();
  let items:AssetInfo[]=[],busy=false;
  function render(){
    thumbs.disconnect();list.replaceChildren();
    const q=query.value.trim().toLowerCase();
    const matches=items.filter(v=>[v.name,...v.tags].join(' ').toLowerCase().includes(q));
    message.textContent=matches.length?'':q?'条件に合う素材がありません。':kind==='reference'?'素材庫に参考画像がありません。戻って「資料を追加」から読み込めます。':
      '使える素材がありません。素材庫に'+(kind==='tip'?'ブラシ先端':'紙・質感・模様')+'として8 MB以下のPNG、JPEG、WebPを追加してください。';
    for(const item of matches){
      const b=document.createElement('button');b.type='button';b.title=item.name;b.dataset.userContent='';
      const label=document.createElement('span');label.textContent=item.name;
      b.append(thumbnail(thumbs,item.id),label);
      b.onclick=async()=>{
        if(busy)return;
        busy=true;
        try{
          const asset=await getAsset(item.id);
          if(!dialog.open)return;
          if(!asset||!allowed(kind,asset))throw Error('この素材は現在使用できません。');
          await apply(asset);
          dialog.close();
          void markAssetUsed(item.id).catch(()=>{/* Usage tracking is optional. */});
        }catch(e){message.textContent=e instanceof Error?e.message:String(e);}
        finally{busy=false;}
      };
      list.append(b);
    }
  }
  query.oninput=render;
  dialog.onclose=()=>{thumbs.disconnect();dialog.remove();};
  dialog.onkeydown=e=>e.stopPropagation();
  body.append(title,query,list,message,close);dialog.append(body);document.body.append(dialog);
  showEditorDialog(dialog);close.focus({preventScroll:true});
  void listAssets().then(entries=>{
    if(!dialog.open)return;
    items=entries.filter(item=>allowed(kind,item)).sort((a,b)=>Number(b.favorite)-Number(a.favorite)||(b.lastUsedAt??b.updatedAt)-(a.lastUsedAt??a.updatedAt));
    render();
  }).catch(e=>{message.textContent=String(e);});
}

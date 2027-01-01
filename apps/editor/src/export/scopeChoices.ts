import {installExportMotion} from './exportMotion';
import type {LayerThumbnailList} from '../ui/layerThumbnailList';
import type {MaskData} from '../selection/mask';
import {icon} from '../ui/icons';
import './scopeChoices.css';

type Size=Readonly<{width:number;height:number}>;
type ScopeState={active:string;solo?:string|undefined;size:Size;mask:MaskData|null;bounds:Size|null};
function outline(size:Size,mask:MaskData|null){
  const frame=document.createElement('i'),factor=34/Math.max(size.width,size.height);
  const w=Math.max(1,Math.round(size.width*factor)),h=Math.max(1,Math.round(size.height*factor));
  frame.style.width=w+'px';frame.style.height=h+'px';
  if(!mask)return frame;
  // Sample the whole mask at icon resolution. An empty sample of a very thin
  // selection falls back to the selection glyph rather than showing a blank.
  const image=document.createElement('canvas');image.width=w*2;image.height=h*2;
  const ctx=image.getContext('2d');
  if(ctx){
    ctx.fillStyle='#546ec6';
    let filled=false;
    for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++){
      const i=Math.floor((y+.5)*mask.height/image.height)*mask.width+Math.floor((x+.5)*mask.width/image.width);
      const a=mask.alpha[i];if(!a)continue;
      filled=true;ctx.globalAlpha=a/255;ctx.fillRect(x,y,1,1);
    }
    if(filled){frame.append(image);return frame;}
  }
  frame.style.width=frame.style.height='30px';frame.innerHTML=icon('selection');return frame;
}

export function installExportScopes(dialog:HTMLDialogElement,thumbnails:LayerThumbnailList){
  const get=<T extends HTMLElement=HTMLElement>(id:string)=>dialog.querySelector<T>('#'+id)!;
  const scope=get<HTMLSelectElement>('exportLayerScope'),scopeRow=get('exportLayerScopeRow');
  const row=document.createElement('div');row.id='exportScopeChoices';row.role='group';row.ariaLabel='書き出す範囲';
  scopeRow.hidden=true;scopeRow.before(row);
  const collapse=document.createElement('details'),summary=document.createElement('summary'),dimensions=document.createElement('span');
  collapse.id='exportDetails';summary.append('サイズ・詳細',dimensions);
  const scale=get<HTMLInputElement>('exportPixelScale'),dpi=get('exportDpiRow');
  const meta=get('exportPngMetadata'),presets=get('rasterExportPreset').closest('details')!;
  scopeRow.after(get('exportQualityRow'),collapse,presets);
  collapse.append(summary,scale.closest('label')!,dpi,get('exportWebpMode'),meta,get('exportCompareRaster'),get('exportRasterComparison'));
  const refresh=thumbnails.attachList(row);
  const motion=installExportMotion(dialog,row);
  let full:Size|null=null,part:Size|null=null;
  function sync(){
    const previous=row.querySelector('[aria-pressed=true]');
    for(const b of row.querySelectorAll('button'))b.ariaPressed=String(scope.value===b.value);
    motion(previous,row.querySelector('[aria-pressed=true]'));
    const size=scope.value==='selection'?part:full;
    const factor=scale.valueAsNumber;
    dimensions.textContent=size&&scale.validity.valid?size.width*factor+' × '+size.height*factor+' px':'サイズを確認';
  }
  scope.addEventListener('change',sync);scale.addEventListener('input',sync);
  scale.addEventListener('invalid',()=>{collapse.open=true;});
  get('rasterExportPreset').addEventListener('change',sync);
  return ({active,solo,size,mask,bounds}:ScopeState)=>{
    full={width:size.width,height:size.height};part=bounds;
    row.replaceChildren();
    for(const value of ['artwork','active','selection','solo']){
      const option=Array.from(scope.options).find(item=>item.value===value);
      if(!option||option.disabled||value==='solo'&&solo===active)continue;
      const b=document.createElement('button');b.type='button';b.value=value;
      const caption=document.createElement('span'),mark=document.createElement('span');
      const layer=value==='active'?active:value==='solo'?solo:undefined;
      if(layer){
        const preview=document.createElement('canvas');preview.width=preview.height=96;
        preview.dataset.thumbnailLayer=layer;mark.append(preview);
        caption.textContent=value==='active'?'今の層':'単独表示';
        const name=document.createElement('small');name.dataset.userContent='';name.textContent=option.text;
        caption.append(name);
      }else{
        mark.append(outline(size,value==='selection'?mask:null));
        caption.textContent=value==='selection'?'選択部分':'全体';
      }
      b.title=b.ariaLabel=option.text;b.append(mark,caption);row.append(b);
      b.onclick=()=>{scope.value=value;scope.dispatchEvent(new Event('change',{bubbles:true}));};
    }
    sync();refresh();
  };
}

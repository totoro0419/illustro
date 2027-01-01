import {liveText} from '../ui/liveText';
import {icon} from '../ui/icons';
import './visualControls.css';

const colors:Record<string,string>={red:'#cb3b47',orange:'#e47325',yellow:'#bc8a00',green:'#32815b',blue:'#3373bd',purple:'#8a53bc'};

export function tagChoices(field:HTMLSelectElement){
  const filter=field.id==='layerTagFilter';
  const bar=document.createElement('div');bar.className='layer-tag-choices';bar.role='group';
  bar.ariaLabel=filter?'色タグで絞り込む':'選択レイヤーの色タグ';
  field.dataset.workspaceNative='';field.closest('label')!.hidden=true;
  field.closest('label')!.after(bar);
  const choices=[...field.options].map(option=>{
    const button=document.createElement('button');button.type='button';
    button.ariaLabel=button.title=option.label;
    const color=colors[option.value];
    if(color){
      const dot=document.createElement('i');dot.style.backgroundColor=color;
      button.append(dot);
    }else button.textContent=option.value==='none'?'なし':option.label;
    button.onclick=()=>{
      if(field.disabled||field.value===option.value)return;
      field.value=option.value;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
      sync();
    };
    bar.append(button);return {button,option};
  });
  function sync(){
    for(const {button,option} of choices){
      button.ariaPressed=String(field.value===option.value);
      button.disabled=field.disabled;
    }
  }
  field.addEventListener('change',sync);field.addEventListener('layer-tag-sync',sync);sync();
  return sync;
}

export function partialLocks(alpha:HTMLButtonElement,full:HTMLButtonElement,content:HTMLButtonElement,position:HTMLButtonElement){
  const more=document.createElement('details');more.className='layer-lock-options';
  const title=document.createElement('summary');title.textContent='ロックの詳細';
  const group=document.createElement('div');group.className='layer-order-actions';
  alpha.closest('.layer-order-actions')!.before(more);more.append(title,group);
  group.append(full,alpha,content,position);
  const sync=()=>{
    const active=[content,position].flatMap((b,i)=>b.ariaPressed==='true'?[i?'位置':'内容']:[]);
    liveText(title,active.length?'ロック中　'+active.join('・'):'ロックの詳細');
  };
  const observer=new MutationObserver(sync);
  for(const b of [content,position])observer.observe(b,{attributes:true,attributeFilter:['aria-pressed']});
  const quick=document.createElement('button');quick.type='button';quick.id='layerQuickAlpha';
  quick.innerHTML=icon('alphaLock');quick.onclick=()=>alpha.click();
  const syncQuick=()=>{
    quick.ariaPressed=alpha.ariaPressed;
    quick.ariaLabel=quick.title=alpha.ariaPressed==='true'?'透明部分の保護を解除':'透明部分を保護';
    quick.disabled=alpha.disabled;
  };
  new MutationObserver(syncQuick).observe(alpha,{attributes:true,attributeFilter:['aria-pressed','disabled']});
  syncQuick();
  return {more,quick};
}

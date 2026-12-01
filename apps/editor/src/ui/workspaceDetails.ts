import {icon} from './icons';

// Only one details pane may occupy a dock at a time, even when several
// editors share the same parent panel.
const detailClosers=new WeakMap<HTMLElement,()=>void>();

export function installWorkspaceDetails(title:string,belongsTo:string,opener:HTMLButtonElement){
  const dock=document.getElementById('rightDock')!;
  const detail=document.createElement('aside');
  detail.className='workspace-details-pane';
  detail.setAttribute('aria-label',title);
  detail.hidden=true;

  const header=document.createElement('header');
  const label=document.createElement('strong');label.textContent=title;
  const close=document.createElement('button');close.type='button';close.innerHTML=icon('back');
  close.setAttribute('aria-label',title+'だけ閉じる');
  header.append(close,label);

  const body=document.createElement('div');
  body.className='workspace-details-body';
  detail.append(header,body);dock.append(detail);

  const belongs=()=>dock.dataset.panel===belongsTo&&!dock.classList.contains('dock-collapsed');
  const show=(open:boolean)=>{
    const visible=open&&belongs();
    if(visible)for(const other of dock.querySelectorAll<HTMLElement>('.workspace-details-pane:not([hidden])')){
      if(other!==detail)detailClosers.get(other)?.();
    }
    detail.hidden=!visible;
    opener.setAttribute('aria-expanded',String(!detail.hidden));
    dock.classList.toggle('with-workspace-details',Boolean(dock.querySelector('.workspace-details-pane:not([hidden])')));
  };
  const baseId=belongsTo+'Details';
  let uniqueId=baseId,index=2;
  while(document.getElementById(uniqueId))uniqueId=baseId+'-'+index++;
  detail.id=uniqueId;
  detailClosers.set(detail,()=>show(false));
  opener.setAttribute('aria-controls',detail.id);
  opener.setAttribute('aria-expanded','false');
  opener.onclick=()=>{
    const opening=detail.hidden===true;
    show(opening);
    if(opening&&!detail.hidden)close.focus({preventScroll:true});
  };
  close.onclick=()=>{show(false);if(opener.checkVisibility())opener.focus({preventScroll:true});};
  detail.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!document.querySelector(':popover-open')){
      event.preventDefault();close.click();
    }
  });
  new MutationObserver(()=>{
    if(!detail.hidden&&!belongs())show(false);
  }).observe(dock,{attributes:true,attributeFilter:['class','data-panel']});
  return {body,show};
}

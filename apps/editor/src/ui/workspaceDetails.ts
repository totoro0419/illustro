import {panelMotion,stopPanelMotion} from './panelMotion';
import {cue,sequence} from './flowMotion';
import {detailOrigin} from './studioFlow';
import {icon} from './icons';

// Only one details pane may occupy a dock at a time, even when several
// editors share the same parent panel.
const detailClosers=new WeakMap<HTMLElement,()=>void>();

export function installWorkspaceDetails(title:string,belongsTo:string,opener:HTMLButtonElement,options:{onVisibility?:(visible:boolean)=>void;onEscape?:()=>boolean}={}){
  const dock=document.getElementById('rightDock')!;
  const detail=document.createElement('aside');
  detail.className='workspace-details-pane';detail.dataset.ownerPanel=belongsTo;
  detail.setAttribute('aria-label',title);
  detail.hidden=true;

  const header=document.createElement('header');
  const label=document.createElement('strong');label.textContent=title;
  const close=document.createElement('button');close.type='button';close.innerHTML=icon('back');close.className='workspace-detail-back';
  close.setAttribute('aria-label','戻る');
  const closeIcon=document.createElement('button');closeIcon.type='button';closeIcon.innerHTML=icon('close');closeIcon.ariaLabel='パネルを閉じる';closeIcon.className='workspace-detail-close';
  header.append(close,label,closeIcon);

  const body=document.createElement('div');
  body.className='workspace-details-body';
  detail.append(header,body);dock.append(detail);

  const belongs=()=>!dock.classList.contains('dock-collapsed')&&
    (belongsTo==='layers'?dock.dataset.panel==='layers':dock.dataset.panel!=='layers'&&
    (dock.dataset.panel===belongsTo||opener.closest('#boxStack .workspace-box')?.checkVisibility()===true));
  let position=0,anchor:ReturnType<typeof detailOrigin>;
  body.addEventListener('scroll',()=>{if(!detail.hidden&&body.clientHeight)position=body.scrollTop;},{passive:true});
  const show=(open:boolean)=>{
    const visible=open&&belongs();
    // Closing a dock also closes its layer details, even when the user
    // never opened them. Leave an already hidden pane completely alone.
    if(!visible&&detail.hidden)return;
    if(visible&&detail.hidden)anchor=detailOrigin(opener);
    const width=visible?(parseFloat(dock.style.getPropertyValue('--detail-dock-width'))||dock.getBoundingClientRect().width):0;
    if(visible)for(const other of dock.querySelectorAll<HTMLElement>('.workspace-details-pane:not([hidden])')){
      if(other!==detail)detailClosers.get(other)?.();
    }
    const changed=detail.hidden===visible;
    const reversing=detail.inert&&visible;
    detail.inert=false;
    if(!visible)stopPanelMotion(detail);
    if(changed&&!visible&&body.clientHeight)position=body.scrollTop;
    detail.hidden=!visible;
    if(changed&&visible&&position)body.scrollTop=position;
    opener.setAttribute('aria-expanded',String(!detail.hidden));
    const shown=dock.querySelector('.workspace-details-pane:not([hidden])');
    const hasDetails=!!shown;
    dock.toggleAttribute('data-effect-editor',!!shown?.classList.contains('fx-editor'));
    if(hasDetails&&visible&&width>0)dock.style.setProperty('--detail-dock-width',width+'px');
    dock.classList.toggle('with-workspace-details',hasDetails);
    document.getElementById('splitter')?.toggleAttribute('data-detail-open',hasDetails);
    if(!hasDetails)dock.style.removeProperty('--detail-dock-width');
    if(changed)options.onVisibility?.(visible);
    if(!visible){anchor=undefined;detail.style.removeProperty('transform-origin');}
    if(visible&&(changed||reversing)){
      panelMotion(detail,true,undefined,false,0,anchor);
      if(changed)sequence(body,':scope > :is(label,section,div,details,fieldset,button)','y',5);
    }
  };
  document.addEventListener('illustro:panel-jump',e=>{
    if(!detail.hidden&&(e as CustomEvent<string>).detail!==belongsTo)show(false);
  });
  const baseId=belongsTo+'Details';
  let uniqueId=baseId,index=2;
  while(document.getElementById(uniqueId))uniqueId=baseId+'-'+index++;
  detail.id=uniqueId;
  detailClosers.set(detail,()=>show(false));
  opener.setAttribute('aria-controls',detail.id);
  opener.setAttribute('aria-expanded','false');
  opener.onclick=()=>{
    const opening=detail.hidden===true||detail.inert;
    if(!opening){close.click();return;}
    show(true);
    if(opening&&!detail.hidden)close.focus({preventScroll:true});
  };
  close.onclick=()=>{
    if(detail.hidden||detail.inert)return;
    detail.inert=true;
    const source=anchor?.origin;
    panelMotion(detail,false,()=>{
      show(false);
      cue(source?.isConnected&&source.checkVisibility()?source:opener);
      if(document.activeElement===document.body&&opener.checkVisibility())opener.focus({preventScroll:true});
    },false,0,anchor);
  };
  // Keep the detail visible while its parent exits. The dock observer retires it.
  closeIcon.onclick=()=>dock.dispatchEvent(new Event('illustro:close-dock'));
  detail.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector(':popover-open')){
      event.preventDefault();event.stopPropagation();if(!options.onEscape?.())close.click();
    }
  });
  new MutationObserver(()=>{
    if(!detail.hidden&&!belongs())show(false);
  }).observe(dock,{attributes:true,attributeFilter:['class','data-panel']});
  return {body,show,detail,header,label};
}

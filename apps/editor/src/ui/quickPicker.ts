import {icon,type IconName} from './icons';
import './quickPicker.css';

export const quickButton=(label:string,glyph?:IconName,caption=true)=>{
  const b=document.createElement('button');
  b.type='button';b.title=b.ariaLabel=label;
  if(glyph)b.innerHTML=icon(glyph);
  if(caption)b.append(label);
  return b;
};

// Anchor to the real control, including a mirrored dock or a vertical phone bar.
// The vertical and horizontal constraints are in the same coordinate space as
// getBoundingClientRect, even with browser zoom or the keyboard visible.
export function placeChoices(button:HTMLElement,panel:HTMLElement,width:number){
  const r=button.getBoundingClientRect(),v=window.visualViewport;
  const left=(v?.offsetLeft??0)+8,top=(v?.offsetTop??0)+8;
  const right=left+(v?.width??innerWidth)-16,bottom=top+(v?.height??innerHeight)-16;
  const above=r.top-top-6,below=bottom-r.bottom-6;
  const side=button.parentElement?.id==='handBar'&&matchMedia('(min-width:560px) and (max-height:500px)').matches;
  const goRight=r.left-left<right-r.right;
  const w=Math.min(width,side?(goRight?right-r.right-6:r.left-left-6):right-left);
  const x=side?(goRight?r.right+6:r.left-6-w):
    goRight?r.left:r.right-w;
  panel.style.width=w+'px';
  panel.style.left=Math.max(left,Math.min(right-w,x))+'px';
  panel.style.maxHeight=(side?bottom-top:Math.max(above,below))+'px';
  panel.style.top=side?'auto':below>above?r.bottom+6+'px':'auto';
  panel.style.bottom=side?innerHeight-bottom+'px':above>=below?innerHeight-r.top+6+'px':'auto';
}

export function bindChoices(button:HTMLButtonElement,panel:HTMLElement,width:number,open?:()=>void,close?:(cancel:boolean)=>void){
  panel.popover='auto';panel.role='dialog';
  button.popoverTargetElement=panel;button.ariaExpanded='false';
  button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls',panel.id);
  let cancelling=false;
  const shown=()=>panel.matches(':popover-open');
  const reposition=()=>{
    if(!shown())return;
    if(!button.checkVisibility())panel.hidePopover();
    else placeChoices(button,panel,width);
  };
  const escape=(e:KeyboardEvent)=>{
    if(e.key!=='Escape'||e.isComposing||!shown())return;
    e.preventDefault();e.stopImmediatePropagation();
    cancelling=true;panel.hidePopover();button.focus({preventScroll:true});
  };
  let events:AbortController|undefined;
  panel.addEventListener('beforetoggle',e=>{
    if((e as ToggleEvent).newState==='closed'){
      events?.abort();button.ariaExpanded='false';close?.(cancelling);cancelling=false;return;
    }
    placeChoices(button,panel,width);
    open?.();
    button.ariaExpanded='true';
    events=new AbortController();
    const signal=events.signal;
    window.addEventListener('keydown',escape,{capture:true,signal});
    window.addEventListener('resize',reposition,{signal});
    window.visualViewport?.addEventListener('resize',reposition,{signal});
    window.visualViewport?.addEventListener('scroll',reposition,{signal});
    // A pen-down on the artwork belongs to the artwork. Dismiss immediately,
    // without waiting for the click or swallowing the beginning of that line.
    document.addEventListener('pointerdown',event=>{
      if(event.target instanceof Element&&event.target.closest('.surface')&&shown())panel.hidePopover();
    },{capture:true,signal});
    window.addEventListener('hashchange',()=>{if(shown())panel.hidePopover();},{signal});
  });
  panel.addEventListener('toggle',()=>{
    if(!shown())return;
    const active=panel.querySelector<HTMLElement>('[data-preset][aria-pressed=true],.quick-shapes [aria-pressed=true],:scope > button[aria-pressed=true]');
    active?.scrollIntoView({block:'nearest'});
    if(button.matches(':focus-visible'))(active??panel.querySelector<HTMLElement>('button:not(:disabled),input'))?.focus({preventScroll:true});
  });
}

export function quickPicker(id:string,caption:string){
  const panel=document.createElement('div');panel.id=id;panel.className='quick-picker';panel.ariaLabel=caption;
  document.getElementById('app')!.append(panel);
  return panel;
}

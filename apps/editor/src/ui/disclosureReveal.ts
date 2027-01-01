import {motion,motionAllowed} from './motion';

function scrollParent(node:HTMLElement){
  for(let p=node.parentElement;p;p=p.parentElement){
    if(/^(auto|scroll)$/.test(getComputedStyle(p).overflowY)&&p.clientHeight)return p;
  }
}

// Keep a heading and its fields together. Only the nearest scrolling surface
// moves, so opening a sheet never pans the artwork or the page behind it.
export function disclosureLimits(parent:HTMLElement){
  const r=parent.getBoundingClientRect(),v=window.visualViewport;
  const top=v?.offsetTop??0;
  const fixed=parent.id==='boxStack'?parent.querySelector<HTMLElement>('.workspace-box:not([hidden]) > .box-heading'):null;
  const inset=fixed&&getComputedStyle(fixed).position==='sticky'?fixed.offsetHeight:0;
  return {top:Math.max(r.top+inset,top)+8,bottom:Math.min(r.bottom,top+(v?.height??innerHeight))-12};
}

export function installDisclosureReveal(){
  let frame=0;
  function stop(){cancelAnimationFrame(frame);frame=0;}
  for(const type of ['pointerdown','wheel','touchmove','keydown','pagehide','blur'])
    window.addEventListener(type,stop,{passive:true,capture:type!=='blur'});
  document.addEventListener('click',event=>{
    if(!(event.target instanceof Element)||!event.isTrusted||event.defaultPrevented)return;
    const header=event.target.closest('summary');
    const box=header?.parentElement;
    if(!(box instanceof HTMLDetailsElement)||!header||
       !box.closest('.ih-settings-controls,#ihCanvasSetup,#rightDock,dialog:not([id^=ih]),#ihGuide,#ihWorkTrash')||
       box.matches('.brushSection,.layer-folder-actions,#brushSearchPanel,#colorPaletteTools,[data-tool-panel]'))return;
    const settings=box.closest('.ih-settings-controls');
    const closing=box.open;
    if(closing&&!settings)return;
    stop();
    // In the exclusive preferences group one section shrinks while the
    // other opens. Account for both at once, including a disappearing
    // scroll range when switching from a tall section to a short one.
    const bodyHeight=(el:Element)=>Math.max(0,el.getBoundingClientRect().height-
      (el.querySelector(':scope > summary')?.getBoundingClientRect().height??0)-
      (parseFloat(getComputedStyle(el).borderBottomWidth)||0));
    const siblings=settings&&box.name?[...settings.querySelectorAll<HTMLDetailsElement>('details')]
      .filter(el=>el!==box&&el.name===box.name&&bodyHeight(el)>0):[];
    const initial=settings?bodyHeight(box):0;
    const border=settings?parseFloat(getComputedStyle(box).borderBottomWidth)||0:0;
    let start=0,origin=0;
    let panel:HTMLElement|undefined;
    function follow(time:number){
      frame=0;
      if(!(box instanceof HTMLDetailsElement)||box.open===closing||!box.isConnected||!box.checkVisibility())return;
      panel??=scrollParent(box);
      if(!panel)return;
      if(!start){start=time;origin=panel.scrollTop;}
      const {top,bottom}=disclosureLimits(panel);
      const rect=box.getBoundingClientRect();
      const elapsed=time-start;
      const moving=motionAllowed()&&elapsed<motion.enter+34;
      // The clipped children have their final layout from the first frame.
      // Follow the growing box when already at the end of a short list.
      let end=rect.bottom;
      if(moving&&!closing){
        for(let child=box.lastElementChild;child&&child!==header;child=child.previousElementSibling){
          if(!child.getClientRects().length)continue;
          end=Math.max(end,child.getBoundingClientRect().bottom+border+(parseFloat(getComputedStyle(child).marginBottom)||0));
          break;
        }
      }
      let heading=rect.top+panel.scrollTop-top;
      let target=Math.max(origin,panel.scrollTop+end-bottom);
      const t=moving?Math.min(1,elapsed/motion.enter):1;
      let progress=t*t*(3-2*t);
      if(settings){
        const current=bodyHeight(box);
        const remaining=closing?-current:Math.max(0,end-rect.bottom);
        let change=remaining;
        for(const other of siblings){
          const height=bodyHeight(other);
          change-=height;
          if(other.compareDocumentPosition(box)&Node.DOCUMENT_POSITION_FOLLOWING){
            heading-=height;target=Math.max(origin,target-height);
          }
        }
        const extent=panel.scrollHeight-panel.clientHeight;
        const finalExtent=Math.max(0,extent+change);
        target=closing?origin:Math.min(heading,target);
        if(extent>0||change<0)target=Math.min(target,finalExtent);
        const total=current+remaining-initial;
        // Follow the real transition, even when it has just reversed.
        progress=moving&&Math.abs(total)>1?Math.min(1,Math.max(0,(current-initial)/total)):1;
        if(!origin&&finalExtent>0&&change>0)progress=Math.min(progress,extent/finalExtent);
      }else target=Math.min(heading,target);
      const next=origin+(target-origin)*progress;
      if(Math.abs(next-panel.scrollTop)>.5)panel.scrollTop=next;
      if(moving)frame=requestAnimationFrame(follow);
    }
    frame=requestAnimationFrame(follow);
  },true);

  // Native keyboards change the visual viewport after focus. Keep the
  // edited field on screen without stealing focus or closing the keyboard.
  function revealFocused(){
    const field=document.activeElement;
    if(!(field instanceof HTMLElement)||!field.matches('input:not([type=checkbox],[type=radio],[type=range]),textarea,[contenteditable=true]')||
       !field.closest('#ihApp,dialog,#rightDock')||field.closest('[popover]'))return;
    stop();
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(field!==document.activeElement||!field.isConnected)return;
      const panel=scrollParent(field);
      if(!panel)return;
      const {top,bottom}=disclosureLimits(panel),rect=field.getBoundingClientRect();
      const dy=rect.top<top?rect.top-top:rect.bottom>bottom?Math.min(rect.top-top,rect.bottom-bottom):0;
      if(dy)panel.scrollTop+=dy;
    });
  }
  document.addEventListener('focusin',revealFocused);
  window.visualViewport?.addEventListener('resize',revealFocused);
}

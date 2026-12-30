import {motionAllowed} from './panelMotion';

/** Reordering proxies never receive input or move the pointer's anchor. */
export function placeLiftedRow(ghost:HTMLElement,x:number,y:number){
  ghost.style.transformOrigin=x+'px '+y+'px';
  if(motionAllowed()&&matchMedia('(min-width: 760px)').matches)
    ghost.style.scale='1.015';
  ghost.inert=true;ghost.ariaHidden='true';
}

/** Watch only while a row is lifted. Losing its list invalidates all the measured slots. */
export function onReorderInterrupted(list:HTMLElement,cancel:()=>void){
  const controller=new AbortController(),signal=controller.signal;
  window.addEventListener('blur',cancel,{signal});
  window.addEventListener('resize',cancel,{signal});
  document.addEventListener('visibilitychange',cancel,{signal});
  document.addEventListener('pointerdown',cancel,{capture:true,signal});
  window.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();cancel();}
  },{capture:true,signal});
  const width=list.clientWidth,height=list.clientHeight;
  const size=new ResizeObserver(()=>{
    if(width!==list.clientWidth||height!==list.clientHeight)cancel();
  });
  size.observe(list);
  const content=new MutationObserver(cancel);
  content.observe(list,{childList:true,attributes:true,attributeFilter:['class','hidden']});
  return ()=>{controller.abort();size.disconnect();content.disconnect();};
}

/** A cancelled drag can still dispatch a click on the originally captured layer.
 * Ignore only that pointer's compatibility click, even after Escape or a resize. */
export function ignoreLiftedClick(pointerId:number){
  const controller=new AbortController(),options={capture:true,signal:controller.signal};
  document.addEventListener('click',event=>{
    if(!event.detail||event instanceof PointerEvent&&event.pointerId!==pointerId)return;
    event.preventDefault();event.stopImmediatePropagation();controller.abort();
  },options);
  document.addEventListener('pointerdown',event=>{
    if(event.pointerId===pointerId||event.isPrimary)controller.abort();
  },options);
}

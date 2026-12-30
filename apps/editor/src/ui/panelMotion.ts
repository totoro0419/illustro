// Only cosmetic state lives here. A reversal starts at the current on-screen
// position. Never cancel other animations (e.g. a sheet drag or a tool preview).
const running=new Map<HTMLElement,Animation>();
export function motionAllowed(){
  return !document.documentElement.hasAttribute('data-illustro-reduced-motion')&&
    !matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function settle(){
  if(!motionAllowed())for(const animation of running.values())animation.finish();
}
export function watchPanelMotion(){
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',settle);
  new MutationObserver(settle).observe(document.documentElement,{attributes:true,attributeFilter:['data-illustro-reduced-motion']});
}
export function stopPanelMotion(panel:HTMLElement){
  const old=running.get(panel);
  if(old){running.delete(panel);old.cancel();}
}
export function panelMotion(panel:HTMLElement,open:boolean,finish?:()=>void,sheet=false,dragOffset=0){
  const direction=document.body.classList.contains('workspace-left-handed')?-1:1;
  const rest={transform:'none',opacity:'1'};
  const away={transform:sheet?'translateY(6px)':'translateX('+direction*6+'px)',opacity:'0'};
  let start=open?{...away,opacity:'.55'}:rest;
  if(running.has(panel)){
    const current=getComputedStyle(panel);
    start={transform:current.transform,opacity:current.opacity};
    stopPanelMotion(panel);
  }
  if(!motionAllowed()||!panel.checkVisibility()){finish?.();return;}
  if(dragOffset>0){
    start={transform:'translateY('+dragOffset+'px)',opacity:'1'};
    away.transform='translateY(100%)';
  }
  const animation=panel.animate([start,open?rest:away],{
    duration:open?140:100,easing:open?'cubic-bezier(.2,.75,.28,1)':'ease-in',fill:'both'
  });
  running.set(panel,animation);
  animation.onfinish=animation.oncancel=()=>{
    if(running.get(panel)!==animation)return;
    running.delete(panel);
    animation.cancel();
    finish?.();
  };
}

// Animate the existing accent stripe, without a second copy of the toolbar.
// Observe only changes to selection, never pointer moves or drawing frames.
export function followTool(shelf:HTMLElement){
  const current=()=>shelf.querySelector<HTMLElement>('button.tool-button[aria-pressed=true]');
  let previous=current(),flight:Animation|undefined;
  const side=matchMedia('(min-width:680px) and (min-height:501px)');
  new MutationObserver(()=>{
    const next=current(),from=previous;
    if(next===from)return;
    previous=next;
    flight?.cancel();
    if(!from||!next||!side.matches||!motionAllowed()||shelf.classList.contains('revealed'))return;
    const a=from.getBoundingClientRect(),b=next.getBoundingClientRect(),dy=a.top-b.top;
    if(!a.height||!b.height||!dy||Math.abs(a.left-b.left)>2||Math.abs(dy)>b.height*4)return;
    flight=next.animate([{transform:'translateY('+dy+'px)'},{transform:'none'}],{
      duration:90,easing:'ease-out',pseudoElement:'::after'
    });
  }).observe(shelf,{attributes:true,subtree:true,attributeFilter:['aria-pressed']});
}

import {motion,motionAllowed,playMotion} from './motion';
// Only cosmetic state lives here. A reversal starts at the current on-screen
// position. Never cancel other animations (e.g. a sheet drag or a tool preview).
const running=new Map<HTMLElement,Animation>();
export function stopPanelMotion(panel:HTMLElement){
  const old=running.get(panel);
  if(old){running.delete(panel);old.cancel();}
}
export function panelMotion(panel:HTMLElement,open:boolean,finish?:()=>void,sheet=false,dragOffset=0,anchor?:{x:number;y:number},speed=0){
  const direction=document.body.classList.contains('workspace-left-handed')?-1:1;
  const rest={transform:'none',opacity:'1'};
  const away={transform:sheet?'translateY(14px)':'translateX('+direction*12+'px)',opacity:'0'};
  const reversing=running.has(panel);
  if(anchor){
    // Keep the opening edge nearest the trigger fixed. Don't sample the
    // transformed rectangle again during a reversal.
    if(open&&!reversing){
      const rect=panel.getBoundingClientRect();
      const edge=(v:number,size:number)=>Math.round(Math.max(0,Math.min(size,v)))+'px';
      panel.style.transformOrigin=edge(anchor.x-rect.left,rect.width)+' '+edge(anchor.y-rect.top,rect.height);
    }
    away.transform='scale(.95)';
  }
  let start=open?{...away,opacity:'.38'}:rest;
  if(reversing){
    const current=getComputedStyle(panel);
    start={transform:current.transform,opacity:current.opacity};
    stopPanelMotion(panel);
  }
  if(!motionAllowed()||!panel.checkVisibility()){finish?.();return;}
  if(dragOffset>0){
    start={transform:'translateY('+dragOffset+'px)',opacity:'1'};
    away.transform='translateY(100%)';
  }
  const animation=playMotion(panel,'panel',[start,open?rest:away],{
    duration:open?motion.enter:dragOffset?Math.max(motion.quick,motion.exit-speed*12):motion.exit,
    easing:open?motion.settle:dragOffset?'cubic-bezier(.23,.5,.52,1)':motion.depart,fill:'both'
  });
  if(!animation){finish?.();return;}
  running.set(panel,animation);
  animation.onfinish=animation.oncancel=()=>{
    if(running.get(panel)!==animation)return;
    running.delete(panel);
    animation.cancel();
    if(!open&&anchor)panel.style.removeProperty('transform-origin');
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
    // Use the visible stripe as the starting point when switching mid-flight.
    const offset=from&&flight?.playState==='running'
      ?new DOMMatrixReadOnly(getComputedStyle(from,'::after').transform).m42:0;
    flight?.cancel();flight=undefined;
    if(!from||!next||!side.matches||!motionAllowed()||shelf.classList.contains('revealed'))return;
    const a=from.getBoundingClientRect(),b=next.getBoundingClientRect(),dy=a.top+offset-b.top;
    if(!a.height||!b.height||!dy||Math.abs(a.left-b.left)>2)return;
    flight=playMotion(next,'tool-stripe',[{transform:'translateY('+dy+'px)'},{transform:'none'}],{
      duration:Math.abs(dy)>b.height*2?motion.travel:motion.shift,easing:motion.settle,pseudoElement:'::after'
    });
  }).observe(shelf,{attributes:true,subtree:true,attributeFilter:['aria-pressed']});
}

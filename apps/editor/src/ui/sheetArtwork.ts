import type {BrushSurface} from '../brushSurface';
import {motion,motionAllowed} from './motion';

type Point={x:number;y:number};
type Box={x:number;y:number;width:number;height:number};

// Only borrow space for a visible selection that would be covered by the
// sheet. Never zoom out or move a different edge off the screen to make room.
function shift(view:DOMRect,cover:DOMRect,points:Point[]){
  if(!points.length)return;
  const x=points.map(p=>view.left+p.x),y=points.map(p=>view.top+p.y);
  const l=Math.min(...x),r=Math.max(...x),t=Math.min(...y),b=Math.max(...y);
  if(l<view.left||r>view.right||t<view.top||b>view.bottom)return;
  const gap=16;
  if(l>=cover.right+gap||r<=cover.left-gap||t>=cover.bottom+gap||b<=cover.top-gap)return;
  const dy=cover.top-gap-b;
  if(t+dy>=view.top+gap)return {x:0,y:dy};
  const left=cover.left-gap-r,right=cover.right+gap-l;
  if(l+left>=view.left+gap)return {x:left,y:0};
  if(r+right<=view.right-gap)return {x:right,y:0};
}

export function installSheetArtwork(dock:HTMLElement,current:()=>BrushSurface|null,selection:()=>Box|null,transforming:()=>boolean){
  let job=0,showing=false;
  let borrowed:{drawing:BrushSurface;x:number;y:number;view:BrushSurface['viewState']}|undefined;
  const stop=()=>{cancelAnimationFrame(job);job=0;borrowed=undefined;};
  // Once the user starts working on the canvas their view takes priority.
  window.addEventListener('pointerdown',e=>{
    if((borrowed||job)&&e.target instanceof Element&&e.target.closest('.surface'))stop();
  },true);
  window.addEventListener('wheel',e=>{if(!e.composedPath().includes(dock))stop();},{capture:true,passive:true});
  window.addEventListener('resize',stop);
  window.addEventListener('pagehide',stop);

  function change(open:boolean){
    cancelAnimationFrame(job);
    job=requestAnimationFrame(()=>{
      job=0;
      const drawing=current(),view=drawing?.viewState;
      if(!drawing||!view||view.seamless||drawing.inputActive||!document.body.classList.contains('workspace-sheet'))return stop();
      if(borrowed?.drawing!==drawing)borrowed=undefined;
      let delta:Point|undefined;
      if(open){
        const rect=selection();
        const handles=transforming()?drawing.editHandles:undefined;
        const points=handles?.length?handles:rect?[
          {x:rect.x,y:rect.y},{x:rect.x+rect.width,y:rect.y},
          {x:rect.x+rect.width,y:rect.y+rect.height},{x:rect.x,y:rect.y+rect.height}
        ]:[];
        if(!points.length)return;
        const bounds=dock.getBoundingClientRect();
        const style=getComputedStyle(dock).transform;
        const transform=new DOMMatrixReadOnly(style==='none'?undefined:style);
        bounds.x-=transform.m41;bounds.y-=transform.m42;
        delta=shift(drawing.viewportRect,bounds,points.map(p=>drawing.documentToScreen(p)));
        if(!delta)return;
        borrowed??={drawing,x:0,y:0,view};
      }else if(borrowed)delta={x:-borrowed.x,y:-borrowed.y};
      if(!delta||!borrowed)return;
      const origin={x:borrowed.x,y:borrowed.y},start=performance.now();
      function step(time:number){
        const state=drawing?.viewState,expected=borrowed?.view;
        if(!borrowed||!drawing||current()!==drawing||drawing.inputActive||!state||!expected||!delta||
          state.panX!==expected.panX||state.panY!==expected.panY||state.zoom!==expected.zoom||
          state.flipX!==expected.flipX||state.flipY!==expected.flipY||state.rotation!==expected.rotation)return stop();
        const t=motionAllowed()?Math.min(1,Math.max(0,time-start)/motion.exit):1;
        const progress=t*t*(3-2*t),x=origin.x+delta.x*progress,y=origin.y+delta.y*progress;
        drawing.shiftForSheet(x-borrowed.x,y-borrowed.y);
        borrowed.x=x;borrowed.y=y;borrowed.view=drawing.viewState;
        if(t<1)job=requestAnimationFrame(step);
        else{job=0;if(!open)borrowed=undefined;}
      }
      step(start);
    });
  }
  new MutationObserver(()=>{
    const open=!dock.inert&&dock.classList.contains('open');
    if(open===showing)return;
    showing=open;
    if(borrowed||open&&document.body.classList.contains('workspace-sheet'))change(open);
    else cancelAnimationFrame(job);
  }).observe(dock,{attributes:true,attributeFilter:['class','inert']});
}

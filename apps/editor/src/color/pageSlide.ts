import {cancelMotion,motion,motionAllowed,playMotion} from '../ui/motion';
import {releaseSpeed} from '../ui/motionPath';

interface Pages {
 current:()=>HTMLElement;
 allowed:(step:number)=>boolean;
 adjacent:(step:number)=>HTMLElement;
 commit:(step:number)=>void;
 clear:()=>void;
}

// Keep both pages on a single moving strip. The selected page owns input
// immediately, while the inert neighbour stays visible until it clears the edge.
export function pageSlide(stage:HTMLElement,pages:Pages){
 let flight:Animation|undefined,companion:Animation|undefined,other:HTMLElement|undefined,side=0;
 const translate=(x:number)=>'translateX('+x+'px)';
 const reset=()=>{
  // A finished fill:both effect may already have left the shared registry.
  // Release both handles explicitly before the next page takes ownership.
  flight?.cancel();companion?.cancel();flight=companion=undefined;
  for(const node of [pages.current(),other])if(node){
   cancelMotion(node,'swipe');node.style.removeProperty('transform');
  }
  other=undefined;side=0;pages.clear();stage.classList.remove('swiping');
 };
 const neighbour=(step:number)=>{
  if(side===step)return;
  if(other){other.style.removeProperty('transform');pages.clear();other=undefined;}
  side=step;
  if(pages.allowed(step))other=pages.adjacent(step);
 };
 const settle=(x:number,width:number,commit:boolean,velocity:number)=>{
  const step=side;
  if(commit){
   reset();pages.commit(step);
   x+=step*width;
   if(motionAllowed())neighbour(-step);
  }
  if(!motionAllowed()||Math.abs(x)<.5){reset();return;}
  stage.classList.add('swiping');
  // Match release speed when moving toward the target. Reversals start
  // gently, and short remaining distances never take a full page duration.
  const duration=Math.round(115+(motion.travel-115)*Math.sqrt(Math.min(1,Math.abs(x)/width)));
  const slope=Math.max(0,Math.min(2.7,-velocity*duration/x));
  const easing='cubic-bezier(.29,'+(.29*slope)+',.3,1)';
  const slide=(node:HTMLElement,end:number)=>{
   node.style.removeProperty('transform');
   return playMotion(node,'swipe',[{transform:translate(end+x)},{transform:translate(end)}],
    {duration,easing,fill:'both'});
  };
  if(other)companion=slide(other,side*width);
  const active=flight=slide(pages.current(),0);
  if(!active){reset();return;}
  const done=()=>{if(active===flight)reset();};
  void active.finished.then(done,done);
 };
 const displayedOffset=()=>{
  const matrix=getComputedStyle(pages.current()).transform;
  return matrix==='none'?0:new DOMMatrixReadOnly(matrix).m41;
 };
 const reverse=(step:number)=>{
  if(!flight||side!==step||!other||!stage.clientWidth)return false;
  settle(displayedOffset(),stage.clientWidth,true,0);
  return true;
 };
 const speed=releaseSpeed();
 let g:{id:number;owner:Element;x:number;y:number;lastX:number;width:number;base:number;offset:number;active:boolean}|undefined;
 function bind(area:HTMLElement,nested=false){
  let suppressUntil=0;
  area.addEventListener('pointerdown',e=>{
   suppressUntil=0;
   if(g||!e.isPrimary||e.button!==0||!(e.target instanceof Element))return;
   if(e.target.closest('input,select,textarea,.workspace-choice,.workspace-options,.color-swatch,.color-orbit-picker,.color-history-strip,dialog,[data-key],button:not([role=tab]),summary'))return;
   if(!nested&&e.target.closest('.color-models,.color-value-channels'))return;
   // A fast first move can already be outside the tab strip. Capture now,
   // on the pressed tab itself so an ordinary click keeps its real target.
   const owner=e.target.closest('[role=tab]')??e.target;
   g={id:e.pointerId,owner,x:e.clientX,y:e.clientY,lastX:e.clientX,width:0,base:0,offset:0,active:false};
   try{owner.setPointerCapture(e.pointerId);}catch{/* pointer already cancelled */}
   speed.begin(e.clientX,e.timeStamp);
  });
  const move=(e:PointerEvent)=>{
   if(!g||e.pointerId!==g.id)return;
   const dx=e.clientX-g.x,dy=e.clientY-g.y;
   if(!g.active){
    if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){
     if(g.owner.hasPointerCapture(e.pointerId))g.owner.releasePointerCapture(e.pointerId);
     suppressUntil=performance.now()+320;g=undefined;return;
    }
    if(Math.abs(dx)<8||Math.abs(dx)<Math.abs(dy)*1.25)return;
    g.width=stage.clientWidth;
    if(!g.width){g=undefined;return;}
    if(flight){
     g.base=displayedOffset();
     reset();
    }
    cancelMotion(pages.current(),'group');
    stage.classList.add('swiping');g.active=true;
   }
   e.preventDefault();e.stopPropagation();g.lastX=e.clientX;speed.update(e.clientX,e.timeStamp);
   const raw=dx+g.base,step=raw<0?1:-1;
   neighbour(step);
   g.offset=Math.max(-g.width,Math.min(g.width,pages.allowed(step)?raw:raw*.18));
   pages.current().style.transform=translate(g.offset);
   if(other)other.style.transform=translate(g.offset+step*g.width);
  };
  const finish=(e:PointerEvent,cancel=false)=>{
   if(!g||g.id!==e.pointerId)return;
   if(!cancel&&e.clientX!==g.lastX)move(e);
   if(!g)return;
   const last=g;g=undefined;
   if(!last.active)return;
   e.preventDefault();e.stopPropagation();suppressUntil=performance.now()+320;
   const distance=Math.abs(last.offset),velocity=speed.read(e.timeStamp);
   const commit=!cancel&&pages.allowed(side)&&(distance>Math.min(72,last.width*.22)||(-side*velocity>.45&&distance>28));
   if(last.owner.hasPointerCapture(e.pointerId))last.owner.releasePointerCapture(e.pointerId);
   settle(last.offset,last.width,commit,cancel?0:velocity);
  };
  area.addEventListener('pointermove',move);
  area.addEventListener('pointerup',e=>finish(e));
  area.addEventListener('pointercancel',e=>finish(e,true));
  area.addEventListener('lostpointercapture',e=>{if(e.target===g?.owner)finish(e,true);});
  const abandon=(e:PointerEvent)=>{if(g?.id===e.pointerId&&!g.active)g=undefined;};
  document.addEventListener('pointerup',abandon);
  document.addEventListener('pointercancel',abandon);
  area.addEventListener('click',e=>{
   // Suppress only the compatibility click generated by this drag.
   if(e.detail&&performance.now()<suppressUntil){suppressUntil=0;e.preventDefault();e.stopImmediatePropagation();}
  },true);
 }
 return {bind,reset,reverse};
}

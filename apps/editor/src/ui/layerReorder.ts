/** Drag the actual row from its name, thumbnail or grip. Keep button taps distinct. */
export function bindLayerReorder(
 handle:HTMLButtonElement,list:HTMLElement,source:HTMLElement,
 canDrop:(row:HTMLElement)=>boolean,drop:(row:HTMLElement)=>void,step:(direction:1|-1)=>void,
){
 let active:number|null=null,startX=0,startY=0,offsetX=0,offsetY=0,point:PointerEvent|null=null,target:HTMLElement|null=null,frame=0;
 let ghost:HTMLElement|null=null;
 source.classList.add('layer-reorderable');
 const setTarget=(next:HTMLElement|null)=>{
  if(next===target)return;
  target?.classList.remove('layer-drop-target');target?.removeAttribute('data-insert');
  target=next;
  target?.classList.add('layer-drop-target');
  if(target)target.dataset.insert=target.getBoundingClientRect().top>source.getBoundingClientRect().top?'after':'before';
 };
 const hit=()=>{
  if(!point)return;
  const rect=list.getBoundingClientRect();
  if(ghost)ghost.style.transform='translate('+ (point.clientX-offsetX)+'px,'+(point.clientY-offsetY)+'px)';
  if(point.clientX<rect.left-18||point.clientX>rect.right+18||point.clientY<rect.top-32||point.clientY>rect.bottom+32){setTarget(null);return;}
  const x=Math.max(rect.left+3,Math.min(rect.right-3,point.clientX)),y=Math.max(rect.top+3,Math.min(rect.bottom-3,point.clientY));
  let row=document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-layer-drop],[data-group-drop]');
  if(!row||!list.contains(row)||!canDrop(row)){
    const entries=Array.from(list.querySelectorAll<HTMLElement>('[data-layer-drop]')).filter(r=>r===source||canDrop(r));
    const dist=(r:HTMLElement)=>{const b=r.getBoundingClientRect();return Math.abs(y-b.top-b.height/2);};
    row=entries.sort((a,b)=>dist(a)-dist(b))[0];
  }
  setTarget(row&&row!==source&&list.contains(row)&&canDrop(row)?row:null);
 };
 const scroll=()=>{
  if(!point||active===null||!source.isConnected)return;
  const rect=list.getBoundingClientRect(),y=point.clientY;
  if(point.clientX>=rect.left-18&&point.clientX<=rect.right+18){
   if(y<rect.top+30&&y>=rect.top-32)list.scrollTop-=8;
   else if(y>rect.bottom-30&&y<=rect.bottom+32)list.scrollTop+=8;
  }
  hit();frame=requestAnimationFrame(scroll);
 };
 const clear=()=>{
  const row=target;active=null;point=null;setTarget(null);
  ghost?.remove();ghost=null;cancelAnimationFrame(frame);source.classList.remove('layer-dragging');
  return row;
 };
 let press:HTMLElement|null=null;
 source.addEventListener('pointerdown',event=>{
  if(event.button!==0||!event.isPrimary||active!==null||!(event.target instanceof Element))return;
  if(event.target.closest('input,.layer-visibility,.layer-lock,.layer-row-clip,.layer-edit-shortcuts'))return;
  press=event.target.closest<HTMLElement>('.layer-row,.layer-inline-name,.layer-grip')??source;
  active=event.pointerId;startX=event.clientX;startY=event.clientY;
  const r=source.getBoundingClientRect();offsetX=startX-r.left;offsetY=startY-r.top;
  // Capture on the original button so stationary taps keep their normal click.
  press.setPointerCapture(event.pointerId);
 });
 source.addEventListener('pointermove',event=>{
  if(active!==event.pointerId||!point&&Math.hypot(startX-event.clientX,startY-event.clientY)<7)return;
  event.preventDefault();
  const first=!point;point=event;
  if(first){
   const r=source.getBoundingClientRect();ghost=source.cloneNode(true) as HTMLElement;
   ghost.className='studio-layer-ghost layer-entry';ghost.ariaHidden='true';ghost.inert=true;ghost.removeAttribute('data-layer-drop');
   ghost.style.width=r.width+'px';ghost.style.height=r.height+'px';
   const original=source.querySelectorAll('canvas');ghost.querySelectorAll('canvas').forEach((copy,i)=>{if(original[i])copy.getContext('2d')?.drawImage(original[i]!,0,0);});
   document.body.append(ghost);source.classList.add('layer-dragging');scroll();
  }else hit();
 });
 source.addEventListener('pointerup',event=>{
  if(active!==event.pointerId)return;
  const moved=!!point;if(moved){point=event;hit();}
  const row=clear();press=null;
  if(!moved)return;
  event.preventDefault();
  // Rendering may replace the source row before the compatibility click.
  const reset=()=>{document.removeEventListener('click',stopClick,true);document.removeEventListener('pointerdown',reset,true);};
  const stopClick=(e:MouseEvent)=>{e.preventDefault();e.stopImmediatePropagation();reset();};
  document.addEventListener('click',stopClick,true);
  document.addEventListener('pointerdown',reset,true);
  window.setTimeout(reset,250);
  if(row)drop(row);
 });
 source.addEventListener('pointercancel',()=>{clear();press=null;});
 source.addEventListener('lostpointercapture',e=>{if(active===e.pointerId){clear();press=null;}});
 handle.onkeydown=event=>{
  if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
  event.preventDefault();step(event.key==='ArrowUp'?1:-1);
 };
}

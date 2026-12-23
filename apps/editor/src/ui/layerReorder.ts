/** Drag the actual row from its name, thumbnail or grip. Keep button taps distinct. */
export function bindLayerReorder(
 handle:HTMLButtonElement,list:HTMLElement,source:HTMLElement,
 canDrop:(row:HTMLElement)=>boolean,drop:(row:HTMLElement)=>void,step:(direction:1|-1)=>void,
){
 let active:number|null=null,startX=0,startY=0,offsetX=0,offsetY=0,point:PointerEvent|null=null,target:HTMLElement|null=null,frame=0;
 let ghost:HTMLElement|null=null;
 let layout:{row:HTMLElement;top:number;height:number}[]=[];
 let displaced=new Set<HTMLElement>();
 const resetPreview=()=>{for(const row of displaced){row.classList.remove('layer-reorder-shift');row.style.removeProperty('--layer-reorder-shift');}displaced.clear();};
 const animateGap=(next:HTMLElement|null)=>{
  const from=layout.findIndex(e=>e.row===source),to=layout.findIndex(e=>e.row===next);
  const desired=new Map<HTMLElement,number>();
  if(from>=0&&to>=0&&next?.dataset.layerDrop){
   const item=layout[from]!,gap=layout[from+1]?layout[from+1]!.top-item.top:layout[from-1]?item.top-layout[from-1]!.top-layout[from-1]!.height+item.height:item.height;
   const span=Math.max(item.height,gap);
   for(let i=Math.min(from,to);i<=Math.max(from,to);i++)if(i!==from)desired.set(layout[i]!.row,from<to?-span:span);
  }
  for(const row of displaced)if(!desired.has(row)){row.style.setProperty('--layer-reorder-shift','0px');}
  for(const [row,dy] of desired){row.classList.add('layer-reorder-shift');row.style.setProperty('--layer-reorder-shift',dy+'px');displaced.add(row);}
 };
 source.classList.add('layer-reorderable');
 const setTarget=(next:HTMLElement|null)=>{
  if(next===target)return;
  target?.classList.remove('layer-drop-target');target?.removeAttribute('data-insert');
  target=next;
  target?.classList.add('layer-drop-target');
  if(target)target.dataset.insert=layout.findIndex(e=>e.row===target)>layout.findIndex(e=>e.row===source)?'after':'before';
  animateGap(target);
 };
 const hit=()=>{
  if(!point)return;
  const rect=list.getBoundingClientRect();
  if(ghost)ghost.style.transform='translate('+ (point.clientX-offsetX)+'px,'+(point.clientY-offsetY)+'px)';
  if(point.clientX<rect.left-18||point.clientX>rect.right+18||point.clientY<rect.top-32||point.clientY>rect.bottom+32){setTarget(null);return;}
  // Hit-test the original layout, not animated rectangles: otherwise the
  // displaced rows continuously change the drop target and jitter.
  const y=Math.max(rect.top+3,Math.min(rect.bottom-3,point.clientY))-rect.top+list.scrollTop;
  const candidates=layout.filter(e=>e.row===source||canDrop(e.row));
  const row=candidates.reduce<{row:HTMLElement;top:number;height:number}|null>((best,e)=>!best||Math.abs(y-e.top-e.height/2)<Math.abs(y-best.top-best.height/2)?e:best,null)?.row??null;
  setTarget(row&&row!==source&&row.isConnected&&canDrop(row)?row:null);
 };
 const scroll=()=>{
  if(!point||active===null)return;
  if(!source.isConnected){clear();return;}
  const rect=list.getBoundingClientRect(),y=point.clientY;
  if(point.clientX>=rect.left-18&&point.clientX<=rect.right+18){
   if(y<rect.top+30&&y>=rect.top-32)list.scrollTop-=8;
   else if(y>rect.bottom-30&&y<=rect.bottom+32)list.scrollTop+=8;
  }
  hit();frame=requestAnimationFrame(scroll);
 };
 const clear=()=>{
  const row=target;active=null;point=null;setTarget(null);
  ghost?.remove();ghost=null;cancelAnimationFrame(frame);source.classList.remove('layer-dragging');resetPreview();for(const {row} of layout)row.classList.remove('clip-drag-base');layout=[];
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
   ghost.className='studio-layer-ghost layer-entry';if(source.dataset.clipSource)ghost.classList.add('layer-clipped');ghost.ariaHidden='true';ghost.inert=true;ghost.removeAttribute('data-layer-drop');
   ghost.style.width=r.width+'px';ghost.style.height=r.height+'px';
   const original=source.querySelectorAll('canvas');ghost.querySelectorAll('canvas').forEach((copy,i)=>{if(original[i])copy.getContext('2d')?.drawImage(original[i]!,0,0);});
   const listTop=list.getBoundingClientRect().top,scrollTop=list.scrollTop;
   if(source.dataset.clipSource)for(const row of list.querySelectorAll<HTMLElement>('[data-layer-drop]')){
    if(row.dataset.layerDrop===source.dataset.clipSource)row.classList.add('clip-drag-base');
   }
   layout=[...list.children].filter((e):e is HTMLElement=>e instanceof HTMLElement&&!!(e.dataset.layerDrop||e.dataset.groupDrop)).map(row=>{const r=row.getBoundingClientRect();return {row,top:r.top-listTop+scrollTop,height:r.height};});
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

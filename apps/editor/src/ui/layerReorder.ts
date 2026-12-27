type Position={row:HTMLElement;top:number;height:number;center:number;index:number};

/** Original row centers in top-to-bottom display order. At an exact
 * midpoint prefer the earlier row, matching the previous linear scan. */
export function nearestLayerRow<T extends {center:number}>(rows:readonly T[],y:number){
 let lo=0,hi=rows.length-1;
 while(lo<hi){
  const mid=(lo+hi)>>>1;
  if(y<=(rows[mid]!.center+rows[mid+1]!.center)/2)hi=mid;
  else lo=mid+1;
 }
 return rows[lo];
}

/** Drag the actual row from its name, thumbnail or grip. Keep button taps distinct. */
export function bindLayerReorder(
 handle:HTMLButtonElement,list:HTMLElement,source:HTMLElement,
 canDrop:(row:HTMLElement)=>boolean,drop:(row:HTMLElement)=>void,step:(direction:1|-1)=>void,
){
 let active:number|null=null,startX=0,startY=0,offsetX=0,offsetY=0,point:PointerEvent|null=null,target:HTMLElement|null=null,frame=0;
 let ghost:HTMLElement|null=null;
 let layout:Position[]=[],candidates:Position[]=[],from=-1,shiftedTo=-1,span=0;
 const displaced=new Set<HTMLElement>();
 const animateGap=(to:number)=>{
  // Crossing one row changes only that row's displacement. Keep the
  // transition class until the drag ends so a reversing gesture animates.
  if(from<0)return;
  for(let i=Math.min(to,shiftedTo);i<=Math.max(to,shiftedTo);i++){
   if(i===from)continue;
   const was=i>from?i<=shiftedTo:i>=shiftedTo,now=i>from?i<=to:i>=to;
   if(was===now)continue;
   const row=layout[i]!.row;
   if(!displaced.has(row)){row.classList.add('layer-reorder-shift');displaced.add(row);}
   row.style.setProperty('--layer-reorder-shift',(now?(from<to?-span:span):0)+'px');
  }
  shiftedTo=to;
 };
 source.classList.add('layer-reorderable');
 const setTarget=(next?:Position)=>{
  const row=next?.row??null;
  if(row===target)return;
  target?.classList.remove('layer-drop-target');target?.removeAttribute('data-insert');
  target=row;
  if(next){
   next.row.classList.add('layer-drop-target');
   next.row.dataset.insert=next.index>from?'after':'before';
  }
  animateGap(next?.row.dataset.layerDrop?next.index:from);
 };
 const allowed=(item:Position)=>item.row===source||canDrop(item.row);
 const hit=(final:boolean)=>{
  if(!point||!source.isConnected){clear();return;}
  const rect=list.getBoundingClientRect(),x=point.clientX,y=point.clientY;
  const inside=x>=rect.left-18&&x<=rect.right+18&&y>=rect.top-32&&y<=rect.bottom+32;
  let scroll=list.scrollTop;
  if(!final&&inside&&(y<rect.top+30||y>rect.bottom-30)){
   list.scrollTop=scroll+(y<rect.top+30?-8:8);
   const next=list.scrollTop;
   if(next!==scroll)schedule();
   scroll=next;
  }
  if(!final&&ghost)ghost.style.transform='translate('+ (x-offsetX)+'px,'+(y-offsetY)+'px)';
  if(!inside){setTarget();return;}
  // Never hit-test animated rectangles. A final hit also rechecks group
  // membership and locks in case the document changed during the drag.
  if(final)candidates=layout.filter(allowed);
  const at=Math.max(rect.top+3,Math.min(rect.bottom-3,y))-rect.top+scroll;
  const found=nearestLayerRow(candidates,at);
  setTarget(found&&found.row!==source&&found.row.isConnected&&canDrop(found.row)?found:undefined);
 };
 function schedule(){
  if(!frame&&point)frame=requestAnimationFrame(()=>{frame=0;hit(false);});
 }
 function lost(e:PointerEvent){if(active===e.pointerId)clear();}
 function clear(){
  const row=target;active=null;point=null;press=null;setTarget();
  ghost?.remove();ghost=null;cancelAnimationFrame(frame);frame=0;
  list.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);
  document.removeEventListener('lostpointercapture',lost,true);
  source.classList.remove('layer-dragging');
  for(const item of displaced){item.classList.remove('layer-reorder-shift');item.style.removeProperty('--layer-reorder-shift');}
  displaced.clear();
  if(source.dataset.clipSource)for(const {row} of layout)row.classList.remove('clip-drag-base');
  layout=[];candidates=[];from=shiftedTo=-1;
  return row;
 }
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
   layout=[...list.children].filter((e):e is HTMLElement=>e instanceof HTMLElement&&!!(e.dataset.layerDrop||e.dataset.groupDrop)).map((row,index)=>{
    const r=row.getBoundingClientRect(),top=r.top-listTop+scrollTop;
    return {row,top,height:r.height,center:top+r.height/2,index};
   });
   candidates=layout.filter(allowed);
   from=shiftedTo=layout.findIndex(item=>item.row===source);
   const item=layout[from];
   if(!item){clear();return;}
   const next=layout[from+1],previous=layout[from-1];
   span=Math.max(item.height,next?next.top-item.top:previous?item.top-previous.top-previous.height+item.height:item.height);
   if(source.dataset.clipSource)for(const {row} of layout){
    if(row.dataset.layerDrop===source.dataset.clipSource)row.classList.add('clip-drag-base');
   }
   document.body.append(ghost);source.classList.add('layer-dragging');
   list.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);
   document.addEventListener('lostpointercapture',lost,true);
  }
  schedule();
 });
 source.addEventListener('pointerup',event=>{
  if(active!==event.pointerId)return;
  const moved=!!point;if(moved){point=event;hit(true);}
  const row=clear();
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
 source.addEventListener('pointercancel',event=>{if(active===event.pointerId)clear();});
 source.addEventListener('lostpointercapture',lost);
 handle.onkeydown=event=>{
  if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
  event.preventDefault();step(event.key==='ArrowUp'?1:-1);
 };
}

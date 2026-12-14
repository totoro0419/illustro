/** The handle owns vertical dragging. The rest of the row still scrolls. */
export function bindLayerReorder(
 handle:HTMLButtonElement,list:HTMLElement,source:HTMLElement,
 canDrop:(row:HTMLElement)=>boolean,drop:(row:HTMLElement)=>void,step:(direction:1|-1)=>void,
){
 let active:number|null=null,startY=0,point:PointerEvent|null=null,target:HTMLElement|null=null,frame=0;
 let ghost:HTMLElement|null=null;
 const setTarget=(next:HTMLElement|null)=>{
  if(next===target)return;
  target?.classList.remove('layer-drop-target');
  target=next;
  target?.classList.add('layer-drop-target');
  if(target)target.dataset.insert=target.getBoundingClientRect().top>source.getBoundingClientRect().top?'after':'before';
 };
 const hit=()=>{
  if(!point)return;
  const rect=list.getBoundingClientRect();
  if(ghost)ghost.style.transform='translate('+ (point.clientX-22)+'px,'+(point.clientY-24)+'px)';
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
  if(y<rect.top+30)list.scrollTop-=8;
  else if(y>rect.bottom-30)list.scrollTop+=8;
  hit();
  frame=requestAnimationFrame(scroll);
 };
 const clear=()=>{
  const row=target;
  active=null;point=null;setTarget(null);
  ghost?.remove();ghost=null;cancelAnimationFrame(frame);
  source.classList.remove('layer-dragging');
  return row;
 };
 handle.onpointerdown=event=>{
  if(event.button!==0||active!==null)return;
  active=event.pointerId;startY=event.clientY;
  handle.setPointerCapture(event.pointerId);
 };
 handle.onpointermove=event=>{
  if(active!==event.pointerId||!point&&Math.abs(startY-event.clientY)<5)return;
  const first=!point;point=event;
  if(first){
   ghost=document.createElement('div');ghost.className='studio-layer-ghost';ghost.ariaHidden='true';
   const preview=source.querySelector('canvas');
   if(preview){const copy=preview.cloneNode() as HTMLCanvasElement;copy.getContext('2d')?.drawImage(preview,0,0);ghost.append(copy);}
   ghost.append(source.querySelector('.layer-inline-name')?.textContent??'レイヤー');
   document.body.append(ghost);
   source.classList.add('layer-dragging');scroll();}
  else hit();
 };
 handle.onpointerup=event=>{
  if(active!==event.pointerId)return;
  if(point){point=event;hit();}
  const row=clear();
  if(!row)return;
  const from=source.getBoundingClientRect().top;
  drop(row);
  const moved=[...list.querySelectorAll<HTMLElement>('[data-layer-drop]')]
    .find(item=>item.dataset.layerDrop===source.dataset.layerDrop);
  if(moved&&!document.documentElement.hasAttribute('data-illustro-reduced-motion')&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const offset=from-moved.getBoundingClientRect().top;
    if(offset)moved.animate([{transform:'translateY('+offset+'px)'},{transform:'none'}],{duration:130,easing:'ease-out'});
  }
 };
 handle.onpointercancel=handle.onlostpointercapture=clear;
 handle.onkeydown=event=>{
  if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
  event.preventDefault();
  step(event.key==='ArrowUp'?1:-1);
 };
}

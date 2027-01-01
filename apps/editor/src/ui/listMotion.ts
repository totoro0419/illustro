import {cancelMotion,motion,motionAllowed,playMotion} from './motion';
import './brushMotion.css';

// Lists are ordered top-to-bottom, including ties in the two-column brush grid.
// Measure just the visible window, only during navigation or structural edits.
function visible(list:HTMLElement){
  const view=list.getBoundingClientRect();
  const result:{node:HTMLElement;box:DOMRect}[]=[];
  if(!view.height||!view.width)return result;
  const rows=list.children;
  let lo=0,hi=rows.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(rows[mid]!.getBoundingClientRect().bottom<=view.top)lo=mid+1;
    else hi=mid;
  }
  for(let i=lo;i<rows.length&&result.length<48;i++){
    const node=rows[i] as HTMLElement,box=node.getBoundingClientRect();
    if(box.top>=view.bottom)break;
    if(box.bottom>view.top&&box.height)result.push({node,box});
  }
  return result;
}

function cue(row:HTMLElement,delay=0){
  const sample=row.querySelector('.layer-preview,.brush-catalog-sample');
  if(!sample)return;
  playMotion(sample,'selected-ink',[
    {transform:'scaleX(0)',opacity:1},{transform:'scaleX(1)',opacity:1,offset:.64},
    {transform:'scaleX(1)',opacity:0}
  ],{duration:motion.travel,delay,easing:motion.settle,pseudoElement:'::before'});
}

// Scroll only the list. scrollIntoView can also move the surrounding sheet
// and even the viewport. Reuse the resting position if the row already fits.
const pending=new WeakMap<HTMLElement,()=>void>();
export function revealListItem(list:HTMLElement,row:HTMLElement|null,opening=false){
  pending.get(list)?.();
  if(!row||!list.checkVisibility()||!list.clientHeight||!row.offsetHeight)return;
  const view=list.getBoundingClientRect(),box=row.getBoundingClientRect();
  const scale=view.height/list.offsetHeight;
  if(!scale)return;
  const top=(box.top-view.top)/scale-list.clientTop;
  const bottom=top+box.height/scale-list.clientHeight;
  const delta=top<-.5?top:bottom>.5?Math.min(top,bottom):0;
  const smooth=!opening&&motionAllowed()&&Math.abs(delta)>1;
  if(smooth){
    const input=new AbortController();
    const clear=()=>{input.abort();pending.delete(list);};
    const stop=()=>{clear();list.scrollTo({top:list.scrollTop,behavior:'instant'});};
    pending.set(list,stop);
    for(const event of ['pointerdown','wheel','keydown'])
      list.addEventListener(event,stop,{capture:true,passive:true,signal:input.signal});
    list.addEventListener('scrollend',clear,{signal:input.signal});
  }
  if(delta)list.scrollTo({top:list.scrollTop+delta,behavior:smooth?'smooth':'instant'});
  if(!opening&&motionAllowed())cue(row,smooth?motion.shift:0);
}

// One sheet, three beats. Only marks and labels slide in, leaving the list
// boxes, scroll range, footer actions and pressed targets in place.
function openList(list:HTMLElement,header?:Element|null,footer?:Element|null){
  const selected=list.querySelector<HTMLElement>(':scope > [aria-pressed=true]:not(.presetStar),.layer-row[aria-pressed=true]');
  revealListItem(list,selected?.closest<HTMLElement>('[data-layer-drop]')??selected,true);
  if(!motionAllowed()||!list.checkVisibility())return;
  const rows=visible(list);
  const fade=(el:Element,delay:number)=>playMotion(el,'list-open',[
    {opacity:.38},{opacity:1}
  ],{duration:motion.shift,delay,easing:motion.settle,fill:'backwards'});
  if(header)fade(header,0);
  let order=0;
  for(const {node} of rows){
    if(node.matches('.presetStar,.brush-heading'))continue;
    const delay=18+Math.min(order++,5)*14;
    fade(node,delay);
    const caption=node.querySelector('.layer-description,[data-brush-id] > span:first-child,[data-preset] > span:first-child');
    if(caption)playMotion(caption,'list-caption',[{translate:'-8px 0'},{translate:'none'}],
      {duration:motion.enter,delay,easing:motion.settle,fill:'backwards'});
    if(node.ariaPressed==='true'||node.querySelector('.layer-row[aria-pressed=true]'))cue(node,delay);
  }
  if(footer)fade(footer,Math.min(80,order*14));
}

// Match by data identity through DOM replacement, including folder headers.
// Finish a running translation at its current visual position on retarget.
export function listLayout(list:HTMLElement,added?:string){
  if(!motionAllowed()||!list.checkVisibility())return;
  const key=(el:HTMLElement)=>el.dataset.layerDrop??el.dataset.brushId??
    (el.dataset.groupDrop?'folder-'+el.dataset.groupDrop:el.classList.contains('presetStar')?
      'star-'+(el.previousElementSibling as HTMLElement|null)?.dataset.brushId:el);
  const before=new Map<string|HTMLElement,DOMRect>();
  const wasGrid=list.classList.contains('asGrid');
  const old=visible(list);
  for(const {node,box} of old)before.set(key(node),box);
  for(const {node} of old){
    for(const part of node.children)cancelMotion(part,'row-ink');
    cancelMotion(node,'row-position');cancelMotion(node,'layer-row');cancelMotion(node,'list-insert');
  }
  return ()=>{
    if(!motionAllowed()||!list.checkVisibility())return;
    const updated=visible(list);
    const grid=list.classList.contains('asGrid'),changingColumns=wasGrid!==grid;
    const reorderable=list.classList.contains('favoriteList');
    cancelMotion(list,'no-results');
    if(!updated.length&&list.textContent)playMotion(list,'no-results',[{opacity:.32},{opacity:1}],
      {duration:motion.shift,easing:motion.settle});
    for(const {node,box} of updated){
      const prior=before.get(key(node));
      // A star is also a drag handle. Moving its hit box between the initial
      // pointer location and the first drag sample would corrupt slot picking.
      // Keep all slots fixed in Favorites and animate only the ink inside.
      if(reorderable){
        const mark=node.querySelector('.brush-catalog-sample,svg');
        if(mark){
          const x=prior?Math.max(-12,Math.min(12,prior.left-box.left)):0;
          const y=prior?Math.max(-14,Math.min(14,prior.top-box.top)):5;
          if(x||y)playMotion(mark,'favorite-slot',[{translate:x+'px '+y+'px',opacity:.25},{translate:'none',opacity:1}],
            {duration:motion.shift,easing:motion.settle});
        }
        continue;
      }
      if(changingColumns&&box.width&&box.height){
        // Reserve a separate column before joining rows. On the way back,
        // separate the rows before widening them. This also keeps the star
        // and the preview from crossing another brush's name.
        if(!prior){
          playMotion(node,'list-insert',[{opacity:0},{opacity:1}],
            {duration:motion.shift,delay:92,fill:'backwards',easing:motion.settle});
          continue;
        }
        const dx=prior.x-box.x,dy=prior.y-box.y,w=prior.width/box.width,h=prior.height/box.height;
        const move:Keyframe[]=[],ink:Keyframe[]=[];
        // Keep the outlines of the buttons continuous. Counter the change
        // in aspect ratio for the name, stroke preview and star inside them.
        for(let i=0;i<=12;i++){
          const a=Math.min(i/6,1),b=Math.max(i/6-1,0);
          const first=1-a*a*(3-2*a),last=(1-b)**3;
          const u=grid?first:last,v=grid?last:first;
          const sx=1+(w-1)*u,sy=1+(h-1)*v,fit=Math.min(1,sx,sy);
          move.push({transformOrigin:'0 0',translate:dx*u+'px '+dy*v+'px',scale:sx+' '+sy});
          ink.push({scale:fit/sx+' '+fit/sy});
        }
        playMotion(node,'row-position',move,{duration:motion.travel});
        for(const part of node.children)playMotion(part,'row-ink',ink,{duration:motion.travel});
        continue;
      }
      if(!prior){
        const inserted=!!added&&node.dataset.layerDrop===added;
        playMotion(node,inserted?'layer-row':'list-insert',
          [{opacity:.32,translate:inserted?'0 -7px':'0 6px'},{opacity:1,translate:'none'}],
          {duration:motion.enter,easing:motion.settle});
        continue;
      }
      const x=prior.left-box.left,y=prior.top-box.top;
      if(Math.abs(x)+Math.abs(y)<1)continue;
      playMotion(node,'row-position',[{translate:x+'px '+y+'px'},{translate:'none'}],
        {duration:motion.enter,easing:motion.settle});
    }
  };
}

export function installListMotion(){
  const dock=document.getElementById('rightDock')!;
  const layers=document.getElementById('layerPageList')!;
  const brushes=document.querySelector<HTMLElement>('#brushBoxBody .brush-catalog')!;
  const quick=document.getElementById('quickBrush')!;
  const page=()=>dock.classList.contains('open')&&!dock.inert?dock.dataset.panel:'';
  let active=page();
  new MutationObserver(()=>{
    const next=page();
    if(next===active)return;
    active=next;
    if(next==='layers')openList(layers,dock.querySelector('.layer-properties'),dock.querySelector('.layer-toolbar'));
    if(next==='brushBox')openList(brushes,dock.querySelector('.presetFilters'),dock.querySelector('.presetActions'));
  }).observe(dock,{attributes:true,attributeFilter:['data-panel','class','inert']});
  quick.addEventListener('toggle',()=>{
    if(quick.matches(':popover-open'))openList(quick.querySelector('.quick-brush-list')!,quick.querySelector('.quick-bar'));
  });
}

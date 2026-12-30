import type {LayerId} from '@illustro/core';
import {motion,motionAllowed,playMotion} from '../ui/motion';

// Mark only real rows. Do not make a selectable or saveable layer placeholder.
export function layerActivity(ids:ReadonlySet<LayerId>,label:string){
  const marked=new Set<HTMLElement>();
  function sync(){
    for(const row of document.querySelectorAll<HTMLElement>(':is(#layerList,#layerPageList) > [data-layer-drop]')){
      if(!ids.has(row.dataset.layerDrop as LayerId)||marked.has(row))continue;
      const title=row.querySelector<HTMLElement>('.layer-description');
      if(title)title.dataset.task=label;
      row.dataset.layerTask=label;
      row.setAttribute('aria-busy','true');
      marked.add(row);
    }
  }
  function clear(){
    for(const row of marked){
      delete row.dataset.layerTask;
      row.removeAttribute('aria-busy');
      row.querySelector('.layer-description')?.removeAttribute('data-task');
    }
    marked.clear();
  }
  sync();
  return {sync,clear};
}

// Capture only rows intersecting the viewport. A drag has already displaced
// the neighbours, so this is only for insertions, removals and merges.
export function beforeLayerCountChange(list:HTMLElement,added?:string){
  if(!motionAllowed()||!list.checkVisibility())return;
  const view=list.getBoundingClientRect();
  const before=new Map<string,number>();
  const visible=()=>{
    const rows=list.children;
    let lo=0,hi=rows.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(rows[mid]!.getBoundingClientRect().bottom<=view.top)lo=mid+1;
      else hi=mid;
    }
    const values:[HTMLElement,number][]=[];
    for(let i=lo;i<rows.length;i++){
      const row=rows[i] as HTMLElement,top=row.getBoundingClientRect().top;
      if(top>=view.bottom)break;
      if(row.dataset.layerDrop)values.push([row,top]);
    }
    return values;
  };
  for(const [row,top] of visible())before.set(row.dataset.layerDrop!,top);
  return ()=>{
    for(const [row,top] of visible()){
      const old=before.get(row.dataset.layerDrop!);
      if(row.dataset.layerDrop===added){
        playMotion(row,'layer-row',[{opacity:.25,translate:'0 -7px'},{opacity:1,translate:'none'}],
          {duration:motion.enter,easing:motion.settle});
      }else if(old!==undefined&&Math.abs(old-top)>=1){
        const dy=Math.sign(old-top)*Math.min(row.offsetHeight,Math.abs(old-top));
        playMotion(row,'layer-row',[{translate:'0 '+dy+'px'},{translate:'none'}],
          {duration:motion.shift,easing:motion.settle});
      }
    }
  };
}

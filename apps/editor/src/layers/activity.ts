import type {LayerId} from '@illustro/core';
import {motionAllowed} from '../ui/panelMotion';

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
// the neighbours, so this is reserved for removing rows (including a merge).
export function beforeRemovingLayers(list:HTMLElement){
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
      if(old===undefined||Math.abs(old-top)<1)continue;
      row.animate([{translate:'0 '+(old-top)+'px'},{translate:'none'}],
        {duration:135,easing:'cubic-bezier(.2,.8,.2,1)'});
    }
  };
}

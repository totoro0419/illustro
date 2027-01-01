import type {LayerId} from '@illustro/core';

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

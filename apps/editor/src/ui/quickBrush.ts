import {afterSurfaceExit} from './surfaceMotion';
import type {FoundationPreset} from '@illustro/brush-rt';
import {filterBrushCatalog,type BrushCatalogGroup} from '../brushCatalog';
import {previewQueue} from './brushRows';
import {bindChoices,quickButton,quickPicker} from './quickPicker';

export type QuickBrush={
  list:()=>readonly FoundationPreset[];
  favoriteIds:()=>readonly string[];
  recentIds:()=>readonly string[];
  isUser:(id:string)=>boolean;
  choose:(id:string)=>void;
  settings:()=>void;
  manage:()=>void;
};

export function installQuickBrush(button:HTMLButtonElement,api:QuickBrush){
  const panel=quickPicker('quickBrush','ブラシを選択');
  const bar=document.createElement('div');bar.className='quick-bar';
  const list=document.createElement('div');list.className='quick-brush-list';
  list.role='group';list.ariaLabel='ブラシ候補';
  const previews=previewQueue(list);
  const rows=new WeakMap<FoundationPreset,HTMLButtonElement>();
  const positions=new Map<BrushCatalogGroup,number>();
  let group:BrushCatalogGroup='basic';
  const tabs=[['basic','基本'],['all','一覧'],['recent','最近'],['favorites','お気に入り']] as const;
  for(const [key,label] of tabs){
    const b=key==='favorites'?quickButton(label,'star',false):quickButton(label);
    b.dataset.section=key;
    b.onclick=()=>{
      positions.set(group,list.scrollTop);
      if(group===key)positions.delete(group);
      group=key;render();
    };
    bar.append(b);
  }
  const settings=quickButton('ブラシ設定','tune',false);settings.id='quickBrushSettings';
  const manage=quickButton('ブラシの管理','workspace',false);manage.id='quickBrushManage';
  settings.onclick=()=>{panel.hidePopover();api.settings();};
  manage.onclick=()=>{panel.hidePopover();api.manage();};
  bar.append(settings,manage);panel.append(bar,list);

  function create(preset:FoundationPreset){
    const b=quickButton(preset.name,undefined,false);b.dataset.preset=preset.id;
    const name=document.createElement('span');name.textContent=preset.name;
    const sample=document.createElement('span');sample.dataset.previewPending='';
    const canvas=document.createElement('canvas');
    canvas.width=116;canvas.height=36;canvas.ariaHidden='true';
    sample.append(canvas);b.append(sample,name);
    b.onclick=()=>{panel.hidePopover();api.choose(preset.id);};
    rows.set(preset,b);
    return b;
  }
  function render(){
    const matches=filterBrushCatalog(api.list(),{group,isUser:api.isUser,favoriteIds:api.favoriteIds(),recentIds:api.recentIds()});
    const current=(document.getElementById('brush') as HTMLSelectElement).value;
    for(const b of bar.querySelectorAll<HTMLButtonElement>('[data-section]'))b.ariaPressed=String(b.dataset.section===group);
    previews.clear();
    list.replaceChildren(...matches.map(p=>{
      const b=rows.get(p)??create(p);
      b.ariaPressed=String(p.id===current);
      previews.watch(b.querySelector('canvas')!,p);
      return b;
    }));
    if(!matches.length){
      const message=document.createElement('span');
      message.textContent=group==='favorites'?'ブラシの管理で星を付けると表示されます':'使ったブラシがここに並びます';
      const show=quickButton('一覧へ');show.className='quick-empty-action';
      show.onclick=()=>{
        const target=bar.querySelector<HTMLButtonElement>('[data-section=all]')!;
        target.click();target.focus({preventScroll:true});
      };
      message.append(show);list.append(message);
    }
    list.scrollTop=positions.get(group)??0;
  }
  list.addEventListener('keydown',e=>{
    const step=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-2,ArrowDown:2} as Record<string,number>)[e.key];
    if(!step||!(e.target instanceof HTMLButtonElement))return;
    e.preventDefault();e.stopPropagation();
    if(!e.target.hasAttribute('data-preset'))return;
    const i=[...list.children].indexOf(e.target)+step;
    if(i>=0)(list.children.item(i) as HTMLButtonElement|null)?.focus();
  });
  panel.addEventListener('toggle',()=>{
    if(panel.matches(':popover-open'))list.scrollTop=positions.get(group)??0;
    // Keep the rows painted until the popup leaves the top layer, then drop
    // references to custom brushes unless the user already opened it again.
    else afterSurfaceExit(panel,()=>list.replaceChildren());
  });
  bindChoices(button,panel,364,render,()=>{
    positions.set(group,list.scrollTop);
    previews.clear();
  });
}

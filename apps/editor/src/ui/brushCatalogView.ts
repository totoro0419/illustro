import {listLayout,revealListItem} from './listMotion';
import {motion,motionAllowed,playMotion} from './motion';
import {installPresetMark} from './brushGallery';
import {strokeSample} from './strokeSample';
import {installBrushRows} from './brushRows';
import {installBrushReorder} from './brushReorder';
import {CanonicalBuilder,cpuReference,type FoundationPreset} from '@illustro/brush-rt';
import {groups,studioCategory} from '../brushCatalog';
import {taperChoices,tipEditor} from './brushVisuals';
import {wetPresets} from '../wet/presets';
import {icon} from './icons';
import {installWorkspaceDetails} from './workspaceDetails';

export function installBrushCatalogView(picker:HTMLSelectElement,toggle:(id:string)=>void,isFavorite:(id:string)=>boolean,apply:(update:(p:FoundationPreset)=>void)=>boolean,move:(id:string,target:string|null)=>void,previous:()=>void,common:()=>number,syncDetails:()=>void){
  const basic=picker.closest<HTMLElement>('.m10-presets')!;
  const catalog=document.createElement('div');catalog.className='brush-catalog';
  catalog.setAttribute('role','group');catalog.setAttribute('aria-label','ブラシ一覧');
  const opener=document.createElement('button');opener.type='button';opener.className='brush-detail-open';
  const details=installWorkspaceDetails('ブラシ設定','brushBox',opener,{onVisibility(visible){if(visible)syncDetails();}});
  const settings=details.body;
  picker.closest('label')!.after(catalog,opener);
  picker.closest('label')!.setAttribute('hidden','');
  const search=basic.querySelector('details');
  const filter=document.getElementById('brushGroup') as HTMLSelectElement;
  // These selects provide values to commands only. The list and filter strip
  // already expose their own buttons; no hidden combobox mirrors are needed.
  picker.dataset.workspaceNative=filter.dataset.workspaceNative='';
  const filters=document.createElement('div');filters.className='presetFilters';
  const get=(id:string)=>document.getElementById(id)!;
  function action(title:string,glyph:Parameters<typeof icon>[0]){
    const b=document.createElement('button');b.type='button';b.title=b.ariaLabel=title;b.innerHTML=icon(glyph);return b;
  }
  const footer=document.createElement('div');footer.className='presetActions';
  const more=action('その他','more');
  opener.innerHTML=icon('tune')+'ブラシ設定';opener.title=opener.ariaLabel='ブラシ設定';
  const back=action('前のブラシ','back');back.id='previousBrush';back.hidden=true;back.onclick=previous;
  footer.append(back,opener,more);
  const manage=get('brushFavorite').closest('details')!;
  get('brushFavorite').hidden=true;
  const save=get('brushSave');
  save.title=save.ariaLabel='自作に保存';save.textContent='自作に保存';
  const options=action('その他','more');
  const tools=document.createElement('div');tools.className='presetMenu';tools.hidden=true;
  const message=get('brushLibraryStatus');message.textContent='';
  const status=get('brushModifiedStatus');status.className='draftMark';
  details.label.after(status,save,options);
  details.header.after(tools);
  const menu=document.createElement('div');menu.className='presetMenu';menu.hidden=true;
  const entries=[get('brushDuplicate'),get('brushRename'),get('brushExport'),get('brushReset'),get('brushDelete')];
  const libraryTools=[get('brushRecoverLast'),get('brushImport')];
  const reorder=installBrushReorder(catalog,move);
  function orderCommands(id:string){
    if(filter.value!=='favorites')return [];
    const buttons=[...catalog.querySelectorAll<HTMLElement>('[data-brush-id]')];
    const i=buttons.findIndex(b=>b.dataset.brushId===id);
    if(i<0)return [];
    const actions:HTMLButtonElement[]=[];
    for(const step of [-1,1] as const){
      if(!buttons[i+step])continue;
      const item=document.createElement('button');item.type='button';
      item.textContent=step<0?'一つ上へ':'一つ下へ';
      item.onclick=()=>{closeMenu();reorder.step(id,step);};actions.push(item);
    }
    return actions;
  }
  const showMenu=(host:HTMLElement,button:HTMLButtonElement)=>{
    const hide=!host.hidden&&button.ariaExpanded==='true';
    for(const item of [more,options])item.ariaExpanded='false';
    tools.hidden=menu.hidden=true;
    if(hide)return;
    // Keep original command nodes connected when changing the menu's owner.
    manage.append(...entries,...libraryTools);
    host.replaceChildren(...entries.filter(b=>b.id!=='brushDuplicate'||!entries[1]!.hasAttribute('disabled')));
    if(button===more){host.prepend(...orderCommands(picker.value));host.append(...libraryTools);}
    host.hidden=false;button.ariaExpanded='true';
    host.onclick=e=>{if((e.target as Element).closest('button')){host.hidden=true;button.ariaExpanded='false';}};
  };
  more.onclick=()=>showMenu(menu,more);options.onclick=()=>showMenu(tools,options);
  const closeMenu=()=>{menu.hidden=tools.hidden=true;more.ariaExpanded=options.ariaExpanded='false';};
  document.addEventListener('pointerdown',e=>{if((!menu.hidden||!tools.hidden)&&!(e.target as Element).closest('.presetMenu,.presetActions,.workspace-details-pane header')){
    closeMenu();if((e.target as Element).closest('.surface')){e.preventDefault();e.stopImmediatePropagation();}
  }},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(!menu.hidden||!tools.hidden)){e.stopImmediatePropagation();closeMenu();}},true);
  manage.before(menu,footer,message);manage.hidden=true;
  new MutationObserver(()=>{
    const host=details.detail.hidden?basic:details.detail;
    if(message.parentElement!==host)host.append(message);
    menu.hidden=tools.hidden=true;
    for(const item of [more,options])item.ariaExpanded='false';
  }).observe(details.detail,{attributes:true,attributeFilter:['hidden']});
  for(const [value,title] of [['recent','最近'],['favorites','お気に入り']] as const){
    const b=action(title,value==='favorites'?'star':'history');b.dataset.group=value;
    b.onclick=()=>chooseGroup(value);
    filters.append(b);
  }
  const bar=document.createElement('div');bar.className='brushSections studioCategories';
  const positions=new Map<string,number>();
  const groupKey='illustro.brush.group';
  for(const title of ['基本','一覧',...groups,'自作']){
    const key=title==='基本'?'basic':title==='一覧'?'all':title==='自作'?'user':'cat:'+title;
    if(key!=='user'&&key!=='all')filter.add(new Option(title,key));
    const tab=document.createElement('button');tab.type='button';tab.dataset.group=key;tab.textContent=title;
    if(key==='basic'||key==='all'){
      tab.onclick=()=>chooseGroup(key);
      filters.insertBefore(tab,filters.querySelector('[data-group="recent"]'));
    }else{
      tab.dataset.category=title;
      tab.onclick=()=>{
        if(filter.value!=='all'||query.value)chooseGroup('all');
        const node=[...catalog.querySelectorAll<HTMLElement>('.brush-heading')].find(h=>h.dataset.category===title);
        if(node){
          catalog.scrollTop+=node.getBoundingClientRect().top-catalog.getBoundingClientRect().top;
          for(const b of bar.querySelectorAll('button'))b.ariaPressed=String(b===tab);
        }else if(key==='user')chooseGroup('user');
      };
      bar.append(tab);
    }
  }
  try{filter.value=localStorage.getItem(groupKey)??'basic';}catch{filter.value='basic';}
  if(!filter.value)filter.value='basic';
  const toolOnly=new Option('使用中の道具','tool');toolOnly.hidden=true;filter.add(toolOnly);
  let last=filter.value,storedGroup=last;
  bar.role='group';bar.ariaLabel='ブラシ一覧の分類へ移動';
  const category=document.createElement('button');category.type='button';category.textContent='分類';
  bar.id='brushCategories';category.setAttribute('aria-controls',bar.id);category.ariaExpanded='false';
  bar.addEventListener('wheel',event=>{
    if(event.ctrlKey||event.shiftKey||Math.abs(event.deltaX)>=Math.abs(event.deltaY))return;
    const before=bar.scrollLeft;
    bar.scrollLeft+=event.deltaY*(event.deltaMode===WheelEvent.DOM_DELTA_LINE?16:1);
    if(before!==bar.scrollLeft)event.preventDefault();
  },{passive:false});
  function categories(open:boolean){
    bar.hidden=!open;category.ariaExpanded=String(open);category.ariaPressed=String(open);
    if(open)bar.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  category.onclick=()=>{if(search?.open)closeSearch();categories(!!bar.hidden);};
  filters.append(category);catalog.before(bar);bar.hidden=true;
  const query=get('brushSearch') as HTMLInputElement;
  let prior='',lastQuery='';
  function chooseGroup(value:string){
    const previous=prior;
    categories(value==='all');
    if(search)search.open=false;
    query.value='';prior='';
    const repeat=filter.value===value;
    filter.value=value;filter.dispatchEvent(new Event('change',{bubbles:true}));
    if(!previous&&repeat)catalog.scrollTop=0;
  }
  function closeSearch(){
    if(search)search.open=false;
    if(query.value){query.value='';query.dispatchEvent(new Event('input'));}
  }
  query.addEventListener('input',()=>{
    if(filter.value==='tool')filter.value='all';
    if(query.value&&!prior){
      prior=filter.value;
      if(prior==='basic')filter.value='all';
    }else if(!query.value&&prior){
      filter.value=prior;prior='';
    }
  });
  if(search){
    filter.closest('label')!.hidden=true;
    search.open=false;search.id='brushSearchPanel';
    query.ariaLabel='ブラシを検索';query.closest('label')!.replaceChildren(query);
    const find=action('検索・絞り込み','search');find.setAttribute('aria-controls',search.id);find.ariaExpanded='false';
    find.onclick=()=>{
      categories(false);
      if(search.open)closeSearch();
      else{
        search.open=true;query.focus({preventScroll:true});
        if(motionAllowed()){
          const anchor=find.getBoundingClientRect(),field=query.getBoundingClientRect();
          const center=Math.max(0,Math.min(field.width,anchor.x+anchor.width/2-field.x));
          const right=Math.max(0,field.width-center-14),left=Math.max(0,center-14);
          playMotion(query,'search-field',[
            {clipPath:'inset(0 '+right+'px 0 '+left+'px round 16px)',opacity:.45},
            {clipPath:'inset(0 0 0 0 round 0px)',opacity:1}
          ],{duration:motion.enter,easing:motion.settle});
        }
      }
    };
    search.addEventListener('toggle',()=>find.ariaExpanded=String(search.open));
    basic.addEventListener('keydown',e=>{
      if(e.key!=='Escape'||e.isComposing)return;
      if(!bar.hidden){categories(false);category.focus({preventScroll:true});}
      else if(search.open){
        if(query.value){query.value='';query.dispatchEvent(new Event('input'));}
        else{closeSearch();find.focus({preventScroll:true});}
      }else return;
      e.preventDefault();e.stopPropagation();
    });
    filters.append(find);bar.before(filters,search);
  }
  // The detailed controls are direct siblings of .m10-presets, not children of it.
  const brushSettings=Array.from(basic.parentElement!.querySelectorAll<HTMLDetailsElement>(':scope > details.brush-disclosure'));
  for(const [index,disclosure] of brushSettings.entries()){
    disclosure.open=index===0;
    settings.append(disclosure);
  }
  brushSettings[0]?.prepend(get('brushBoundary').closest('label')!,get('paintBehind').closest('label')!);
  if(brushSettings[0] instanceof HTMLDetailsElement)brushSettings[0].open=true;

  let current:FoundationPreset|undefined,original:FoundationPreset|undefined,originalKey='';
  const strands=document.createElement('input');strands.type='number';strands.min='2';strands.max='24';strands.step='1';strands.ariaLabel='毛数';
  const bundle=document.createElement('div');bundle.className='strandCount';
  bundle.append('毛数',strands);
  const setStrands=()=>{if(strands.validity.valid&&Number.isInteger(strands.valueAsNumber))apply(p=>{if(p.studio?.mode==='bundle')p.studio.strands=strands.valueAsNumber;});
    else if(current?.studio?.mode==='bundle')strands.value=String(current.studio.strands??7);};
  strands.onchange=setStrands;
  for(const sign of [-1,1]){const b=document.createElement('button');b.type='button';b.textContent=sign===1?'＋':'−';
    b.onclick=()=>{strands.stepUp(sign);setStrands();};bundle.append(b);}
  const studio=document.createElement('div');studio.className='studioModes';
  const choices=document.createElement('select');choices.ariaLabel='先端の切り替え';
  const taper=taperChoices(apply);
  const velocity=document.createElement('label');velocity.textContent='指・マウスの速度で強弱';
  const check=document.createElement('input');check.type='checkbox';velocity.prepend(check);
  try{check.checked=localStorage.getItem('illustro.speed-pressure')==='1';}catch{}
  check.onchange=()=>{try{localStorage.setItem('illustro.speed-pressure',check.checked?'1':'0');}catch{check.checked=false;}};
  studio.append(choices,bundle);
  function reflectMode(p:FoundationPreset){
    const s=p.studio;
    bundle.hidden=s?.mode!=='bundle';
    if(!bundle.hidden)strands.value=String(s?.strands??7);
    choices.hidden=!s||s.mode==='ribbon'||s.mode==='bundle';
    if(choices.hidden||!s)return;
    const items=s.mode==='dual'?{random:'複数先端に戻す',min:'重なり',add:'加算',subtract:'引き算',multiply:'乗算',max:'強い方'}:
      s.mode==='bundle'?Object.fromEntries(Array.from({length:23},(_,i)=>[String(i+2),'毛束 '+(i+2)+'本'])):
      {dual:'2枚を合成',random:'ランダム',sequence:'順番',pingpong:'往復',pressure:'筆圧',speed:'速度',direction:'方向'};
    choices.replaceChildren(...Object.entries(items).map(([key,label])=>new Option(String(label),key)));
    choices.value=s.mode==='dual'?s.combine??'multiply':s.mode==='bundle'?String(s.strands??7):s.mode;
    choices.onchange=()=>apply(draft=>{
      const v=draft.studio!;
      if(choices.value==='dual'||choices.value==='random')draft.studio={mode:choices.value,combine:'multiply'};
      else if(v.mode==='dual')v.combine=choices.value as NonNullable<typeof v.combine>;
      else if(v.mode==='bundle')v.strands=Number(choices.value);
      else v.mode=choices.value as typeof v.mode;
    });
  }
  let onPreview:(p:FoundationPreset)=>void=()=>{};
  const first=brushSettings[0];
  if(first){
    const advanced=first.querySelector<HTMLElement>('#brushEditorAdvanced')!;
    const sections=[...advanced.querySelectorAll<HTMLDetailsElement>(':scope > .brush-editor-section')];
    sections[1]?.querySelector('.brush-editor-section-body')?.prepend(get('force').closest('label')!);
    const texture=sections[3]?.querySelector<HTMLElement>('.brush-editor-section-body')!;
    const strength=get('brushTexture').closest('label');
    if(texture&&strength)texture.prepend(strength);
    const [curve,fade,tip,paper,stabilize,scatter,dynamics]=sections as [HTMLDetailsElement,HTMLDetailsElement,HTMLDetailsElement,HTMLDetailsElement,HTMLDetailsElement,HTMLDetailsElement,HTMLDetailsElement];
    const input=brushSettings[1]!;input.id='studioInput';
    const pressure=get('devicePressureSensitivity'),pressureRow=pressure.closest('label')!;
    const pressureHint=pressureRow.nextElementSibling;
    input.append(pressureRow);
    if(pressureHint?.matches('small')){
      pressureHint.id='devicePressureHint';
      pressure.setAttribute('aria-describedby',pressureHint.id);
      input.append(pressureHint);
    }
    input.append(velocity);
    get('workspaceBoxBody').prepend(input);
    const jump=document.createElement('button');jump.type='button';jump.textContent='端末の入力設定';
    jump.onclick=()=>document.dispatchEvent(new CustomEvent('studio-setting',{detail:'input'}));
    const wrap=(name:string,...nodes:HTMLElement[])=>{
      const d=document.createElement('details'),title=document.createElement('summary');
      title.textContent=name;d.append(title,...nodes);return d;
    };
    const body=(d:HTMLDetailsElement)=>d.querySelector<HTMLElement>('.brush-editor-section-body')!;
    body(fade).prepend(taper.bar);body(tip).append(studio);
    const spacing=get('brushSpacing').closest('label')!;
    const fine=wrap('精密設定',spacing);
    const axis=tipEditor(get('brushTipShape') as HTMLSelectElement,apply);
    body(tip).prepend(axis.editor);
    body(tip).append(fine);
    const files=wrap('先端素材',get('brushTipFile').closest('label')!);
    body(tip).append(files,studio);
    const mode=wrap('描き方',get('brushBoundary').closest('label')!,get('paintBehind').closest('label')!,get('showBrushSize'));
    first.querySelector('summary')!.textContent='基本';
    first.append(stabilize);
    advanced.replaceChildren();advanced.hidden=true;
    const groups=[first,wrap('筆圧と入り抜き',body(fade),wrap('筆圧を細かく調整',body(curve)),jump),wrap('先端',body(tip)),wrap('質感と散布',body(paper),body(scatter)),wrap('動き',body(dynamics)),mode];
    settings.replaceChildren(...groups);
    const positions=new Map<string,number>();
    // The preceding section may still be collapsing. Its old height is
    // not part of the scroll destination. Give any new input priority.
    let revealTimer=0;
    const cancelReveal=()=>window.clearTimeout(revealTimer);
    for(const type of ['pointerdown','wheel','keydown'])settings.addEventListener(type,cancelReveal,{passive:true});
    for(const [i,d] of groups.entries()){
      d.classList.add('brushSection');d.name='brushAccordion';
      d.addEventListener('toggle',()=>{if(!d.open||!current)return;
        positions.set(current.id,i);
        cancelReveal();
        if(details.detail.hidden)return;
        if(!motionAllowed()){
          settings.scrollTop=d.offsetTop-groups[0]!.offsetTop;
          return;
        }
        revealTimer=window.setTimeout(()=>{
          if(!d.open||!d.checkVisibility())return;
          const box=d.getBoundingClientRect(),view=settings.getBoundingClientRect();
          if(box.top<view.top||box.bottom>view.bottom)
            settings.scrollTo({top:d.offsetTop-groups[0]!.offsetTop,behavior:motionAllowed()?'smooth':'instant'});
        },motion.enter);
      });
    }
    const sample=strokeSample('筆跡見本・ここに試し描き',(canvas,trial,before)=>{
      if(!current||!original)return {changed:false,scale:1};
      const changed=originalKey!==JSON.stringify(current);
      const p=before&&changed?original:current;
      const {width:w,height:h}=canvas,size=Math.min(h*.62,p.size);
      const midpoint=Number((get('devicePressureSensitivity') as HTMLInputElement).value)/100;
      const builder=new CanonicalBuilder({...p,size,color:[.15,.18,.26]},[371,552],0,{
        forceFadeGeometry:'adaptive-v1',studioInput:check.checked&&trial[0]?.pointerType!=='pen'?'speed':true,
        ...(p.stabilization.scope==='common'?{commonStabilization:{...p.stabilization,constant:common()}}:{}),
        deviceCurve:[[0,0],[.5,midpoint],[1,1]],freehandStabilizationScale:1,strongFreehand:true,distanceCorrection:true,stabilizationGeometry:'freehand-v4'});
      if(trial.length)for(const point of trial){
        if(point.phase==='release')builder.release(point);
        else if(point.pointerType==='pen')builder.accept(point);
        else{const {pressure,...position}=point;builder.accept(position);}
      }
      else for(let i=0;i<=32;i++){const k=i/32;builder.accept({x:w*(.07+.86*k),y:h*(.5+.18*Math.sin(k*Math.PI*2)),t:i*9,pressure:.18+Math.sin(k*Math.PI)*.76,pointerType:'pen'});}
      builder.finish();
      const base=p.blend==='erase'?new Uint8ClampedArray(w*h*4):undefined;
      if(base)for(let i=0;i<base.length;i+=4)base.set([59,67,91,255],i);
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(cpuReference(builder.record(),w,h,base)),w,h),0,0);
      return {changed,scale:size/p.size};
    });
    tools.after(sample.root);
    const reset=()=>{
      original=current&&structuredClone(current);originalKey=JSON.stringify(original);sample.reset();
      settings.querySelectorAll('input[type=range]').forEach(r=>r.dispatchEvent(new Event('studio-reset-values')));
    };
    save.addEventListener('brush-saved',reset);
    new MutationObserver(()=>{if(details.detail.hidden)sample.reset();else reset();}).observe(details.detail,{attributes:true,attributeFilter:['hidden']});
    onPreview=p=>{
      const switched=current?.id!==p.id;current=p;
      if(switched){reset();groups[positions.get(p.id)??0]!.open=true;}
      reflectMode(p);
      const precise=p.renderer==='sweep'||p.studio?.mode==='ribbon';
      const row=get('brushSpacing').closest('.workspace-range')??spacing;
      if(precise!==fine.contains(row)){
        if(precise)fine.append(row);else fine.before(row);
      }
      fine.hidden=!precise;files.hidden=p.renderer==='sweep';
      taper.reflect(p.forceFade);axis.reflect(p);
      texture.classList.toggle('textureOff',p.texture.paper.strength===0);
      sample.update();
    };
  }

  const browse=action('ブラシをグリッドで表示','grip');browse.id='brushGalleryOpen';
  browse.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8">'+[3,13].flatMap(x=>[3,13].map(y=>'<rect x="'+x+'" y="'+y+'" width="8" height="8" rx="1.6"/>')).join('')+'</svg>';
  const gridIcon=browse.innerHTML;
  browse.onclick=()=>{
    const reflow=listLayout(catalog);
    const y=catalog.getBoundingClientRect().top;
    const top=[...catalog.querySelectorAll<HTMLElement>('[data-brush-id]')].find(node=>node.getBoundingClientRect().bottom>y);
    reorder.cancel();
    const grid=catalog.classList.toggle('asGrid');browse.ariaPressed=String(grid);
    browse.innerHTML=grid?'<svg viewBox="0 0 24 24" width="20"><path stroke="currentColor" stroke-width="2" d="M3 7h18M3 17h18"/></svg>':gridIcon;
    browse.title=browse.ariaLabel=grid?'縦列で表示':'格子で表示';
    top?.scrollIntoView({block:'start'});
    reflow?.();
    try{localStorage.setItem('illustro.brush.grid',String(grid));}catch{}
  };
  filters.append(browse);
  try{if(localStorage.getItem('illustro.brush.grid')==='true')browse.click();}catch{}
  const adjust=action('筆の詳細','tune');adjust.append('設定');
  adjust.onclick=()=>picker.dispatchEvent(new Event('wet-edit'));
  function wetState(id:string){
    if(id){
      if(filter.value==='tool'&&search)search.open=false;
      if(adjust.parentElement!==footer)footer.replaceChildren(back,adjust);
      menu.hidden=true;
    }else if(adjust.parentElement===footer){
      footer.replaceChildren(back,opener,more);
    }
  }
  const updateMark=installPresetMark();
  const rows=installBrushRows(catalog,picker,{
    toggle,reorder,isFavorite,
    showAll(){chooseGroup('all');filters.querySelector<HTMLButtonElement>('[data-group=all]')?.focus({preventScroll:true});},
    saveCustom(){save.click();},
    edit(id){
      if(wetPresets.some(w=>w.id===id))adjust.click();
      else details.show(true);
    },
    manage(preset){
      const fav=action('お気に入り','star');fav.textContent=isFavorite(preset.id)?'★を外す':'★に追加';
      fav.onclick=()=>{closeMenu();toggle(preset.id);};
      const desc=document.createElement('strong');desc.textContent=preset.name+'　'+preset.purpose;
      closeMenu();
      if(picker.value===preset.id&&!wetPresets.some(w=>w.id===preset.id)){showMenu(menu,more);menu.prepend(desc,fav);}
      else{manage.append(...entries,...libraryTools);menu.replaceChildren(desc,fav,...orderCommands(preset.id));menu.hidden=false;}
      fav.focus({preventScroll:true});
    }
  });
  let selected:string|undefined,querySelection:string|undefined;
  function render(matches:readonly FoundationPreset[],active:FoundationPreset|undefined,isUser:(id:string)=>boolean){
    const group=filter.value;
    if(group==='tool')prior='';
    const changed=last!==group,searchChanged=query.value!==lastQuery;
    // An active query is a temporary view, never a group's saved position.
    if((changed||searchChanged)&&!lastQuery)positions.set(last,catalog.scrollTop);
    if(query.value&&!lastQuery)querySelection=selected;
    const follow=selected!==active?.id||!!lastQuery&&!query.value&&querySelection!==active?.id;
    selected=active?.id;
    const top=searchChanged||changed?(query.value?0:positions.get(group)??0):undefined;
    lastQuery=query.value;
    if(changed||!category.title){
      category.textContent='分類';
      if(!query.value)categories(group==='all');
      category.title=category.textContent;
      for(const b of bar.querySelectorAll<HTMLButtonElement>('button'))b.ariaPressed=String(b.dataset.group===group);
      for(const b of filters.querySelectorAll<HTMLButtonElement>('[data-group]'))b.ariaPressed=String(b.dataset.group===group);
      last=group;
    }
    if(!prior&&group!=='tool'&&storedGroup!==group){
      try{localStorage.setItem(groupKey,group);storedGroup=group;}catch{}
    }
    const name=active?.name??'ブラシ';
    if(details.label.textContent!==name)details.label.textContent=name;
    updateMark(active?.id);
    if(group==='all'&&!query.value){
      const categoryOf=(p:FoundationPreset)=>isUser(p.id)?'自作':studioCategory(p);
      const ordered=new Map([...groups,'自作'].map(name=>[name,[] as FoundationPreset[]]));
      for(const p of matches){
        const name=categoryOf(p);
        if(!ordered.has(name))ordered.set(name,[]);
        ordered.get(name)!.push(p);
      }
      for(const b of bar.querySelectorAll('button'))b.hidden=b.dataset.group!=='user'&&!ordered.get(b.dataset.category!)?.length;
      rows([...ordered.values()].flat(),active,group,query.value,isUser,categoryOf);
    }else{
      for(const b of bar.querySelectorAll('button'))b.hidden=false;
      rows(matches,active,group,query.value,isUser);
    }
    if(top!==undefined)catalog.scrollTop=top;
    if(follow&&active&&!reorder.committing())
      revealListItem(catalog,catalog.querySelector<HTMLElement>('[data-brush-id][aria-pressed=true]'));
  }
  function preview(p:FoundationPreset){onPreview(p);}
  return {render,details,preview,wetState};
}

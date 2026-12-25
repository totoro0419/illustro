import {strokeSample} from './strokeSample';
import {preloadSample} from './brushGallery';
import {CanonicalBuilder,cpuReference,type FoundationPreset} from '@illustro/brush-rt';
import {groups} from '../brushCatalog';
import {wetPreview,wetPresets} from '../wet/presets';
import {icon} from './icons';
import {installWorkspaceDetails} from './workspaceDetails';

const width=116,height=36;
export function installBrushCatalogView(picker:HTMLSelectElement,toggle:(id:string)=>void,isFavorite:(id:string)=>boolean,apply:(update:(p:FoundationPreset)=>void)=>boolean,move:(id:string,target:string)=>void,previous:()=>void,common:()=>number){
  const basic=picker.closest('.m10-presets')!;
  const catalog=document.createElement('div');catalog.className='brush-catalog';
  catalog.setAttribute('role','group');catalog.setAttribute('aria-label','ブラシ一覧');
  const opener=document.createElement('button');opener.type='button';opener.className='brush-detail-open';
  opener.textContent='ブラシ設定';
  const details=installWorkspaceDetails('ブラシ設定','brushBox',opener);
  const settings=details.body;
  picker.closest('label')!.after(catalog,opener);
  picker.closest('label')!.setAttribute('hidden','');
  const search=basic.querySelector('details');
  const filter=document.getElementById('brushGroup') as HTMLSelectElement;
  const filters=document.createElement('div');filters.className='presetFilters';
  const get=(id:string)=>document.getElementById(id)!;
  function action(title:string,glyph:Parameters<typeof icon>[0]){
    const b=document.createElement('button');b.type='button';b.title=b.ariaLabel=title;b.innerHTML=icon(glyph);return b;
  }
  const footer=document.createElement('div');footer.className='presetActions';
  const more=action('その他','more');
  opener.innerHTML=icon('tune');opener.title=opener.ariaLabel='ブラシ設定';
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
  const showMenu=(host:HTMLElement,button:HTMLButtonElement)=>{
    const hide=!host.hidden&&button.ariaExpanded==='true';
    for(const item of [more,options])item.ariaExpanded='false';
    tools.hidden=menu.hidden=true;
    if(hide)return;
    // Keep original command nodes connected when changing the menu's owner.
    manage.append(...entries,...libraryTools);
    host.replaceChildren(...entries.filter(b=>b.id!=='brushDuplicate'||!entries[1]!.hasAttribute('disabled')));
    if(button===more)host.append(...libraryTools);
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
    b.onclick=()=>{
      const input=document.getElementById('brushSearch') as HTMLInputElement;
      filter.value=value;filter.dispatchEvent(new Event('change',{bubbles:true}));
      catalog.scrollTop=0;
    };
    filters.append(b);
  }
  const bar=document.createElement('div');bar.className='brushSections studioCategories';
  const positions=new Map<string,number>();
  const groupKey='illustro.brush.group';
  for(const title of ['基本','一覧',...groups,'自作']){
    const key=title==='基本'?'basic':title==='一覧'?'all':title==='自作'?'user':'cat:'+title;
    if(key!=='user'&&key!=='all')filter.add(new Option(title,key));
    const tab=document.createElement('button');tab.type='button';tab.dataset.group=key;tab.textContent=title;
    tab.onclick=()=>{
      bar.hidden=true;category.ariaExpanded='false';
      filter.value=key;filter.dispatchEvent(new Event('change',{bubbles:true}));
      bar.scrollLeft=tab.offsetLeft-bar.offsetLeft-(bar.clientWidth-tab.offsetWidth)/2;
    };
    if(key==='basic')filters.prepend(tab);else bar.append(tab);
  }
  try{filter.value=localStorage.getItem(groupKey)??'basic';}catch{filter.value='basic';}
  if(!filter.value)filter.value='basic';
  const toolOnly=new Option('使用中の道具','tool');toolOnly.hidden=true;filter.add(toolOnly);
  let last=filter.value;
  const category=document.createElement('button');category.type='button';category.textContent='分類';
  category.onclick=()=>{bar.hidden=!bar.hidden;category.ariaExpanded=String(!bar.hidden);};
  filters.append(category);catalog.before(bar);bar.hidden=true;
  const query=get('brushSearch') as HTMLInputElement;
  let prior='',returnTop=0,restoring=false;
  query.addEventListener('input',()=>{
    if(!prior&&query.value)returnTop=catalog.scrollTop;
    restoring=!!prior&&!query.value;
  });
  query.addEventListener('input',()=>{
    if(filter.value==='tool')filter.value='all';
    if(query.value&&!prior){prior=filter.value;if(prior==='basic'||prior==='tool')filter.value='all';}
    else if(!query.value&&prior){filter.value=prior;prior='';}
  });
  query.addEventListener('keydown',e=>{if(e.key==='Escape'&&query.value){e.preventDefault();e.stopPropagation();query.value='';query.dispatchEvent(new Event('input'));}});

  if(search){
    filter.closest('label')!.hidden=true;
    search.open=false;
    const find=document.createElement('button');find.type='button';find.innerHTML=icon('search');find.ariaLabel=find.title='検索・絞り込み';
    find.onclick=()=>{search.open=!search.open;if(search.open)document.getElementById('brushSearch')?.focus({preventScroll:true});};
    search.addEventListener('toggle',()=>find.ariaExpanded=String(search.open));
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

  let current:FoundationPreset|undefined,original:FoundationPreset|undefined;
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
  const taper=document.createElement('select');taper.ariaLabel='入り抜きの形';
  for(const name of ['カスタム','自然','鋭い','丸い','長い','筆風'])taper.add(new Option(name));
  taper.onchange=()=>{
    const i=taper.selectedIndex;
    if(!i)return;
    apply(p=>{p.forceFade={enabled:true,scope:'brush',start:i===4?.46:i===5?.28:.15,end:i===4?.46:.22,minimum:i===3?.22:.025,curve:[[0,0],[.5,[.5,.5,.19,.84,.44,.7][i]!],[1,1]]};});
  };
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
    input.append(get('devicePressureSensitivity').closest('label')!,velocity);
    get('workspaceBoxBody').prepend(input);
    const jump=document.createElement('button');jump.type='button';jump.textContent='端末の入力設定';
    jump.onclick=()=>{document.dispatchEvent(new CustomEvent('studio-setting',{detail:'input'}));input.open=true;requestAnimationFrame(()=>input.scrollIntoView());};
    const wrap=(name:string,...nodes:HTMLElement[])=>{
      const d=document.createElement('details'),title=document.createElement('summary');
      title.textContent=name;d.append(title,...nodes);return d;
    };
    const body=(d:HTMLDetailsElement)=>d.querySelector<HTMLElement>('.brush-editor-section-body')!;
    body(fade).prepend(taper);body(tip).append(studio);
    const spacing=get('brushSpacing').closest('label')!;
    const fine=wrap('精密設定',spacing);
    const axis=document.createElement('canvas');axis.width=168;axis.height=104;
    axis.style.cssText='display:block;width:84px;height:52px;margin:auto;pointer-events:none';
    axis.ariaLabel='先端の角度と縦横比';body(tip).prepend(axis);
    const drawAxis=()=>{
      if(!current||details.detail.hidden||!axis.clientWidth)return;
      const ctx=axis.getContext('2d')!,{angle,aspect}=current.tip;
      ctx.clearRect(0,0,168,104);ctx.save();ctx.translate(84,52);ctx.rotate(angle);
      ctx.fillStyle='#d9dfeb';ctx.beginPath();ctx.ellipse(0,0,40,Math.max(1,40*aspect),0,0,2*Math.PI);ctx.fill();
      ctx.strokeStyle='#355aca';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(-47,0);ctx.lineTo(47,0);ctx.stroke();
      ctx.beginPath();ctx.arc(43,0,5,0,2*Math.PI);ctx.fillStyle='#355aca';ctx.fill();ctx.restore();
    };
    new ResizeObserver(drawAxis).observe(axis);
    body(tip).append(fine);
    const files=wrap('先端素材',get('brushTipFile').closest('label')!);
    body(tip).append(files,studio);
    const mode=wrap('描き方',get('brushBoundary').closest('label')!,get('paintBehind').closest('label')!,get('showBrushSize'));
    first.querySelector('summary')!.textContent='基本';
    first.append(stabilize);
    advanced.replaceChildren();advanced.hidden=true;
    const groups=[first,wrap('筆圧と入り抜き',body(curve),body(fade),jump),wrap('先端',body(tip)),wrap('質感と散布',body(paper),body(scatter)),wrap('動き',body(dynamics)),mode];
    settings.replaceChildren(...groups);
    const positions=new Map<string,number>();
    for(const [i,d] of groups.entries()){
      d.classList.add('brushSection');d.name='brushAccordion';
      d.addEventListener('toggle',()=>{if(!d.open||!current)return;
        positions.set(current.id,i);
        if(!details.detail.hidden)settings.scrollTop=d.offsetTop-groups[0]!.offsetTop;
      });
    }
    const sample=strokeSample('筆跡見本・ここに試し描き',(canvas,trial,before)=>{
      if(!current||!original)return {changed:false,scale:1};
      const changed=JSON.stringify(original)!==JSON.stringify(current);
      const p=before&&changed?original:current;
      const {width:w,height:h}=canvas,size=Math.min(h*.62,p.size);
      const midpoint=Number((get('devicePressureSensitivity') as HTMLInputElement).value)/100;
      const builder=new CanonicalBuilder({...p,size,color:[.15,.18,.26]},[371,552],0,{
        forceFadeGeometry:'adaptive-v1',studioInput:check.checked&&trial[0]?.pointerType!=='pen'?'speed':true,
        ...(p.stabilization.scope==='common'?{commonStabilization:{...p.stabilization,constant:common()}}:{}),
        deviceCurve:[[0,0],[.5,midpoint],[1,1]],freehandStabilizationScale:1,strongFreehand:true,distanceCorrection:true});
      if(trial.length)for(const point of trial){
        if(point.pointerType==='pen')builder.accept(point);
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
      original=current&&structuredClone(current);sample.reset();
      settings.querySelectorAll('input[type=range]').forEach(r=>r.dispatchEvent(new Event('studio-reset-values')));
    };
    save.addEventListener('brush-saved',reset);
    new MutationObserver(()=>{if(details.detail.hidden)sample.reset();else reset();}).observe(details.detail,{attributes:true,attributeFilter:['hidden']});
    onPreview=p=>{
      const switched=current?.id!==p.id;current=p;
      if(switched){reset();taper.selectedIndex=0;groups[positions.get(p.id)??0]!.open=true;}
      reflectMode(p);
      const precise=p.renderer==='sweep'||p.studio?.mode==='ribbon';
      const row=get('brushSpacing').closest('.workspace-range')??spacing;
      if(precise!==fine.contains(row)){
        if(precise)fine.append(row);else fine.before(row);
      }
      fine.hidden=!precise;files.hidden=p.renderer==='sweep';
      if(groups[2]!.open)drawAxis();
      texture.classList.toggle('textureOff',p.texture.paper.strength===0);
      sample.update();
    };
  }

  const cache=new Map<FoundationPreset,ImageData>(),waiting=new Map<HTMLCanvasElement,FoundationPreset>();
  let idle=0;
  const queue=()=>{
    if(idle||!waiting.size)return;
    idle=window.requestIdleCallback ? window.requestIdleCallback(draw,{timeout:200}) : window.setTimeout(()=>draw(),16);
  };
  const draw=(deadline?:IdleDeadline)=>{
    idle=0;
    const next=waiting.entries().next();
    if(next.done)return;
    const [canvas,preset]=next.value;
    waiting.delete(canvas);
    if(canvas.isConnected&&canvas.offsetWidth){
      const sample=canvas.classList.contains('liveStroke')?null:canvas.parentElement;
      try{
      const isLive=canvas.classList.contains('liveStroke');
      let image=isLive?undefined:cache.get(preset);
      if(!image&&wetPresets.some(w=>w.id===preset.id)){
        image=wetPreview(preset.id,width,height);cache.set(preset,image);
      }
      if(!image){
        const sample={...preset,size:Math.min(23,Math.max(2,preset.size)),color:[.15,.18,.26] as [number,number,number]};
        const builder=new CanonicalBuilder(sample,[371,552],0,{forceFadeGeometry:'adaptive-v1',studioInput:true,freehandStabilizationScale:1,strongFreehand:true,distanceCorrection:true});
        for(let i=0;i<=22;i++){
          const k=i/22;
          builder.accept({x:7+102*k,y:18+6*Math.sin(k*Math.PI*2),t:i*9,pressure:.18+Math.sin(k*Math.PI)*.76,pointerType:'pen'});
        }
        builder.finish();
        const base=preset.blend==='erase'?new Uint8ClampedArray(width*height*4):undefined;
        if(base)for(let i=0;i<base.length;i+=4)base.set([59,67,91,255],i);
        image=new ImageData(new Uint8ClampedArray(cpuReference(builder.record(),width,height,base)),width,height);
        cache.set(preset,image);
        if(cache.size>72)cache.delete(cache.keys().next().value!);
      }
      const context=canvas.getContext('2d');
      if(!context)throw Error('見本を表示できません。');
      context.putImageData(image,0,0);

      sample?.removeAttribute('data-preview-pending');
      sample?.removeAttribute('data-preview-error');
      }catch{
        // A broken preview must not stop the rest of the catalog queue.
        sample?.removeAttribute('data-preview-pending');
        sample?.setAttribute('data-preview-error','');
      }finally{observer.unobserve(canvas);}
    }
    if((deadline?.timeRemaining()??0)>5&&waiting.size)draw(deadline);
    else queue();
  };
  const presets=new WeakMap<HTMLCanvasElement,FoundationPreset>();
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const canvas=entry.target as HTMLCanvasElement,preset=presets.get(canvas);
      if(entry.isIntersecting && preset&&!canvas.parentElement?.hasAttribute('data-preview-error'))waiting.set(canvas,preset);
      else waiting.delete(canvas);
    }
    queue();
  });
  const browse=action('ブラシをグリッドで表示','grip');browse.id='brushGalleryOpen';
  browse.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8">'+[3,13].flatMap(x=>[3,13].map(y=>'<rect x="'+x+'" y="'+y+'" width="8" height="8" rx="1.6"/>')).join('')+'</svg>';
  const gridIcon=browse.innerHTML;
  browse.onclick=()=>{
    const top=[...catalog.querySelectorAll<HTMLElement>('[data-brush-id]')].find(node=>node.getBoundingClientRect().bottom>catalog.getBoundingClientRect().top);
    const grid=catalog.classList.toggle('asGrid');browse.ariaPressed=String(grid);
    browse.innerHTML=grid?'<svg viewBox="0 0 24 24" width="20"><path stroke="currentColor" stroke-width="2" d="M3 7h18M3 17h18"/></svg>':gridIcon;
    browse.title=browse.ariaLabel=grid?'縦列で表示':'格子で表示';
    top?.scrollIntoView({block:'start'});
    try{localStorage.setItem('illustro.brush.grid',String(grid));}catch{}
  };
  filters.append(browse);
  try{if(localStorage.getItem('illustro.brush.grid')==='true')browse.click();}catch{}
  const adjust=action('筆の詳細','tune');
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
  function render(brushes:readonly FoundationPreset[]){
    category.textContent=filter.value==='all'?'全体':filter.value.startsWith('cat:')?filter.value.slice(4):filter.value==='user'?'自作':'分類';
    category.title=category.textContent;

    details.label.textContent=brushes.find(b=>b.id===picker.value)?.name??'ブラシ';
    positions.set(last,catalog.scrollTop);
    const scroll=restoring?returnTop:positions.get(filter.value)??0;
    restoring=false;
    last=filter.value;if(last!=='tool')try{localStorage.setItem(groupKey,last);}catch{}
    for(const b of bar.querySelectorAll<HTMLButtonElement>('button'))b.ariaPressed=String(b.dataset.group===last);
    for(const b of filters.querySelectorAll<HTMLButtonElement>('[data-group]'))b.ariaPressed=String(b.dataset.group===filter.value);
    const focused=document.activeElement instanceof HTMLButtonElement&&catalog.contains(document.activeElement)
      ?document.activeElement.dataset.brushId:undefined;
    observer.disconnect();waiting.clear();
    const byId=new Map(brushes.map(brush=>[brush.id,brush]));
    catalog.replaceChildren(...[...picker.options].flatMap(option=>{
      const preset=byId.get(option.value);
      if(!preset||option.label.startsWith('選択中 · '))return [];
      const button=document.createElement('button');button.type='button';button.dataset.brushId=option.value;
      button.setAttribute('aria-pressed',String(picker.value===option.value));
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.setAttribute('aria-hidden','true');
      const sample=document.createElement('span');sample.className='brush-catalog-sample';
      const cached=cache.get(preset);
      presets.set(canvas,preset);
      // Keep cached and uncached previews on the same recoverable drawing path.
      sample.setAttribute('data-preview-pending','');
      if(cached){
        try{
          const context=canvas.getContext('2d');
          if(!context)throw Error('見本を表示できません。');
          context.putImageData(cached,0,0);sample.removeAttribute('data-preview-pending');
        }catch{sample.removeAttribute('data-preview-pending');sample.setAttribute('data-preview-error','');}
      }else preloadSample(canvas,preset.id,()=>sample.removeAttribute('data-preview-pending'),()=>{
        if(!canvas.isConnected && sample.contains(canvas))return;
        observer.observe(canvas);
      });
      sample.append(canvas);
      const label=document.createElement('span');label.textContent=preset.name;button.title=preset.name;
      const star=action(preset.name+'のお気に入り','star');star.className='presetStar';
      star.ariaPressed=String(isFavorite(preset.id));star.onclick=()=>toggle(preset.id);
      button.append(label,sample);
      button.title=preset.purpose;button.ariaLabel=preset.name+' '+preset.purpose;
      let timer=0,held=false;
      button.onpointerdown=e=>{
        const x=e.clientX,y=e.clientY;held=false;
        timer=window.setTimeout(()=>{
          if(!button.isConnected)return;
          held=true;
          const fav=action('お気に入り','star');fav.textContent=isFavorite(preset.id)?'★を外す':'★に追加';
          fav.onclick=()=>{closeMenu();toggle(preset.id);};
          const desc=document.createElement('strong');desc.textContent=preset.name+'　'+preset.purpose;
          if(picker.value===preset.id&&!wetPresets.some(w=>w.id===preset.id)){closeMenu();showMenu(menu,more);menu.prepend(desc,fav);}
          else{manage.append(...entries,...libraryTools);menu.replaceChildren(desc,fav);menu.hidden=false;}
        },530);
        button.onpointermove=m=>{if(Math.hypot(m.clientX-x,m.clientY-y)>7)clearTimeout(timer);};
      };
      button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>clearTimeout(timer);
      if(filter.value==='favorites'){
        star.style.touchAction='none';
        star.onpointerdown=e=>{
          star.setPointerCapture(e.pointerId);
          star.onpointerup=u=>{
            const target=document.elementFromPoint(u.clientX,u.clientY)?.closest('button');
            const dest=target?.classList.contains('presetStar')?target.previousElementSibling:target;
            const id=(dest as HTMLElement|null)?.dataset.brushId;
            if(id&&id!==preset.id){star.onclick=null;move(preset.id,id);}
          };
        };
      }
      button.onclick=()=>{
        if(held){held=false;return;}
        if(sample.hasAttribute('data-preview-error')){
          sample.removeAttribute('data-preview-error');sample.setAttribute('data-preview-pending','');
          waiting.set(canvas,preset);queue();
          if(picker.value===option.value)return;
        }
        if(picker.value===option.value){
          if(wetPresets.some(w=>w.id===option.value))adjust.click();else details.show(true);return;
        }
        picker.value=option.value;picker.dispatchEvent(new Event('change',{bubbles:true}));
      };
      return [button,star];
    }));
    queue();
    if(!catalog.children.length){
      const empty=document.createElement('span');empty.textContent='該当なし';catalog.append(empty);
    }
    catalog.scrollTop=scroll;
    if(focused)[...catalog.querySelectorAll('button')].find(button=>button.dataset.brushId===focused)?.focus({preventScroll:true});
  }
  function preview(p:FoundationPreset){onPreview(p);}
  return {render,details,preview,wetState};
}

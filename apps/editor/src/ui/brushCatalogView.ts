import {gallery,preloadSample} from './brushGallery';
import {CanonicalBuilder,cpuReference,type FoundationPreset} from '@illustro/brush-rt';
import {groups} from '../brushCatalog';
import {wetPreview,wetPresets} from '../wet/presets';
import {icon} from './icons';
import {installWorkspaceDetails} from './workspaceDetails';

const width=116,height=36;
export function installBrushCatalogView(picker:HTMLSelectElement,toggle:(id:string)=>void,isFavorite:(id:string)=>boolean,apply:(update:(p:FoundationPreset)=>void)=>boolean,move:(id:string,target:string)=>void,previous:()=>void){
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
  const create=action('新規作成','plus'),more=action('その他','more');
  opener.innerHTML=icon('tune');opener.title=opener.ariaLabel='ブラシ設定';
  const back=action('前のブラシ','history');back.onclick=previous;
  footer.append(back,opener,create,more);
  const manage=get('brushFavorite').closest('details')!;
  get('brushFavorite').hidden=true;
  const save=get('brushSave');
  save.title=save.ariaLabel='保存';save.innerHTML=icon('save');
  const options=action('その他','more');
  const tools=document.createElement('div');tools.className='presetMenu';tools.hidden=true;
  const message=get('brushLibraryStatus');message.textContent='';
  const status=get('brushModifiedStatus');status.className='draftMark';
  details.label.after(status,save,options);
  details.header.after(tools);
  const menu=document.createElement('div');menu.className='presetMenu';menu.hidden=true;
  const addCopy=action('現在のブラシから作成','plus');addCopy.append('現在のブラシから作成');
  addCopy.onclick=()=>get('brushDuplicate').click();
  const entries=[get('brushDuplicate'),get('brushRename'),get('brushExport'),get('brushReset'),get('brushDelete')];
  const showMenu=(host:HTMLElement,button:HTMLButtonElement)=>{
    const hide=!host.hidden&&button.ariaExpanded==='true';
    for(const item of [more,options,create])item.ariaExpanded='false';
    tools.hidden=menu.hidden=true;
    if(hide)return;
    host.replaceChildren(...(button===create?[addCopy,get('brushRecoverLast'),get('brushImport')]:entries));
    host.hidden=false;button.ariaExpanded='true';
    host.onclick=e=>{if((e.target as Element).closest('button')){host.hidden=true;button.ariaExpanded='false';}};
  };
  create.onclick=()=>showMenu(menu,create);more.onclick=()=>showMenu(menu,more);options.onclick=()=>showMenu(tools,options);
  manage.before(menu,footer,message);manage.hidden=true;
  new MutationObserver(()=>{
    const host=details.detail.hidden?basic:details.detail;
    if(message.parentElement!==host)host.append(message);
    menu.hidden=tools.hidden=true;
    for(const item of [more,options,create])item.ariaExpanded='false';
  }).observe(details.detail,{attributes:true,attributeFilter:['hidden']});
  for(const [value,title] of [['favorites','お気に入り'],['recent','最近']] as const){
    const b=action(title,value==='favorites'?'star':'history');b.dataset.group=value;
    b.onclick=()=>{
      const input=document.getElementById('brushSearch') as HTMLInputElement;
      input.value='';filter.value=value;filter.dispatchEvent(new Event('change',{bubbles:true}));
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
      (get('brushSearch') as HTMLInputElement).value='';
      filter.value=key;filter.dispatchEvent(new Event('change',{bubbles:true}));
      bar.scrollLeft=tab.offsetLeft-bar.offsetLeft-(bar.clientWidth-tab.offsetWidth)/2;
    };
    bar.append(tab);
  }
  try{filter.value=localStorage.getItem(groupKey)??'basic';}catch{filter.value='basic';}
  if(!filter.value)filter.value='basic';
  const toolOnly=new Option('使用中の道具','tool');toolOnly.hidden=true;filter.add(toolOnly);
  let last=filter.value;
  catalog.before(bar);
  if(search){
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

  let frame=0,current:FoundationPreset|undefined;
  let original:FoundationPreset|undefined,comparing=false;
  let trial:{x:number;y:number;t:number;pressure:number;pointerType:string}[]=[];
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
  studio.append(choices,taper,velocity);
  function reflectMode(p:FoundationPreset){
    const s=p.studio,page=details.detail.dataset.category;
    taper.hidden=page!=='2';velocity.hidden=page!=='1';
    choices.hidden=!s||s.mode==='ribbon'||page!=='3';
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
  const first=brushSettings[0];
  if(first){
    const advanced=first.querySelector<HTMLElement>('#brushEditorAdvanced')!;
    const sections=[...advanced.querySelectorAll<HTMLDetailsElement>(':scope > .brush-editor-section')];
    sections[1]?.querySelector('.brush-editor-section-body')?.prepend(get('force').closest('label')!);
    const texture=sections[3]?.querySelector<HTMLElement>('.brush-editor-section-body')!;
    const strength=get('brushTexture').closest('label');
    if(texture&&strength)texture.prepend(strength);
    const tabs=document.createElement('div');tabs.className='brushSections';tabs.ariaLabel='調整する項目';
    const names=['基本','筆圧','入り抜き','先端','質感','補正','散布','動き','ペン・指'];
    const pages=[first,...sections,...brushSettings.slice(1)];
    const choose=(at:number)=>{
      const sub=at>0&&at<=sections.length;
      first.hidden=at!==0&&!sub;first.open=true;
      first.classList.toggle('showSub',sub);
      advanced.hidden=!sub;
      for(const [idx,page] of pages.entries()){
        if(idx){page.hidden=idx!==at;page.open=idx===at;}
        tabs.children[idx]?.setAttribute('aria-pressed',String(at===idx));
      }
      settings.scrollTop=0;details.detail.dataset.category=String(at);
      if(details.detail.hidden===false&&current)preview(current);
    };
    for(const [idx,page] of pages.entries()){
      const b=document.createElement('button');b.type='button';b.textContent=names[idx]??page.querySelector('summary')!.textContent;
      b.title=page.querySelector('summary')!.textContent??'';b.onclick=()=>{choose(idx);tabs.scrollLeft=b.offsetLeft-tabs.offsetLeft-(tabs.clientWidth-b.clientWidth)/2;};tabs.append(b);
    }
    tools.after(tabs);choose(0);
    const live=document.createElement('canvas');live.className='liveStroke';live.width=width;live.height=height;
    live.ariaLabel='試し描き・ダブルタップで見本に戻す';tabs.after(live,studio);
    live.style.touchAction='none';
    const controls=document.createElement('div');controls.className='brushSections';
    const compare=document.createElement('button'),clear=document.createElement('button');
    compare.type=clear.type='button';compare.textContent='長押しで比較';clear.textContent='見本に戻す';
    compare.onpointerdown=e=>{compare.setPointerCapture(e.pointerId);comparing=true;if(current)preview(current);};
    compare.onlostpointercapture=()=>{comparing=false;if(current)preview(current);};
    clear.onclick=()=>{trial=[];if(current)preview(current);};
    controls.append(compare,clear);live.after(controls);
    live.ondblclick=()=>{trial=[];if(current)preview(current);};
    const addPoint=(e:PointerEvent)=>{
      const rect=live.getBoundingClientRect();
      if(trial.length>=360)return;
      trial.push({x:(e.clientX-rect.left)*width/rect.width,y:(e.clientY-rect.top)*height/rect.height,t:e.timeStamp,pressure:e.pointerType==='pen'?e.pressure:.76,pointerType:'pen'});
      if(current)preview(current);
    };
    live.onpointerdown=e=>{
      if(details.detail.dataset.category!=='3'){
        trial=[];live.setPointerCapture(e.pointerId);addPoint(e);
        live.onpointermove=move=>{if(live.hasPointerCapture(move.pointerId))addPoint(move);};
        return;
      }
      const angle=get('brushTipAngle') as HTMLInputElement,aspect=get('brushTipAspect') as HTMLInputElement;
      if(angle.disabled||aspect.disabled)return;
      const x=e.clientX,y=e.clientY,a=angle.valueAsNumber,r=aspect.valueAsNumber;
      live.setPointerCapture(e.pointerId);
      live.onpointermove=move=>{
        if(!live.hasPointerCapture(move.pointerId))return;
        const values=[a+(move.clientX-x)*1.5,r-(move.clientY-y)];
        for(const [i,input] of [angle,aspect].entries()){
          input.value=String(values[i]);input.dispatchEvent(new Event('input',{bubbles:true}));
        }
      };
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
    if(canvas.isConnected){
      const sample=canvas.classList.contains('liveStroke')?null:canvas.parentElement;
      try{
      const isLive=canvas.classList.contains('liveStroke');
      let image=isLive?undefined:cache.get(preset);
      if(!image&&wetPresets.some(w=>w.id===preset.id)){
        image=wetPreview(preset.id,width,height);cache.set(preset,image);
      }
      if(!image){
        const live=canvas.classList.contains('liveStroke');
        const tip=live&&details.detail.dataset.category==='3';
        const sample={...preset,...((tip&&preset.forceFade)?{forceFade:{...preset.forceFade,enabled:false}}:{}),size:tip?Math.min(28,preset.limits.size[1]):Math.min(23,Math.max(2,preset.size)),color:[.15,.18,.26] as [number,number,number]};
        const builder=new CanonicalBuilder(sample,[371,552],0,{forceFadeGeometry:'adaptive-v1',studioInput:true,freehandStabilizationScale:1,strongFreehand:true,distanceCorrection:true});
        if(live&&!tip&&trial.length){for(const pt of trial)builder.accept(pt);}
        else for(let i=0;i<=(tip?4:22);i++){
          const k=i/22;
          builder.accept({x:tip?57+i*.5:7+102*k,y:tip?18:18+6*Math.sin(k*Math.PI*2),t:i*9,
            pressure:tip?1:.18+Math.sin(k*Math.PI)*.76,pointerType:'pen'});
        }
        builder.finish();
        const base=preset.blend==='erase'?new Uint8ClampedArray(width*height*4):undefined;
        if(base)for(let i=0;i<base.length;i+=4)base.set([59,67,91,255],i);
        image=new ImageData(new Uint8ClampedArray(cpuReference(builder.record(),width,height,base)),width,height);
        if(!live)cache.set(preset,image);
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
  let library:readonly FoundationPreset[]=[];
  const openGallery=gallery(id=>{
    if(!Array.from(picker.options).some(o=>o.value===id))picker.add(new Option(library.find(p=>p.id===id)?.name??id,id));
    picker.value=id;picker.dispatchEvent(new Event('change',{bubbles:true}));
  },isFavorite,toggle,(canvas,p)=>preloadSample(canvas,p.id,()=>{},()=>{
    canvas.width=width;canvas.height=height;presets.set(canvas,p);observer.observe(canvas);
  }));
  const browse=action('ブラシをグリッドで表示','grip');browse.id='brushGalleryOpen';
  browse.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8">'+[3,13].flatMap(x=>[3,13].map(y=>'<rect x="'+x+'" y="'+y+'" width="8" height="8" rx="1.6"/>')).join('')+'</svg>';
  browse.onclick=()=>openGallery(library,picker.value);
  filters.prepend(browse);
  const controls=document.createElement('div');controls.className='wetQuick';controls.hidden=true;
  catalog.before(controls);
  const sliders=[['太さ',256,'px'],['強さ',100,'%']].map(([title,max,unit],index)=>{
    const label=document.createElement('label'),input=document.createElement('input'),value=document.createElement('output');
    input.type='range';input.min='1';input.max=String(max);input.ariaLabel=String(title);
    input.oninput=()=>{value.textContent=input.value+unit;};
    input.onchange=()=>picker.dispatchEvent(new CustomEvent('wet-adjust',{detail:[index,input.valueAsNumber]}));
    label.append(String(title),input,value);controls.append(label);
    return (n:number)=>{input.value=String(Math.round(n));value.textContent=input.value+unit;};
  });
  const adjust=action('筆の詳細','tune');adjust.onclick=()=>picker.dispatchEvent(new Event('wet-edit'));controls.append(adjust);
  function wetState(id:string,size:number,strength:number,paint:boolean){
    // Paint brushes already have the main drawing controls. Only the
    // independent mixing tools replace that bar with their own actions.
    const independent=!!id&&!paint;
    controls.hidden=!independent;footer.hidden=independent;
    if(paint){
      if(adjust.parentElement!==footer)footer.replaceChildren(back,adjust);
      menu.hidden=true;
    }else if(adjust.parentElement!==controls){
      controls.append(adjust);footer.replaceChildren(back,opener,create,more);
    }
    if(independent){sliders[0]!(size);sliders[1]!(strength);}
  }
  function render(brushes:readonly FoundationPreset[]){
    library=brushes;
    details.label.textContent=brushes.find(b=>b.id===picker.value)?.name??'ブラシ';
    positions.set(last,catalog.scrollTop);
    const scroll=positions.get(filter.value)??0;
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
        waiting.set(canvas,preset);queue();
      });
      sample.append(canvas);
      const label=document.createElement('span');label.textContent=preset.name;button.title=preset.name;
      const star=action(preset.name+'のお気に入り','star');star.className='presetStar';
      star.ariaPressed=String(isFavorite(preset.id));star.onclick=()=>toggle(preset.id);
      button.append(label,sample);
      button.title=preset.purpose;
      let timer=0,held=false;
      button.onpointerdown=e=>{
        const x=e.clientX,y=e.clientY;held=false;
        timer=window.setTimeout(()=>{
          if(!button.isConnected)return;
          held=true;
          if(wetPresets.some(w=>w.id===preset.id)){toggle(preset.id);return;}
          picker.value=option.value;picker.dispatchEvent(new Event('change',{bubbles:true}));
          const fav=action('お気に入り','star');fav.onclick=()=>{menu.hidden=true;toggle(preset.id);};
          showMenu(menu,more);menu.hidden=false;menu.prepend(fav);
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
  function preview(p:FoundationPreset){
    if(current?.id!==p.id){original=structuredClone(p);trial=[];taper.selectedIndex=0;}
    current=p;reflectMode(p);
    const texture=get('brushTexture').closest('.brush-editor-section-body');
    texture?.classList.toggle('textureOff',p.texture.paper.strength===0);
    if(details.detail.hidden||frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      const canvas=details.detail.querySelector<HTMLCanvasElement>('.liveStroke');
      if(!current||!canvas||details.detail.hidden)return;
      waiting.set(canvas,{...(comparing&&original?original:current)});queue();
    });
  }
  new MutationObserver(()=>{if(current)preview(current);}).observe(details.detail,{attributes:true,attributeFilter:['hidden']});
  return {render,details,preview,wetState};
}

import {CanonicalBuilder,cpuReference,type FoundationPreset} from '@illustro/brush-rt';
import {icon} from './icons';
import {installWorkspaceDetails} from './workspaceDetails';

const width=116,height=36;
export function installBrushCatalogView(picker:HTMLSelectElement,toggle:(id:string)=>void,isFavorite:(id:string)=>boolean){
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
  footer.append(opener,create,more);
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
  for(const [value,title] of [['all','すべて'],['favorites','お気に入り'],['recent','最近']] as const){
    const b=action(title,value==='all'?'grip':value==='favorites'?'star':'history');b.dataset.group=value;
    b.onclick=()=>{
      const input=document.getElementById('brushSearch') as HTMLInputElement;
      input.value='';filter.value=value;filter.dispatchEvent(new Event('change',{bubbles:true}));
      catalog.scrollTop=0;
    };
    filters.append(b);
  }
  if(search){
    search.open=false;
    const find=document.createElement('button');find.type='button';find.innerHTML=icon('search');find.ariaLabel=find.title='検索・絞り込み';
    find.onclick=()=>{search.open=!search.open;if(search.open)document.getElementById('brushSearch')?.focus({preventScroll:true});};
    search.addEventListener('toggle',()=>find.ariaExpanded=String(search.open));
    filters.append(find);catalog.before(filters,search);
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
    live.ariaLabel='設定後の筆跡';tabs.after(live);
    live.onpointerdown=e=>{
      if(details.detail.dataset.category!=='3')return;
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
      let image=cache.get(preset);
      if(!image){
        const live=canvas.classList.contains('liveStroke');
        const tip=live&&details.detail.dataset.category==='3';
        const sample={...preset,...((tip&&preset.forceFade)?{forceFade:{...preset.forceFade,enabled:false}}:{}),size:tip?Math.min(28,preset.limits.size[1]):Math.min(23,Math.max(2,preset.size)),color:[.15,.18,.26] as [number,number,number]};
        const builder=new CanonicalBuilder(sample,[371,552],0,{forceFadeGeometry:'adaptive-v1'});
        for(let i=0;i<=(tip?4:22);i++){
          const k=i/22;
          builder.accept({x:tip?57+i*.5:7+102*k,y:tip?18:18+6*Math.sin(k*Math.PI*2),t:i*9,
            pressure:tip?1:.18+Math.sin(k*Math.PI)*.76,pointerType:'pen'});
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
  function render(brushes:readonly FoundationPreset[]){
    details.label.textContent=brushes.find(b=>b.id===picker.value)?.name??'ブラシ';
    const scroll=catalog.scrollTop;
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
      }else if(picker.value===option.value||preset.id.startsWith('foundation-')||preset.id.startsWith('illustro-'))waiting.set(canvas,preset);
      else observer.observe(canvas);
      sample.append(canvas);
      const label=document.createElement('span');label.textContent=preset.name;button.title=preset.name;
      const star=action(preset.name+'のお気に入り','star');star.className='presetStar';
      star.ariaPressed=String(isFavorite(preset.id));star.onclick=()=>toggle(preset.id);
      button.append(label,sample);
      button.onclick=()=>{
        if(sample.hasAttribute('data-preview-error')){
          sample.removeAttribute('data-preview-error');sample.setAttribute('data-preview-pending','');
          waiting.set(canvas,preset);queue();
          if(picker.value===option.value)return;
        }
        if(picker.value===option.value){details.show(true);return;}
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
    current=p;
    const texture=get('brushTexture').closest('.brush-editor-section-body');
    texture?.classList.toggle('textureOff',p.texture.paper.strength===0);
    if(details.detail.hidden||frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      const canvas=details.detail.querySelector<HTMLCanvasElement>('.liveStroke');
      if(!current||!canvas||details.detail.hidden)return;
      waiting.set(canvas,{...current});queue();
    });
  }
  new MutationObserver(()=>{if(current)preview(current);}).observe(details.detail,{attributes:true,attributeFilter:['hidden']});
  return {render,details,preview};
}

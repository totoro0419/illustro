import {CanonicalBuilder,cpuReference,type FoundationPreset} from '@illustro/brush-rt';
import {wetPresets,wetPreview} from '../wet/presets';
import {preloadSample} from './brushGallery';
import {icon} from './icons';
import {listLayout} from './listMotion';
import {motion,playMotion,cancelMotion} from './motion';
import type {installBrushReorder} from './brushReorder';

const width=116,height=36;
function renderPreview(preset:FoundationPreset){
  if(wetPresets.some(w=>w.id===preset.id))return wetPreview(preset.id,width,height);
  const sample={...preset,size:Math.min(23,Math.max(2,preset.size)),color:[.15,.18,.26] as [number,number,number]};
  const builder=new CanonicalBuilder(sample,[371,552],0,{forceFadeGeometry:'adaptive-v1',studioInput:true,freehandStabilizationScale:1,strongFreehand:true,distanceCorrection:true,stabilizationGeometry:'freehand-v2'});
  for(let i=0;i<=22;i++){
    const k=i/22;
    builder.accept({x:7+102*k,y:18+6*Math.sin(k*Math.PI*2),t:i*9,pressure:.18+Math.sin(k*Math.PI)*.76,pointerType:'pen'});
  }
  builder.finish();
  const base=preset.blend==='erase'?new Uint8ClampedArray(width*height*4):undefined;
  if(base)for(let i=0;i<base.length;i+=4)base.set([59,67,91,255],i);
  return new ImageData(new Uint8ClampedArray(cpuReference(builder.record(),width,height,base)),width,height);
}

// The sheet is already preloaded. Allocate a drawing context only near the viewport.
// Custom brushes and missing sheet entries are rendered in idle time.
export function previewQueue(catalog:HTMLElement){
  const waiting=new Map<HTMLCanvasElement,FoundationPreset>();
  const presets=new WeakMap<HTMLCanvasElement,FoundationPreset>();
  let idle=0;
  function enqueue(){
    if(idle||!waiting.size)return;
    idle=window.requestIdleCallback?window.requestIdleCallback(draw,{timeout:200}):window.setTimeout(()=>draw(),16);
  }
  function draw(deadline?:IdleDeadline){
    idle=0;
    for(const [canvas,preset] of waiting){
      waiting.delete(canvas);
      if(!canvas.isConnected||!canvas.offsetWidth)continue;
      const sample=canvas.parentElement!;
      try{
        const context=canvas.getContext('2d');
        if(!context)throw Error('見本を表示できません。');
        context.putImageData(renderPreview(preset),0,0);
        sample.removeAttribute('data-preview-error');
      }catch{sample.setAttribute('data-preview-error','');}
      sample.removeAttribute('data-preview-pending');
      observer.unobserve(canvas);
      if((deadline?.timeRemaining()??0)<=5)break;
    }
    enqueue();
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const canvas=entry.target as HTMLCanvasElement,preset=presets.get(canvas),sample=canvas.parentElement;
      if(!entry.isIntersecting||!preset||!sample||!canvas.isConnected){waiting.delete(canvas);continue;}
      if(!sample.hasAttribute('data-preview-pending'))continue;
      preloadSample(canvas,preset.id,()=>{
        sample.removeAttribute('data-preview-pending');observer.unobserve(canvas);
      },()=>{
        if(canvas.isConnected){waiting.set(canvas,preset);enqueue();}
      });
    }
  },{root:catalog,rootMargin:'104px 0px'});
  return {
    watch(canvas:HTMLCanvasElement,preset:FoundationPreset){
      if(!canvas.parentElement?.hasAttribute('data-preview-pending'))return;
      presets.set(canvas,preset);observer.observe(canvas);
    },
    clear(){observer.disconnect();waiting.clear();}
  };
}

type Actions={
  isFavorite:(id:string)=>boolean;
  toggle:(id:string)=>void;
  reorder:ReturnType<typeof installBrushReorder>;
  showAll:()=>void;
  saveCustom:()=>void;
  manage:(preset:FoundationPreset)=>void;
  edit:(id:string)=>void;
};

export function installBrushRows(catalog:HTMLElement,picker:HTMLSelectElement,actions:Actions){
  const previews=previewQueue(catalog);
  let favorites=false;
  function createRow(preset:FoundationPreset,isUser:boolean){
    const {id,name}=preset;
    const button=document.createElement('button');button.type='button';button.dataset.brushId=id;
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.ariaHidden='true';
    const sample=document.createElement('span');sample.className='brush-catalog-sample';sample.dataset.previewPending='';
    sample.append(canvas);
    const label=document.createElement('span');label.textContent=name;
    button.append(label,sample);button.title=preset.purpose;button.ariaLabel=name+' '+preset.purpose;
    const star=document.createElement('button');star.type='button';star.className='presetStar';
    star.innerHTML=icon('star');star.title=star.ariaLabel=name+'のお気に入り';
    const holdTime=530;
    let timer=0,held=false;
    const clearHold=()=>{
      clearTimeout(timer);cancelMotion(sample,'hold');
    };
    button.onpointerdown=e=>{
      if(e.button!==0||!e.isPrimary)return;
      const x=e.clientX,y=e.clientY;held=false;
      clearHold();
      // No visible meter on a quick tap. The same timer governs both the
      // delay and the action. The preview is never replaced by a progress UI.
      playMotion(sample,'hold',[{transform:'scaleX(0)',opacity:.75},{transform:'scaleX(1)',opacity:1}],
        {duration:holdTime-130,delay:130,easing:'linear',pseudoElement:'::before'});
      timer=window.setTimeout(()=>{
        clearHold();
        if(!button.isConnected)return;
        held=true;actions.manage(preset);
      },holdTime);
      button.onpointermove=m=>{if(Math.hypot(m.clientX-x,m.clientY-y)>7)clearHold();};
    };
    button.onpointerup=button.onpointercancel=button.onpointerleave=button.onlostpointercapture=clearHold;
    button.onclick=e=>{
      if(held&&e.detail){held=false;return;}
      if(sample.hasAttribute('data-preview-error')){
        sample.removeAttribute('data-preview-error');sample.dataset.previewPending='';
        previews.watch(canvas,preset);
        if(picker.value===id)return;
      }
      if(picker.value===id){actions.edit(id);return;}
      picker.value=id;picker.dispatchEvent(new Event('change',{bubbles:true}));
    };
    actions.reorder.bind(star,id,()=>actions.toggle(id));
    button.onkeydown=e=>{
      if(e.key!=='ContextMenu'&&!(e.shiftKey&&e.key==='F10'))return;
      e.preventDefault();actions.manage(preset);
    };
    const text=name+(isUser?' · 自作':'');
    const option=new Option(text,id);
    return {button,star,canvas,option,text};
  }
  // Immutable catalog entries also key the previews. A replacement with the same ID
  // (rename, custom preset update, another work's version) must invalidate the row.
  const rows=new WeakMap<FoundationPreset,ReturnType<typeof createRow>>();
  let visible:readonly FoundationPreset[]=[],outside:FoundationPreset|undefined;
  let group='',headings=false;
  const empty=document.createElement('span');empty.className='catalogEmpty';
  return (matches:readonly FoundationPreset[],active:FoundationPreset|undefined,section:string,query:string,isUser:(id:string)=>boolean,categoryOf?:(p:FoundationPreset)=>string)=>{
    const reordered=headings!==!!categoryOf||group!==section||visible.length!==matches.length||matches.some((p,i)=>p!==visible[i]);
    const reflow=reordered&&section===group&&!actions.reorder.committing()?listLayout(catalog):undefined;
    const extra=active&&!matches.includes(active)?active:undefined;
    const nodes:HTMLElement[]=[],options:HTMLOptionElement[]=[];
    const updateOptions=reordered||outside!==extra;
    if(updateOptions&&extra)options.push(new Option('選択中 · '+extra.name,extra.id));
    favorites=section==='favorites';
    if(reordered){actions.reorder.cancel();previews.clear();}
    let previous='';
    for(const preset of matches){
      if(reordered&&categoryOf){
        const name=categoryOf(preset);
        if(name!==previous){
          const title=document.createElement('strong');title.className='brush-heading';title.textContent=title.dataset.category=name;
          nodes.push(title);previous=name;
        }
      }
      let row=rows.get(preset);
      if(!row){row=createRow(preset,isUser(preset.id));rows.set(preset,row);}
      const {button,star,canvas,option,text}=row;
      const selected=preset===active,favorite=actions.isFavorite(preset.id);
      if(button.ariaPressed!==String(selected))button.ariaPressed=String(selected);
      if(star.ariaPressed!==String(favorite)){
        const glyph=star.querySelector('svg');
        if(glyph&&star.ariaPressed!==null){
          for(const animation of glyph.getAnimations())if(animation.id==='brush-star')animation.cancel();
          if(star.isConnected&&catalog.checkVisibility())
            playMotion(glyph,'brush-star',favorite
              ?[{transform:'scale(.72) rotate(-14deg)'},{transform:'scale(1.18) rotate(5deg)',offset:.5},{transform:'none'}]
              :[{transform:'scale(1)'},{transform:'scale(.75)',offset:.4},{transform:'none'}],
              {id:'brush-star',duration:motion.travel,easing:'ease-out'});
        }
        star.ariaPressed=String(favorite);option.text=(favorite?'★ ':'')+text;
      }
      if(updateOptions)options.push(option);
      if(reordered){
        nodes.push(button,star);previews.watch(canvas,preset);
        star.title=preset.name+'のお気に入り'+(favorites?'（ドラッグまたは上下キーで並べ替え）':'');
        if(favorites)star.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown');
        else star.removeAttribute('aria-keyshortcuts');
      }
    }
    if(updateOptions)picker.replaceChildren(...options);
    if(active&&picker.value!==active.id)picker.value=active.id;
    if(!matches.length){
      const custom=!query&&section==='user',canSave=custom&&active&&!wetPresets.some(w=>w.id===active.id);
      empty.textContent=query?'該当するブラシがありません':favorites?'筆の横の星でお気に入りに追加':section==='recent'?'使ったブラシがここに並びます':custom?(canSave?'今の筆を自作ブラシにできます':'一覧でペンを選び、ブラシ設定から自作に保存できます'):'該当するブラシがありません';
      const action=document.createElement('button');action.type='button';
      action.textContent=canSave?'自作に保存':'一覧へ';action.onclick=canSave?actions.saveCustom:actions.showAll;
      empty.append(action);
      nodes.push(empty);
    }
    if(reordered){
      const focus=document.activeElement;
      const removedStar=focus instanceof HTMLButtonElement&&focus.classList.contains('presetStar')&&catalog.contains(focus)
        ?[...catalog.children].indexOf(focus):-1;
      catalog.classList.toggle('favoriteList',favorites);
      catalog.replaceChildren(...nodes);
      if(focus instanceof HTMLButtonElement&&catalog.contains(focus))focus.focus({preventScroll:true});
      else if(removedStar>=0){
        const next=catalog.children.item(Math.min(removedStar,nodes.length-1));
        const target=next instanceof HTMLButtonElement?next:empty.querySelector('button');
        target?.focus({preventScroll:true});
      }
    }
    reflow?.();
    headings=!!categoryOf;group=section;visible=matches;outside=extra;
  };
}

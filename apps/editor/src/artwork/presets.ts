import {validateArtworkGuides,validateEditableArtwork,type ArtworkGuide,type ArtPoint,type EditablePath} from '@illustro/core';
import {addAsset,getAsset,listAssets} from '../assets/library';
import type {BrushSurface} from '../brushSurface';
import {normalizeGuideSettings,type GuideSettings} from '../strokeGuide';
import {appPrompt} from '../ui/appDialogs';
import {hasDraftPreview} from '../ui/editSession';
import {icon} from '../ui/icons';
import {presetSample,type Preset} from './presetSample';
import {runArtwork} from './run';
import {button,labelledField,numberField,selectField,type ArtworkActions} from './tools';

const guideMime='application/x-illustro-guide-set+json',shapeMime='application/x-illustro-shape+json';
const legacyKey='illustro.ruler-presets.v1';
function parsePreset(input:unknown):Preset{
  const value=input as Partial<Preset>|null;
  if(!value||!Number.isFinite(value.width)||!Number.isFinite(value.height)||value.width!<=0||value.height!<=0)
    throw Error('プリセットの元サイズを読み込めません。');
  const size={width:value.width!,height:value.height!};
  if(value.kind==='guides')return {...size,kind:'guides',guides:validateArtworkGuides(value.guides)};
  if(value.kind==='shape'){
    const path=validateEditableArtwork(value.path);
    if(path?.kind==='path')return {...size,kind:'shape',path};
  }
  throw Error('このプリセットを読み込めません。');
}
function place(preset:Preset,sx:number,sy:number,x:number,y:number):Preset{
  const position=(p:{x:number;y:number})=>({x:p.x*sx+x,y:p.y*sy+y});
  const minScale=Math.min(sx,sy);
  if(preset.kind==='guides'){
    const guides=preset.guides.map(guide=>{
      const rad=guide.angle*Math.PI/180;
      return {...guide,id:crypto.randomUUID(),origin:position(guide.origin),vanishing:guide.vanishing.map(position),
        angle:Math.atan2(Math.sin(rad)*sy,Math.cos(rad)*sx)*180/Math.PI,
        kind:guide.kind==='circle'&&sx!==sy?'ellipse':guide.kind,
        rx:Math.max(1,guide.rx*sx),ry:Math.max(1,(guide.kind==='circle'?guide.rx:guide.ry)*sy),
        spacing:Math.max(1,guide.spacing*minScale),range:guide.range*minScale};
    });
    return {...preset,guides:validateArtworkGuides(guides)};
  }
  const point=(p:ArtPoint):ArtPoint=>({
    ...p,...position(p),
    ...(p.inX===undefined||p.inY===undefined?{}:{inX:p.inX*sx+x,inY:p.inY*sy+y}),
    ...(p.outX===undefined||p.outY===undefined?{}:{outX:p.outX*sx+x,outY:p.outY*sy+y})
  });
  const path=validateEditableArtwork({...preset.path,width:preset.path.width*minScale,points:preset.path.points.map(point)}) as EditablePath;
  return {...preset,path};
}

async function readPreset(id:string){
  const asset=await getAsset(id);
  if(!asset||asset.deleted)throw Error('指定したプリセットが素材庫にありません。');
  return parsePreset(JSON.parse(await asset.data.text()));
}
function savePreset(name:string,data:Preset){
  return addAsset({kind:'shape',name,data:new Blob([JSON.stringify(data)],{type:data.kind==='guides'?guideMime:shapeMime})});
}

export function installArtworkPresets(host:HTMLElement,api:ArtworkActions,store:{
  read:()=>readonly ArtworkGuide[];save:(values:readonly ArtworkGuide[],label:string)=>Promise<void>;
},useGuide:(guide:ArtworkGuide)=>Promise<void>,placeShape:(path:EditablePath,name:string)=>boolean,openManager:()=>void){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';panel.dataset.studioPanel='presets';
  const title=document.createElement('summary');title.textContent='定規・図形のプリセット';
  const controls=document.createElement('div');controls.className='c06-clipboard-grid';
  const guides=document.createElement('fieldset');const legend=document.createElement('legend');legend.textContent='登録する定規';
  const output=document.createElement('output');output.setAttribute('role','status');
  const name=document.createElement('input');name.maxLength=100;labelledField(controls,'プリセットの名前',name);
  const saved=selectField(controls,'素材庫のプリセット',[] as [string,string][]);
  const placement=selectField(controls,'配置サイズ',[['original','元の座標と大きさ'],['relative','この作品の縦横に合わせる']] as const);
  const x=numberField(controls,'横の移動（px）',0,-100000,100000,.1);
  const y=numberField(controls,'縦の移動（px）',0,-100000,100000,.1);
  const use=new Set<string>();
  let preview:{value:Preset;drawing:BrushSurface;base:readonly ArtworkGuide[];name:string}|null=null,serial=0;
  let old:Record<string,Partial<GuideSettings>>={};
  try{old=JSON.parse(localStorage.getItem(legacyKey)??'{}')??{};}catch{}
  function stop(){
    serial++;
    if(preview?.value.kind==='guides')preview.drawing.previewArtworkGuides(null);
    else preview?.drawing.showArtworkPreview(null);
    preview=null;
  }
  async function refresh(){
    const assets=(await listAssets()).filter(asset=>!asset.hidden&&(asset.mime===guideMime||asset.mime===shapeMime));
    const before=saved.value;
    saved.replaceChildren(...assets.map(asset=>new Option(asset.name,asset.id)),...Object.keys(old).map(item=>new Option(item+'（旧定規）','old:'+item)));
    if([...saved.options].some(option=>option.value===before))saved.value=before;
    guides.replaceChildren(legend);
    for(const guide of store.read()){
      const input=document.createElement('input');input.type='checkbox';input.checked=use.has(guide.id);
      input.onchange=()=>{if(input.checked)use.add(guide.id);else use.delete(guide.id);};
      labelledField(guides,guide.name,input);
    }
  }
  async function register(kind:Preset['kind']){
    const ctx=api.context(),label=name.value.trim();
    if(!ctx||!label)throw Error('作品を開き、プリセット名を入力してください。');
    const size={width:ctx.width,height:ctx.height};
    const selected=ctx.selected.content;
    const values=store.read().filter(guide=>use.has(guide.id));
    if(kind==='guides'&&!values.length)throw Error('登録する定規を選んでください。');
    if(kind==='shape'&&selected?.kind!=='path')throw Error('登録する図形レイヤーを選んでください。');
    const asset=await savePreset(label,kind==='guides'?{...size,kind,guides:values}:{...size,kind,path:selected as EditablePath});
    await refresh();saved.value=asset.id;output.textContent='素材庫に登録しました。';
  }
  async function show(){
    stop();const request=serial;
    const ctx=api.context(),label=saved.selectedOptions[0]?.text;
    if(!ctx||!label)throw Error('作品を開き、読み込むプリセットを選んでください。');
    let value:Preset;
    if(saved.value.startsWith('old:')){
      const legacy=normalizeGuideSettings(old[saved.value.slice(4)]??{});
      value={kind:'guides',width:ctx.width,height:ctx.height,guides:[{
        id:crypto.randomUUID(),name:saved.value.slice(4).slice(0,80),kind:legacy.kind??'straight',
        origin:{x:legacy.x??0,y:legacy.y??0},vanishing:[{x:0,y:0},{x:0,y:0}],activeAxis:0,
        angle:legacy.angle,rx:legacy.rx??120,ry:legacy.ry??72,spacing:legacy.step??32,strength:legacy.strength,
        range:0,enabled:legacy.enabled,locked:false,applyEraser:legacy.applyEraser
      }]};
    }else value=await readPreset(saved.value);
    const relative=placement.value==='relative';
    const candidate=place(value,relative?ctx.width/value.width:1,relative?ctx.height/value.height:1,x.valueAsNumber,y.valueAsNumber);
    const base=store.read();
    if(request!==serial||api.context()?.drawing!==ctx.drawing)return;
    if(candidate.kind==='guides')ctx.drawing.previewArtworkGuides(validateArtworkGuides([...base,...candidate.guides]));
    else{
      const scale=Math.min(1,640/Math.max(ctx.width,ctx.height));
      const outputWidth=Math.max(1,Math.round(ctx.width*scale)),outputHeight=Math.max(1,Math.round(ctx.height*scale));
      const pixels=await runArtwork({content:candidate.path,width:ctx.width,height:ctx.height,outputWidth,outputHeight});
      if(request!==serial||api.context()?.drawing!==ctx.drawing)return;
      ctx.drawing.showArtworkPreview(new ImageData(pixels,outputWidth,outputHeight));
    }
    preview={value:candidate,drawing:ctx.drawing,base,name:label};
    output.textContent=`元の作品 ${value.width} × ${value.height} px。キャンバスで位置を確認して確定できます。`;
  }
  controls.addEventListener('change',stop);
  panel.ontoggle=()=>{if(panel.open)void refresh().catch(error=>{output.textContent=String(error);});else stop();};
  panel.append(title,controls,guides,
    button('定規セットを登録',()=>register('guides'),output),
    button('選んだ図形を登録',()=>register('shape'),output),
    button('配置をプレビュー',show,output),
    button('配置を確定',async()=>{
      const draft=preview;
      if(!draft||api.context()?.drawing!==draft.drawing)throw Error('配置をプレビューしてください。');
      if(draft.value.kind==='guides'){
        if(store.read()!==draft.base)throw Error('定規が変更されました。もう一度プレビューしてください。');
        await store.save([...draft.base,...draft.value.guides],'定規セットを配置');
      }else await api.save(draft.value.path,draft.name);
      stop();await refresh();output.textContent='作品に配置しました。';
    },output),
    button('取消',stop,output),output
  );
  host.append(panel);
  // Keep precise placement and multi-ruler sets in the existing manager. A single
  // ruler can use exactly the same transaction as a built-in ruler.
  function mount(kind:Preset['kind']){
    const ruler=kind==='guides',noun=ruler?'定規':'図形';
    const tool=host.querySelector<HTMLDetailsElement>(ruler?'[data-tool-panel=rulers]':'[data-tool-panel=shapes]')!;
    const parent=ruler?tool:tool.querySelector<HTMLElement>('.shape-basic')!;
    const status=document.createElement('output');status.setAttribute('role','status');
    const strip=document.createElement('div');strip.className='art-stamps';strip.hidden=true;
    strip.role='group';strip.ariaLabel='保存した'+noun;
    const row=document.createElement('div');row.className='art-preset-tools';
    const save=button('この'+noun+'を保存',async()=>{
      const ctx=api.context(),base=store.read(),active=base.findLast(g=>g.enabled),path=ctx?.selected.content;
      if(!ctx||hasDraftPreview())throw Error('変更を適用してから保存してください。');
      const label=(await appPrompt(noun+'の名前',ruler?active?.name:ctx.selected.name,{required:true,maxLength:ruler?80:100}))?.trim();
      if(!label)return;
      const current=api.context();
      if(current?.drawing!==ctx.drawing||current.documentKey!==ctx.documentKey||
        (ruler?base!==store.read():ctx.selected.id!==current.selected.id||current.selected.content!==path))
        throw Error('保存する'+noun+'を選び直してください。');
      const size={width:ctx.width,height:ctx.height};
      if(ruler&&active)await savePreset(label,{...size,kind:'guides',guides:[{...active,name:label}]});
      else if(!ruler&&path?.kind==='path')await savePreset(label,{...size,kind:'shape',path});
      else throw Error('保存する'+noun+'を選んでください。');
      await populate();strip.scrollTop=0;status.textContent='「'+label+'」を保存しました。';
    },status);
    function open(){
      if(hasDraftPreview())throw Error('変更を適用または破棄してください。');
      openManager();
    }
    const more=button('',open,status);
    more.title=more.ariaLabel='定規セットの登録・図形や定規の配置';more.innerHTML=icon('more');
    row.append(save,more,status);parent.append(strip,row);
    function sync(){
      if(!tool.open)return;
      const available=ruler?store.read().some(g=>g.enabled):api.context()?.selected.content?.kind==='path';
      save.hidden=!available||hasDraftPreview();
      row.hidden=save.hidden&&strip.hidden&&!Object.keys(old).length;
    }
    let request=0;
    async function use(id:string,label:string){
      const ctx=api.context(),base=store.read(),ticket=++request;
      if(!ctx)return;
      const value=await readPreset(id);
      if(!tool.open||ticket!==request||api.context()?.drawing!==ctx.drawing||store.read()!==base)return;
      if(hasDraftPreview())throw Error('変更を適用または破棄してください。');
      if(value.kind==='shape'&&!ruler){
        const placed=place(value,ctx.width/value.width,ctx.height/value.height,0,0);
        if(placed.kind==='shape'&&placeShape(placed.path,label)){status.textContent='';return;}
      }
      if(value.kind==='guides'&&value.guides.length===1){
        const placed=place(value,ctx.width/value.width,ctx.height/value.height,0,0);
        if(placed.kind==='guides')await useGuide({...placed.guides[0]!,id:value.guides[0]!.id});
        status.textContent='';return;
      }
      open();
      if(!panel.open)return;
      try{
        await refresh();
        if(!panel.open||api.context()?.drawing!==ctx.drawing)return;
        saved.value=id;placement.value='relative';x.value=y.value='0';
        await show();
      }catch(error){output.textContent=error instanceof Error?error.message:String(error);}
    }
    const visible=new IntersectionObserver(entries=>{
      for(const entry of entries)if(entry.isIntersecting&&strip.contains(entry.target)){
        const thumb=entry.target as HTMLCanvasElement;
        visible.unobserve(thumb);
        void readPreset(thumb.dataset.asset!).then(value=>{
          if(strip.contains(thumb))presetSample(thumb,value);
        }).catch(()=>{thumb.hidden=true;});
      }
    });
    let revision=0;
    async function populate(){
      const version=++revision;
      const assets=(await listAssets()).filter(a=>!a.hidden&&a.mime===(ruler?guideMime:shapeMime));
      if(revision!==version||!tool.open)return;
      visible.disconnect();strip.replaceChildren();
      for(const asset of assets.sort((a,b)=>b.createdAt-a.createdAt)){
        const item=button('',()=>use(asset.id,asset.name),status);
        item.title=item.ariaLabel=asset.name;
        const thumb=document.createElement('canvas'),caption=document.createElement('span');
        thumb.dataset.asset=asset.id;thumb.ariaHidden='true';caption.textContent=asset.name;
        item.append(thumb,caption);strip.append(item);visible.observe(thumb);
      }
      strip.hidden=!assets.length;sync();
    }
    tool.addEventListener('preset-target',sync);
    tool.addEventListener('toggle',()=>{
      if(!tool.open){visible.disconnect();status.textContent='';return;}
      sync();void populate().catch(error=>{status.textContent=String(error);});
    });
    row.hidden=save.hidden=true;
  }
  mount('guides');mount('shape');
}

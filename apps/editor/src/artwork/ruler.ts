import {cue,sequence} from '../ui/flowMotion';
import {toolDetails} from '../ui/toolDetails';
import {family} from './rulerGeometry';
import {validateArtworkGuides,type ArtworkGuide} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import {button,labelledField,numberField,type ArtworkActions} from './tools';

const kinds:readonly [ArtworkGuide['kind'],string][]=[
  ['straight','直線'],['ellipse','円・楕円'],
  ['grid','格子'],['perspective','一点透視'],
  ['perspective2','二点透視'],['perspective3','三点透視']
];

const presetDiagrams:Record<ArtworkGuide['kind'],string>={
  straight:'<path d="M7 34L52 7M13 41L58 14"/>',
  parallel:'<path d="M5 35L40 6 M13 42L55 6 M30 42L59 18"/>',
  circle:'<circle cx="32" cy="24" r="18"/>',
  ellipse:'<ellipse cx="32" cy="24" rx="25" ry="14" transform="rotate(-18 32 24)"/>',
  grid:'<path d="M8 8H56V40H8Z M24 8V40 M40 8V40 M8 19H56 M8 29H56"/>',
  isometric:'<path d="M32 4L58 19V35L32 45L6 35V19Z M32 4V45 M6 19L58 35 M58 19L6 35 M19 12V40 M45 12V40"/>',
  perspective:'<path d="M4 40L32 13L60 40 M4 5L32 13L60 5 M18 40L32 13L46 40 M4 27H60"/><circle cx="32" cy="13" r="2"/>',
  perspective2:'<path d="M5 14L32 7L59 14L32 22Z M5 14L32 39L59 14 M32 22V39 M32 7V22"/><circle cx="5" cy="14" r="2"/><circle cx="59" cy="14" r="2"/>',
  perspective3:'<path d="M5 12L32 20L59 12 M5 12L22 5L59 12 M5 12L43 5L59 12 M22 5L32 43 M43 5L32 43 M32 20V43"/><circle cx="5" cy="12" r="2"/><circle cx="59" cy="12" r="2"/><circle cx="32" cy="43" r="2"/>'
};

export function installRulerPanel(host:HTMLElement,api:ArtworkActions,store:Readonly<{
  read:()=>readonly ArtworkGuide[];
  save:(guides:readonly ArtworkGuide[],label:string)=>Promise<void>;
}>){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';panel.dataset.toolPanel='rulers';
  const heading=document.createElement('summary');heading.textContent='定規・ガイド';
  const fields=document.createElement('div');fields.className='shape-gradient-fields';
  const output=document.createElement('output');output.setAttribute('role','status');
  const target=document.createElement('output');target.setAttribute('aria-live','polite');
  let last:readonly ArtworkGuide[]=[],drawing:BrushSurface|undefined;
  const current=()=>last.findLast(g=>g.enabled)??last.at(-1);
  const presets=document.createElement('div');presets.className='ruler-presets';
  const quick=document.getElementById('guideEnabled') as HTMLInputElement;
  const legacy=quick.closest('details')!;legacy.hidden=true;
  const disableQuick=()=>{
    if(quick.checked){quick.checked=false;quick.dispatchEvent(new Event('input'));}
  };
  async function save(g:ArtworkGuide){
    const ctx=api.context();
    if(!ctx||panel.inert)return;
    const list=validateArtworkGuides([...store.read().filter(v=>v.id!==g.id).map(v=>({...v,enabled:false})),g]);
    disableQuick();
    panel.inert=true;panel.setAttribute('aria-busy','true');output.textContent='';
    try{
      await store.save(list,'定規を変更');
    }finally{
      panel.inert=false;panel.removeAttribute('aria-busy');
      ctx.drawing.previewArtworkGuides(null);
      refresh();
    }
  }
  function commit(g:ArtworkGuide){
    void save(g).catch(e=>{drawing?.previewArtworkGuides(null);output.textContent=String(e);});
  }
  function placement(type:ArtworkGuide['kind']){
    const ctx=api.context()!,v=ctx.drawing,r=v.viewportRect;
    const at=(x:number,y:number)=>v.screenToDocument({x:r.width*x,y:r.height*y});
    const size=Math.max(1,Math.min(8192,Math.min(ctx.width,ctx.height)*.24,Math.min(r.width,r.height)*.25/(v.viewState?.zoom??1)));
    return {origin:type.startsWith('perspective')?at(type==='perspective'?.5:.25,.36):at(.5,.5),
      vanishing:[at(.75,.36),at(.5,.76)],rx:size,ry:Math.max(1,size*.72)};
  }
  async function activate(type:ArtworkGuide['kind'],close=true){
    if(!api.context())return;
    const saved=last.findLast(g=>family(g.kind)===type);
    const g:ArtworkGuide=saved??{id:crypto.randomUUID(),name:kinds.find(([k])=>k===type)![1],
      kind:type,...placement(type),activeAxis:0,angle:0,spacing:32,strength:1,range:0,enabled:true,locked:false,applyEraser:false};
    await save({...g,enabled:!saved?.enabled,locked:false});
    if(close)document.dispatchEvent(new Event('illustro:ruler-canvas'));
  }
  for(const [type,label] of kinds){
    const control=button(label,()=>activate(type),output);
    control.dataset.rulerPreset=type;
    control.innerHTML='<svg viewBox="0 0 64 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+presetDiagrams[type]+'</svg><span>'+label+'</span>';
    presets.append(control);
  }
  const power=button('定規 OFF',()=>{
    const g=current();
    return g?save({...g,enabled:!g.enabled,locked:false}):activate('straight',false);
  },output);
  power.dataset.rulerPower='true';
  const center=button('画面中央へ',()=>{
    const g=current();if(!g)return;
    const {origin,vanishing}=placement(g.kind);
    return save({...g,origin,vanishing,enabled:true,locked:false});
  },output);
  const row=document.createElement('div');row.className='ruler-row';row.append(power,center);
  const palette=document.createElement('div');palette.className='ruler-colors';
  for(const [color,label] of [['#359ace','青'],['#e35c65','赤'],['#18a27c','緑'],['#965ada','紫'],['#242930','黒'],['#ffffff','白']] as const){
    const chip=button('',()=>{const g=current();if(g)return save({...g,color});},output);
    chip.setAttribute('aria-label','補助線を'+label+'に変更');chip.dataset.color=color;
    chip.style.setProperty('--ink',color);palette.append(chip);
  }
  const opacity=numberField(fields,'不透明度（%）',45,0,100);
  const details=document.createElement('details');details.className='ruler-settings';
  const summary=document.createElement('summary');summary.textContent='詳細設定';
  const advanced=document.createElement('div');advanced.className=fields.className;
  const angle=numberField(advanced,'角度（°）',0,-360,360,.1);
  const spacing=numberField(advanced,'線の間隔（px）',32,1,4096);
  const rx=numberField(advanced,'横の半径',120,1,8192,.1),ry=numberField(advanced,'縦の半径',72,1,8192,.1);
  const strength=numberField(advanced,'吸着の強さ（%）',100,0,100);

  const eraser=document.createElement('input');eraser.type='checkbox';labelledField(advanced,'消しゴムにも使う',eraser);
  const positions=['基準点','第2消失点','第3消失点'].map(label=>({
    x:numberField(advanced,label+' X',0,-100000,100000,.1),y:numberField(advanced,label+' Y',0,-100000,100000,.1)}));
  let previousPreset:string|null=null;
  function refresh(){
    const surface=api.context()?.drawing;
    if(surface!==drawing){
      drawing=surface;
      if(drawing){
        drawing.onRulerChange=commit;
        drawing.onArtworkGuideTarget=label=>{target.textContent=label;};
      }
    }
    last=store.read();
    const g=current(),active=g?.enabled?family(g.kind):null;
    drawing?.setArtworkGuides(last);
    power.textContent=active?'定規 ON':'定規 OFF';
    power.setAttribute('aria-pressed',String(!!active));
    document.querySelector('[data-command=straight]')?.setAttribute('aria-pressed',String(active==='straight'));
    for(const el of presets.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el.dataset.rulerPreset===active));
    center.disabled=!g;more.opener.disabled=!g;attraction.hidden=details.hidden=fields.hidden=palette.hidden=!g;
    panel.dispatchEvent(new Event('preset-target'));
    if(active!==previousPreset){
      previousPreset=active;
      if(active&&panel.open){
        cue(presets.querySelector('[aria-pressed=true]'));
        sequence(palette,'button','x',5);
      }
    }
    if(!g)return;
    if(active)presets.after(attraction);else advanced.prepend(attraction);
    for(const el of palette.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el.dataset.color===(g.color??'#359ace')));
    const perspective=g.kind.startsWith('perspective'),round=family(g.kind)==='ellipse';
    angle.parentElement!.hidden=perspective;
    spacing.parentElement!.hidden=family(g.kind)!=='grid';
    rx.parentElement!.hidden=ry.parentElement!.hidden=!round;
    angle.value=String(g.angle);spacing.value=String(g.spacing);
    rx.value=String(g.rx);ry.value=String(g.kind==='circle'?g.rx:g.ry);
    opacity.value=String(Math.round((g.opacity??.45)*100));strength.value=String(g.strength*100);
    eraser.checked=g.applyEraser;
    [g.origin,...g.vanishing].forEach((p,i)=>{
      const pos=positions[i]!;
      pos.x.value=String(p.x);pos.y.value=String(p.y);
      pos.x.parentElement!.hidden=pos.y.parentElement!.hidden=i>(g.kind==='perspective3'?2:g.kind==='perspective2'?1:0);
    });
  }
  fields.onchange=()=>{const g=current();if(g)commit({...g,opacity:opacity.valueAsNumber/100});};
  advanced.onchange=()=>{
    const g=current();if(!g)return;
    const [origin,...vanishing]=positions.map(p=>({x:p.x.valueAsNumber,y:p.y.valueAsNumber}));
    commit({...g,kind:family(g.kind)==='ellipse'?'ellipse':g.kind,origin:origin!,vanishing,angle:+angle.value,
      rx:+rx.value,ry:+ry.value,spacing:+spacing.value,strength:+strength.value/100,applyEraser:eraser.checked});
  };
  details.append(summary,advanced,button('次の一筆だけ吸着を解除',()=>drawing?.bypassNextGuide(),output),
    button('定規を削除',async()=>{
      const g=current();if(!g)return;
      await store.save(last.filter(v=>v.id!==g.id).map(v=>({...v,enabled:false})),'定規を削除');refresh();
    },output),target);
  panel.append(heading,row,presets,palette,fields,details,output,legacy);
  panel.ontoggle=()=>{if(panel.open)refresh();};
  host.append(panel);
  const more=toolDetails(panel,'定規の詳細',palette,fields,details);
  details.open=true;summary.hidden=true;
  more.bar.prepend(center);row.remove();
  const attraction=strength.parentElement!;
  presets.after(attraction);strength.onchange=()=>!advanced.contains(strength)&&advanced.dispatchEvent(new Event('change'));
  refresh();
  async function useGuide(guide:ArtworkGuide){
    // Reusing the same saved ruler should not exhaust the document's guide slots.
    const locked=store.read().some(g=>g.id===guide.id&&g.locked);
    await save({...guide,id:locked?crypto.randomUUID():guide.id,enabled:true});
    document.dispatchEvent(new Event('illustro:ruler-canvas'));
  }
  return {refresh,useGuide,straightActive:()=>{const g=current();return !!g?.enabled&&family(g.kind)==='straight';},toggleStraight:()=>current()?.enabled&&family(current()!.kind)==='straight'?power.click():void activate('straight',false).catch(e=>output.textContent=String(e))};
}

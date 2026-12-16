import {snapRightAngle} from '../canvasNavigation';
import {validateArtworkGuides,type ArtworkGuide,type GuidePoint} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import {button,labelledField,locate,numberField,selectField,type ArtworkActions} from './tools';

const kinds:readonly [ArtworkGuide['kind'],string][]=[
  ['straight','直線'],['parallel','平行線'],['circle','円'],['ellipse','楕円'],
  ['grid','格子'],['isometric','等角図'],['perspective','一点透視'],
  ['perspective2','二点透視'],['perspective3','三点透視']
];

const presetDiagrams:Record<ArtworkGuide['kind'],string>={
  straight:'<path d="M7 37L57 7"/>',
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
  const selected=selectField(fields,'作品の定規',[] as [string,string][]);
  const name=document.createElement('input');name.type='text';name.maxLength=80;labelledField(fields,'名前',name);
  const kind=selectField(fields,'種類',kinds);
  const check=(label:string,checked:boolean)=>{
    const field=document.createElement('input');field.type='checkbox';field.checked=checked;labelledField(fields,label,field);
    return field;
  };
  const enabled=check('描くときに使う',true),locked=check('位置をロック',false);
  const visible=check('定規を表示',true),eraser=check('消しゴムにも使う',false);
  const preferred=check('選んだ定規を優先',false);
  const snapAngle=check('水平・垂直に吸着する',true);
  const angle=numberField(fields,'角度（°）',0,-360,360,.1);
  const rx=numberField(fields,'横の半径（px）',120,1,8192),ry=numberField(fields,'縦の半径（px）',72,1,8192);
  const spacing=numberField(fields,'線の間隔（px）',32,1,4096);
  const strength=numberField(fields,'吸着の強さ（%）',100,0,100);
  const range=numberField(fields,'吸着の範囲（px）',24,0,1024);
  const axis=selectField(fields,'透視で使う方向',[['0','第1消失点'],['1','第2消失点'],['2','第3消失点']] as const);
  const position=['中心・第1消失点','第2消失点','第3消失点'].map((label,index)=>{
    const x=numberField(fields,label+' X',index*240,-100000,100000,.1);
    const y=numberField(fields,label+' Y',index===2?320:0,-100000,100000,.1);
    return {x,y};
  });
  let last=store.read(),drawing:BrushSurface|undefined;
  let draftId=crypto.randomUUID(),saving=false,documentKey:unknown;
  const current=()=>last.find(item=>item.id===selected.value);
  const px=(value:number)=>Math.round(value*10)/10;
  const angleFor=(dx:number,dy:number)=>{
    const radians=Math.atan2(dy,dx);
    return px((snapAngle.checked?snapRightAngle(radians):radians)*180/Math.PI);
  };
  const setPosition=(index:number,point:GuidePoint)=>{
    const row=position[index]!;
    row.x.value=String(px(point.x));row.y.value=String(px(point.y));
  };
  const axisCount=()=>kind.value==='perspective3'?3:kind.value==='perspective2'?2:1;
  const defaultGuide=():ArtworkGuide=>{
    const {width=480,height=320}=api.context()??{};
    return {id:draftId,name:'定規 '+(last.length+1),kind:'straight',origin:{x:width/2,y:height/2},
      vanishing:[{x:width*1.5,y:height/2},{x:width/2,y:-height}],activeAxis:0,angle:0,
      rx:120,ry:72,spacing:32,strength:1,range:24,enabled:true,locked:false,applyEraser:false};
  };
  function preview(){
    const point=(index:number)=>({x:position[index]!.x.valueAsNumber,y:position[index]!.y.valueAsNumber});
    const original=current();
    const edit:ArtworkGuide={
      id:original?.id??draftId,name:name.value.trim()||defaultGuide().name,
      kind:kind.value as ArtworkGuide['kind'],origin:point(0),vanishing:[point(1),point(2)],activeAxis:Math.min(+axis.value,axisCount()-1),
      angle:angle.valueAsNumber,rx:rx.valueAsNumber,ry:ry.valueAsNumber,spacing:spacing.valueAsNumber,
      strength:strength.valueAsNumber/100,range:range.valueAsNumber,enabled:enabled.checked,locked:locked.checked,applyEraser:eraser.checked
    };
    return validateArtworkGuides([...last.filter(item=>item.id!==edit.id),edit]);
  }
  function setFields(item:ArtworkGuide){
    name.value=item.name;kind.value=item.kind;enabled.checked=item.enabled;locked.checked=item.locked;eraser.checked=item.applyEraser;
    angle.value=String(item.angle);rx.value=String(item.rx);ry.value=String(item.ry);spacing.value=String(item.spacing);
    strength.value=String(item.strength*100);range.value=String(item.range);axis.value=String(item.activeAxis);
    [item.origin,...item.vanishing].forEach((point,index)=>setPosition(index,point));
    updateFields();
  }
  function selectGuide(){
    drawing?.setCanvasEditGesture(null);drawing?.previewArtworkGuides(null);
    setFields(current()??defaultGuide());
    drawing?.setPreferredGuide(preferred.checked?current()?.id??null:null);
  }
  async function place(){
    const ctx=api.context();
    if(!ctx)throw Error('作品を開いてください。');
    if(saving)throw Error('定規を保存中です。');
    if(last!==store.read())throw Error('作品が変更されました。定規を選び直してください。');
    const id=current()?.id??draftId, guides=preview();
    drawing?.setCanvasEditGesture(null);
    output.textContent='定規を保存中…';saving=true;panel.setAttribute('aria-busy','true');fields.inert=true;presetList.inert=true;selected.disabled=true;
    try{
      await store.save(guides,'定規・ガイドを配置');
      if(api.context()?.documentKey!==ctx.documentKey)return;
      draftId=crypto.randomUUID();refresh();selected.value=id;selectGuide();
      drawing?.setArtworkGuides(store.read());
      output.textContent='配置しました。そのまま描けます。';
    }finally{
      saving=false;panel.removeAttribute('aria-busy');fields.inert=false;presetList.inert=false;selected.disabled=false;
    }
  }
  const savePlacement=()=>void place().catch(error=>{output.textContent=String(error);refresh();});
  function showCanvas(){document.dispatchEvent(new Event('illustro:ruler-canvas'));}
  const presetList=document.createElement('div');presetList.className='ruler-presets';
  for(const [type,label] of kinds){
    const control=button(label,async()=>{
      const ctx=api.context();if(!ctx)throw Error('作品を開いてください。');
      refresh();selected.value='';draftId=crypto.randomUUID();selectGuide();
      const {width:w,height:h}=ctx,base=defaultGuide(),r=Math.max(1,Math.min(8192,Math.min(w,h)*.24));
      const perspective=type.startsWith('perspective');
      setFields({...base,kind:type,name:label+' '+(last.length+1),
        origin:perspective?{x:w*(type==='perspective'?.5:.18),y:h*.35}:base.origin,
        vanishing:[{x:w*.82,y:h*.35},{x:w*.5,y:h*.9}],rx:r,ry:Math.max(1,r*.65)});
      await place();
      if(api.context()?.documentKey===ctx.documentKey)moveHandles();
    },output);
    control.dataset.rulerPreset=type;control.setAttribute('aria-label',label+'定規を追加');
    control.innerHTML='<svg viewBox="0 0 64 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+presetDiagrams[type]+'</svg><span>'+label+'</span>';
    presetList.append(control);
  }
  const pick=button('キャンバスで配置',()=>{
    const ctx=api.context();
    if(!ctx)throw Error('作品を開いてください。');
    if(locked.checked)throw Error('位置のロックを解除してください。');
    const index=kind.value.startsWith('perspective')?Math.min(+axis.value,axisCount()-1):0;
    output.textContent=index>0||kind.value.startsWith('perspective')?'消失点をタップしてください。画面外へは座標を入力できます。':'中心をタップするか、方向・大きさをドラッグしてください。';
    showCanvas();
    locate(ctx.drawing,points=>{
      const start=points[0]!,end=points.at(-1)!;setPosition(index,start);
      const dx=end.x-start.x,dy=end.y-start.y;
      if(!kind.value.startsWith('perspective')&&Math.hypot(dx,dy)>1){
        angle.value=String(angleFor(dx,dy));rx.value=String(Math.min(8192,px(Math.hypot(dx,dy))));
        if(kind.value==='ellipse'&&Math.abs(dy)>1)ry.value=String(Math.min(8192,px(Math.abs(dy))));
      }
      ctx.drawing.previewArtworkGuides(preview());
      savePlacement();
    });
  },output);
  function moveHandles(){
    const ctx=api.context();
    if(!ctx||locked.checked)throw Error('作品を開き、定規の位置のロックを解除してください。');
    const item=preview().at(-1)!;
    const perspective=item.kind.startsWith('perspective'),ellipse=item.kind==='ellipse';
    const round=item.kind==='circle'||ellipse;
    const periodic=['parallel','grid','isometric'].includes(item.kind);
    const pointsFor=(g:ArtworkGuide):GuidePoint[]=>{
      if(perspective)return [g.origin,...g.vanishing].slice(0,axisCount());
      const a=g.angle*Math.PI/180,length=round?g.rx:Math.max(1,Math.min(ctx.width,ctx.height)*.22);
      const radial={x:g.origin.x+Math.cos(a)*length,y:g.origin.y+Math.sin(a)*length};
      const distance=ellipse?g.ry:g.spacing;
      const perpendicular={x:g.origin.x-Math.sin(a)*distance,y:g.origin.y+Math.cos(a)*distance};
      return ellipse||periodic?[g.origin,radial,perpendicular]:[g.origin,radial];
    };
    const adjusted=(index:number,point:GuidePoint):ArtworkGuide=>{
      if(perspective){
        if(index===0)return {...item,origin:point};
        const vanishing=[...item.vanishing] as [GuidePoint,GuidePoint];vanishing[index-1]=point;
        return {...item,vanishing};
      }
      if(index===0)return {...item,origin:point};
      const dx=point.x-item.origin.x,dy=point.y-item.origin.y,d=Math.hypot(dx,dy);
      if(d<1)return item;
      if(index===1)return {...item,angle:item.kind==='circle'?item.angle:angleFor(dx,dy),rx:round?Math.min(8192,px(d)):item.rx};
      const a=item.angle*Math.PI/180,perpendicular=Math.max(1,px(Math.abs(-Math.sin(a)*dx+Math.cos(a)*dy)));
      return ellipse?{...item,ry:Math.min(8192,perpendicular)}:{...item,spacing:Math.min(4096,perpendicular)};
    };
    const previewItem=(g:ArtworkGuide)=>ctx.drawing.previewArtworkGuides(validateArtworkGuides([...last.filter(other=>other.id!==g.id),g]));
    showCanvas();
    ctx.drawing.setCanvasEditGesture({path:false,width:2,color:'#ffb742',complete:()=>{},
      cancel:()=>ctx.drawing.previewArtworkGuides(null),end:()=>ctx.drawing.previewArtworkGuides(null),
      pointEdit:{points:pointsFor(item),closed:false,drawOutside:true,
        geometry:(index,point)=>pointsFor(adjusted(index,point)),
        preview:(index,point)=>previewItem(adjusted(index,point)),
        commit:(index,point)=>{
          setFields(adjusted(index,point));savePlacement();
        }}});
    output.textContent='丸い点をドラッグして調整。点の外からはそのまま描けます。';
  }
  function updateFields(){
    for(const [index,row] of position.entries()){
      row.x.parentElement!.hidden=index>=axisCount();row.y.parentElement!.hidden=index>=axisCount();
      row.x.disabled=row.y.disabled=locked.checked;
    }
    for(const [index,option] of [...axis.options].entries())option.disabled=index>=axisCount();
    if(+axis.value>=axisCount())axis.value='0';
    axis.parentElement!.hidden=axisCount()===1;
    const round=kind.value==='circle'||kind.value==='ellipse';
    rx.parentElement!.hidden=!round;ry.parentElement!.hidden=kind.value!=='ellipse';
    spacing.parentElement!.hidden=!['parallel','grid','isometric'].includes(kind.value);
    angle.parentElement!.hidden=kind.value.startsWith('perspective')||kind.value==='circle';
    snapAngle.parentElement!.hidden=angle.parentElement!.hidden;
    pick.disabled=locked.checked;
    angle.disabled=rx.disabled=ry.disabled=spacing.disabled=locked.checked;
  }
  function refresh(){
    const latest=store.read(),ctx=api.context(),surface=ctx?.drawing;
    const changed=documentKey!==ctx?.documentKey||drawing!==surface;documentKey=ctx?.documentKey;
    if(surface&&drawing!==surface){
      drawing=surface;
      drawing.onArtworkGuideTarget=label=>{target.textContent=label;};
      drawing.showArtworkGuideLines(visible.checked);
      drawing.setPreferredGuide(preferred.checked?current()?.id??null:null);
    }
    if(!surface)drawing=undefined;
    if(!changed&&latest===last&&selected.options.length)return;
    const prior=changed?'':selected.value;
    last=latest;
    selected.replaceChildren(new Option('新しい定規',''),...last.map(item=>new Option(item.name,item.id)));
    selected.value=last.some(item=>item.id===prior)?prior:'';
    selectGuide();
  }
  selected.onchange=selectGuide;
  visible.onchange=()=>drawing?.showArtworkGuideLines(visible.checked);
  preferred.onchange=()=>drawing?.setPreferredGuide(preferred.checked?current()?.id??null:null);
  fields.addEventListener('change',event=>{
    if([selected,visible,preferred].some(field=>field===event.target))return;
    updateFields();
    try{if(current())savePlacement();else drawing?.previewArtworkGuides(preview());}catch(error){output.textContent=(error as Error).message;}
  });
  panel.addEventListener('toggle',()=>{
    if(panel.open)refresh();else drawing?.previewArtworkGuides(null);
  });
  const direct=document.getElementById('guideEnabled')!.closest('details')!;
  direct.open=false;
  const details=document.createElement('details');details.className='ruler-settings';
  const summary=document.createElement('summary');summary.textContent='詳細設定';
  const saved=selected.parentElement!;
  details.append(summary,fields,pick,button('入力した位置に配置',place,output),
    button('配置を取り消す',()=>selectGuide(),output));
  panel.append(heading,presetList,saved,button('キャンバス上で調整',moveHandles,output),direct,details,
    button('定規を削除',async()=>{
      const id=current()?.id;
      if(!id)throw Error('削除する定規を選んでください。');
      await store.save(last.filter(item=>item.id!==id),'定規・ガイドを削除');
      refresh();
    },output),
    button('次の一筆だけ吸着を解除',()=>{
      drawing?.bypassNextGuide();target.textContent='次の一筆は吸着を解除します。';
    },output),
    target,output
  );
  host.append(panel);refresh();
  return {refresh};
}

import {enterGroup,motionAllowed} from '../ui/motion';
import {explainAccess} from '../ui/accessReasons';
import {effectLibrary} from './effectLibrary';
import {comparisonHold} from './comparisonHold';
import {installWorkspaceDetails} from '../ui/workspaceDetails';
import {icon} from '../ui/icons';
import {editSession} from '../ui/editSession';

import {parseCube,readDisplacementImage} from './imageEffectResources';
import {ADJUSTMENT_KINDS,type PixelLayerMask} from '@illustro/core';
import {samplePixelMask} from '@illustro/brush-rt';
import {installToneCurvePanel} from './toneCurvePanel';
import {button,labelledField,numberField,selectField} from '../artwork/tools';
import {newEffect,finishingEffects,neighborhoodEffects,rasterEffects,toneEffects,type EffectBlend,type EffectStep,type RasterEffect} from './rasterSettings';
import type {RasterEffectRequest} from './rasterTuning';
import './rasterPanel.css';

type EffectCapture=Readonly<{
  source:Uint8Array;width:number;height:number;mask:Uint8Array|null;
  alphaLocked:boolean;name:string;steps:readonly EffectStep[];valid:()=>boolean;
  apply:(pixels:Uint8ClampedArray,steps:readonly EffectStep[],backup:boolean)=>Promise<void>;
}>;
type Result=Readonly<{capture:EffectCapture;pixels:Uint8ClampedArray}>;

// Keep a single immutable source in the worker while tuning an effect.
// Invalidation terminates busy work. Idle buffers are evictable, never edits.
function effectRenderer(){
  let worker:Worker|null=null,source:Uint8Array|null=null,mask:Uint8Array|null=null,idle=0;
  let full:{step:EffectStep;pixels:Uint8ClampedArray}|null=null;
  function release(){
    full=null;clearTimeout(idle);worker?.terminate();worker=null;source=null;mask=null;
  }
  function run(request:RasterEffectRequest,signal:AbortSignal):Promise<Uint8ClampedArray>{
    signal.throwIfAborted();clearTimeout(idle);
    const current=worker??=new Worker(new URL('./raster.worker.ts',import.meta.url),{type:'module'});
    return new Promise((resolve,reject)=>{
      function finish(){
        current.onmessage=current.onerror=current.onmessageerror=null;
        signal.removeEventListener('abort',aborted);
      }
      function fail(error:unknown){finish();release();reject(error);}
      function aborted(){fail(signal.reason);}
      signal.addEventListener('abort',aborted,{once:true});
      current.onmessage=(event:MessageEvent<{pixels?:Uint8ClampedArray;full?:boolean;error?:string}>)=>{
        if(!event.data.pixels)return fail(Error(event.data.error??'効果を計算できませんでした。'));
        full=event.data.full?{step:request.steps[0]!,pixels:event.data.pixels}:null;
        finish();idle=window.setTimeout(release,4000);resolve(event.data.pixels);
      };
      current.onerror=current.onmessageerror=()=>fail(Error('効果を計算できませんでした。'));
      try{
        // run() follows invalidation: the canvas has already consumed
        // the previous result and Apply never calls run() for a valid one.
        const same=source===request.source&&mask===request.mask,step=request.steps[0];
        const returned=same&&full&&request.steps.length===1&&step?.kind===full.step.kind&&
          step.values===full.step.values&&request.source.buffer!==full.pixels.buffer?full.pixels:undefined;
        full=null;
        current.postMessage(same?{...request,source:null,mask:null,returned}:request,returned?[returned.buffer]:[]);
        source=request.source;mask=request.mask;
      }catch(error){fail(error);}
    });
  }
  return {run,release};
}

function showPreview(canvas:HTMLCanvasElement,source:Uint8Array|Uint8ClampedArray,width:number,height:number,
  options?:{base:Uint8Array;difference:boolean;highlight?:boolean;outerMask:Uint8Array|null;stepMask:PixelLayerMask|undefined;strength:number}){
  const ratio=Math.min(1,300/Math.max(width,height));
  canvas.width=Math.max(1,Math.round(width*ratio));canvas.height=Math.max(1,Math.round(height*ratio));
  const preview=new ImageData(canvas.width,canvas.height);
  for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
    const sx=Math.floor((x+.5)*width/canvas.width),sy=Math.floor((y+.5)*height/canvas.height);
    const index=(sy*width+sx)*4,out=(y*canvas.width+x)*4;
    if(options?.highlight){
      for(let channel=0;channel<4;channel++)preview.data[out+channel]=options.base[index+channel]!;
    }else if(options){
      let value:number;
      if(options.difference){
        const {base}=options,oldAlpha=base[index+3]!,newAlpha=source[index+3]!;
        value=Math.abs(oldAlpha-newAlpha);
        for(let c=0;c<3;c++)value=Math.max(value,Math.abs(base[index+c]!*oldAlpha-source[index+c]!*newAlpha)/255);
        value=Math.min(255,value*3);
      }else{
        const {outerMask,stepMask}=options;
        const stepCoverage=stepMask?.enabled?samplePixelMask(stepMask,sx+.5,sy+.5):255;
        value=stepCoverage*(outerMask?.[index/4]??255)*options.strength/25500;
      }
      preview.data.set([value,value,value,255],out);
    }else for(let channel=0;channel<4;channel++)preview.data[out+channel]=source[index+channel]!;
  }
  // Aggregate all changed source pixels into the reduced preview. Nearest
  // neighbor sampling alone can miss a 4px speck on a large artwork.
  if(options?.highlight)for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,a=options.base[i+3]!,b=source[i+3]!;
    if(a===b&&options.base[i]!*a===source[i]!*b&&
      options.base[i+1]!*a===source[i+1]!*b&&options.base[i+2]!*a===source[i+2]!*b)continue;
    const px=Math.min(canvas.width-1,Math.floor((x+.5)*canvas.width/width));
    const py=Math.min(canvas.height-1,Math.floor((y+.5)*canvas.height/height));
    preview.data.set([255,45,140,255],(py*canvas.width+px)*4);
  }
  const context=canvas.getContext('2d');
  if(!context)throw Error('比較画像を表示できません。');
  context.putImageData(preview,0,0);
}

// Parameter positions are the stable saved-recipe indices. Only presentation changes.
const fineFields:Record<string,number[]>={
  'FX-101':[2],
  'FX-102':[3, 4],
  'FX-104':[1, 2],
  'FX-105':[3],
  'FX-106':[1],
  'FX-107':[4],
  'FX-111':[5],
  'FX-112':[1],
  'FX-113':[1, 2],
  'FX-114':[1, 2, 3],
  'FX-116':[1],
  'FX-117':[3],
  'FX-118':[2, 3],
  'FX-119':[4],
  'FX-120':[2, 3],
  'FX-121':[1, 2],
  'FX-122':[2, 3],
  'FX-123':[1],
  'FX-124':[2, 3, 4],
  'FX-125':[1, 2],
  'FX-126':[3, 4, 5],
  'FX-127':[3],
  'FX-128':[3],
  'FX-129':[3],
  'FX-130':[3],
  'FX-131':[1, 2],
  'FX-132':[2, 3],
  'FX-133':[4, 5],
  'FX-134':[2, 3],
  'FX-135':[5],
  'FX-136':[2, 3],
  'FX-137':[2],
  'FX-139':[2],
  'FX-140':[2],
  'FX-142':[3],
  'FX-143':[2],
  'FX-144':[1],
  'FX-145':[1],
  'FX-146':[1],
};
function fieldVisible(kind:RasterEffect,i:number,v:readonly number[]){
  if(kind==='grayscale'&&i===7)return !!v[6];
  if((kind==='box'||kind==='mosaic')&&i===1)return !v[2];
  if(kind==='lens'&&i===4)return v[3]!>=3;
  if(kind==='offset'&&i<2)return !v[3];
  if(kind==='overlay'&&i>=2&&i<=4)return i===4?v[0]===2:!!v[0];
  if(kind==='fringe'&&i===1)return !v[4];
  return true;
}
export function installRasterEffects(host:HTMLElement,api:{
  target?:()=>()=>boolean;
  point?:(event:PointerEvent)=>{x:number;y:number}|null;
  asAdjustment:(step:EffectStep)=>Promise<void>;
  preview:(image:ImageData|null)=>void;
  hasSelection:()=>boolean;hasSaved:()=>boolean;capture:(edit:boolean,explicitMasks?:boolean)=>Promise<EffectCapture>;selectionMask:()=>PixelLayerMask|null;bake:(copy:boolean,composite?:boolean)=>Promise<boolean>;
}){
  const panel=document.createElement('details');
  panel.className='c06-clipboard-panel raster-effects';
  const title=document.createElement('summary');title.textContent='レイヤーのフィルター';
  const controls=document.createElement('div');controls.className='c06-clipboard-grid';
  const adjust=document.createElement('button');adjust.type='button';adjust.title=adjust.ariaLabel='効果を調整';adjust.innerHTML=icon('tune');
  const details=installWorkspaceDetails('効果の調整','effectsBox',adjust,{onVisibility:visible=>{
    if(!visible){stopPlacement();hold.release();}
  }});
  details.detail.classList.add('fx-editor');
  const recipe=document.createElement('ol');recipe.className='raster-effect-recipe';
  const parameters=document.createElement('div');parameters.className='c06-clipboard-grid';
  const status=document.createElement('output');status.setAttribute('role','status');
  const comparison=document.createElement('div');comparison.className='raster-effect-comparison';comparison.hidden=true;
  const before=document.createElement('canvas'),after=document.createElement('canvas');
  for(const [label,canvas] of [['適用前',before],['適用後',after]] as const){
    const figure=document.createElement('figure'),caption=document.createElement('figcaption');
    caption.textContent=label;canvas.setAttribute('aria-label',label);figure.append(caption,canvas);comparison.append(figure);
  }
  const display=selectField(comparison,'比較に表示',[['result','適用後'],['highlight','変更予定（ピンク）'],['difference','変更された画素'],['scope','選択中の効果の作用範囲']]);
  const afterCaption=after.parentElement!.querySelector('figcaption')!;
  const choose=document.createElement('select');
  for(const [label,effects] of [['ぼかし・画質',neighborhoodEffects],['色・特殊効果',toneEffects],['仕上げ',finishingEffects]] as const){
    const group=document.createElement('optgroup');group.label=label;
    for(const [kind,effect] of Object.entries(effects))group.append(new Option(effect.label,kind));
    choose.append(group);
  }
  let intent:'replace'|'append'|'fresh'='replace';
  const gallery=effectLibrary(choose,id=>{choose.value=id;choose.dispatchEvent(new Event('change'));});
  const pick=button('種類を選ぶ',()=>showList('replace'),status);
  function showList(mode:typeof intent){
    if(steps.length&&!gallery.list.hidden&&intent===mode){gallery.close();return;}
    intent=mode;gallery.open(mode==='replace'?steps[selected]?.kind:undefined);
    gallery.list.scrollIntoView({block:'nearest',behavior:motionAllowed()?'smooth':'instant'});
  }
  const hold=comparisonHold(()=>{
    if(applying||(!session&&!draft.dirty())||(stillCurrent&&!stillCurrent()))return false;
    if(session&&!session.valid())return false;
    // During a re-edit the committed layer is already filtered. Show the
    // immutable pre-filter pixels without undoing anything or copying them.
    if(session){
      const {source,width,height}=session;
      api.preview(new ImageData(new Uint8ClampedArray(source.buffer as ArrayBuffer,source.byteOffset,source.length),width,height));
    }else api.preview(null);
    return true;
  },()=>{
    if(result?.capture.valid()&&draft.dirty())present(result);
    else if(session?.valid())api.preview(null);
  });
  let stillCurrent:(()=>boolean)|undefined;
  let steps:EffectStep[]=[],selected=0,session:EffectCapture|null=null;
  let previous:{steps:EffectStep[];selected:number;session:EffectCapture|null}|null=null;
  const remember=()=>{previous={steps:[...steps],selected,session};};
  const restore=button('前の並びに戻す',()=>{
    if(!previous||applying)return;
    ({steps,selected,session}=previous);previous=null;gallery.close();invalidate();refresh();
  },status);
  let running:AbortController|null=null,result:Result|null=null,applying=false;
  let curve:ReturnType<typeof installToneCurvePanel>|null=null,lastCompared:EffectCapture|null=null,dragFrom:number|null=null;
  let samplePointer:{id:number;y:number}|null=null;

  function drawComparison(){
    if(!result)return;
    const {capture,pixels}=result;
    const {source,width,height}=capture;
    const mode=display.value,label=display.selectedOptions[0]?.label??'適用後',step=steps[selected];
    afterCaption.textContent=label+(mode==='difference'?'（明るいほど変化が大きい）':mode==='scope'?'（白いほど強く適用）':'');
    after.setAttribute('aria-label',label);
    showPreview(after,pixels,width,height,mode==='result'?undefined:{
      base:source,difference:mode==='difference',highlight:mode==='highlight',outerMask:capture.mask,stepMask:step?.mask,strength:step?.enabled?step.strength:0
    });
  }
  display.onchange=drawComparison;
  // One immutable completed stage may serve as the source while editing
  // the next stage. A step edit replaces its object, including resource/mask.
  let prefix:{capture:EffectCapture;steps:EffectStep[];source:Uint8Array}|null=null;
  function clearResult(){
    result=null;lastCompared=null;comparison.hidden=true;after.hidden=false;samplePointer=null;
    if(before.width!==1)before.width=1;
    if(after.width!==1)after.width=1;
  }
  const renderer=effectRenderer();
  let previewFrame=0,revision=0,backup=false;
  const draft=editSession(panel,async()=>{
    cancelAnimationFrame(previewFrame);previewFrame=0;
    applying=true;
    try{
      const ready=await calculate();if(!ready)throw Error('効果の計算を中止しました。');
      await ready.capture.apply(ready.pixels,[...steps],backup);
      gallery.remember(steps.filter(s=>s.enabled&&s.strength>0).map(s=>s.kind));
      stillCurrent=undefined;previous=null;restore.hidden=true;
      renderer.release();prefix=null;cached=null;session=null;clearResult();api.preview(null);cancel.disabled=true;
      status.textContent='レイヤーに反映しました。取り消しや設定の再編集ができます。';
      steps=[];selected=0;more.open=false;refresh();
    }finally{applying=false;}
  },status,()=>{
    if(previous?.session)previous=null;
    session=null;invalidate(false);status.textContent='';steps=[];selected=0;more.open=false;refresh();
  },()=>steps[selected]?rasterEffects[steps[selected]!.kind].label:'フィルター',()=>{panel.open=true;details.show(true);});
  let focusFrame=0;
  function present(ready:Result){
    if(hold.held())return;
    const {width,height}=ready.capture;
    api.preview(new ImageData(new Uint8ClampedArray(ready.pixels.buffer as ArrayBuffer,ready.pixels.byteOffset,ready.pixels.length),width,height));
  }
  function schedulePreview(){
    if(previewFrame||running||applying||!panel.open||!draft.dirty())return;
    previewFrame=requestAnimationFrame(async()=>{
      previewFrame=0;
      const ticket=revision;
      try{
        const ready=await calculate();
        if(!ready||ticket!==revision||!panel.open||applying||!draft.dirty())return;
        present(ready);
        status.textContent='キャンバスにプレビュー中です。「適用」で確定します。';
      }catch(error){if(ticket===revision&&!applying){if(!hold.held())api.preview(null);status.textContent=error instanceof Error?error.message:String(error);}}
    });
  }
  function invalidate(dirty=true,detached=false,tuning=false){
    cancelAnimationFrame(focusFrame);
    const stop=!dirty||!panel.open||applying||!steps.some(step=>step.enabled&&step.strength>0);
    // Consecutive value changes share one input capture and worker. Only
    // the latest snapshot waits for the next turn. Changing target, stack
    // or mask cancels the computation outright.
    if(stop||!tuning){
      running?.abort();running=null;
      cancelAnimationFrame(previewFrame);previewFrame=0;
    }
    revision++;clearResult();
    if(stop){
      hold.reset();
      stillCurrent=undefined;renderer.release();prefix=null;cached=null;draft.cancel();cancel.disabled=true;
      if(!detached)api.preview(null);
      return;
    }
    cancel.disabled=false;stillCurrent??=api.target?.();
    draft.mark();schedulePreview();
  }
  function moveStep(from:number,to:number){
    if(from===to||!steps[from]||!steps[to])return;
    const [step]=steps.splice(from,1);steps.splice(to,0,step!);
    selected=to;invalidate();refresh();
  }
  let placement:AbortController|undefined;
  function stopPlacement(){placement?.abort();placement=undefined;}
  document.addEventListener('illustro-draft-change',()=>{
    if(!draft.dirty()){
      stopPlacement();
    }
  });
  let lastKind:RasterEffect|undefined;
  function refresh(){
    stopPlacement();
    syncChoices();curve=null;
    recipe.replaceChildren(...steps.map((step,index)=>{
      const li=document.createElement('li');
      li.draggable=true;
      li.ondragstart=event=>{dragFrom=index;event.dataTransfer?.setData('text/plain',String(index));};
      li.ondragover=event=>{if(dragFrom!==null)event.preventDefault();};
      li.ondragend=()=>{dragFrom=null;};
      li.ondrop=event=>{
        if(dragFrom===null)return;
        event.preventDefault();const from=dragFrom;dragFrom=null;moveStep(from,index);
      };
      const select=button(rasterEffects[step.kind].label,()=>{selected=index;refresh();drawComparison();details.show(true);},status);
      select.setAttribute('aria-pressed',String(index===selected));
      const enabled=document.createElement('input');enabled.type='checkbox';enabled.checked=step.enabled;enabled.ariaLabel=rasterEffects[step.kind].label+'を有効にする';
      enabled.onchange=()=>{steps[index]={...steps[index]!,enabled:enabled.checked};invalidate();};
      const move=(offset:number)=>moveStep(index,index+offset);
      const up=button('↑',()=>move(-1),status),down=button('↓',()=>move(1),status);
      up.disabled=index===0;down.disabled=index===steps.length-1;
      explainAccess(up,()=>({message:'先頭の効果です'}));explainAccess(down,()=>({message:'最後の効果です'}));
      up.ariaLabel='効果を前へ';down.ariaLabel='効果を後ろへ';
      const remove=button('削除',()=>{steps.splice(index,1);selected=Math.max(0,Math.min(selected,steps.length-1));invalidate();refresh();},status);
      li.append(enabled,select,up,down,remove);return li;
    }));
    parameters.replaceChildren();
    const step=steps[selected];
    pick.textContent=step?rasterEffects[step.kind].label+' ▾':'種類を選ぶ';
    pick.hidden=tail.hidden=note.hidden=!step;
    // A single effect can still be muted or removed from its overflow menu.
    if(steps.length===1)more.append(recipe);else tail.before(recipe);
    recipe.hidden=!steps.length;
    restore.hidden=!previous;adjust.hidden=adjust.disabled=!step;
    add.hidden=!steps.length||steps.length>=8;
    count.textContent=steps.length===8?'8/8 上限':steps.length?steps.length+'/8':'';
    fresh.hidden=!steps.length;
    gallery.close();
    syncMenu();
    if(!step){lastKind=undefined;details.show(false);if(panel.open)browse(false);return;}
    // Never replay on strength, resource or mask updates.
    if(!details.detail.hidden&&lastKind!==step.kind)enterGroup(parameters);
    lastKind=step.kind;
    choose.value=step.kind;
    const definition=rasterEffects[step.kind];details.label.textContent=definition.label;
    const fine=document.createElement('details');fine.className='fx-fine';
    fine.innerHTML='<summary>精密設定</summary>';
    const fineGrid=document.createElement('div');fineGrid.className='c06-clipboard-grid';fine.append(fineGrid);
    const groups=new Map<number,HTMLElement>(),rows:HTMLElement[]=[];
    const reveal=()=>rows.forEach((row,i)=>row.hidden=!fieldVisible(step.kind,i,steps[selected]!.values));
    if(step.kind==='curves'){
      const index=selected;
      curve=installToneCurvePanel(parameters,step,edited=>{
        const current=steps[index];
        if(!current||current.kind!=='curves')return;
        steps[index]={...current,values:edited.values,curve:edited.curve!};invalidate(true,false,true);
        if(lastCompared){after.hidden=true;status.textContent='カーブを調整しました。前後を比較して更新できます。';}
      },status);
    }else definition.parameters.forEach((param,index)=>{
      let host:HTMLElement=fineFields[definition.id]?.includes(index)?fineGrid:parameters;
      if(step.kind==='mixer'&&index<12||param.label.startsWith('中心 ')){
        const group=step.kind==='mixer'?Math.floor(index/4):3;
        if(!groups.has(group)){
          const box=document.createElement('fieldset'),legend=document.createElement('legend');
          legend.textContent=['赤の出力','緑の出力','青の出力','中心位置'][group]!;
          box.className='fx-pair';box.append(legend);parameters.append(box);groups.set(group,box);
        }
        host=groups.get(group)!;
      }
      const write=(value:number)=>{
        const current=steps[selected]!;
        const values=[...current.values];values[index]=value;
        steps[selected]={...current,values};reveal();invalidate(true,false,true);
      };
      const labels=param.label.match(/^(.+)（0: (.+)）$/);
      if(labels&&param.label.includes('1: ')){
        const field=document.createElement('select');
        for(const [n,name] of labels[2]!.split(/、\d+: /).entries())field.add(new Option(name,String(n)));
        labelledField(host,labels[1]!,field);field.value=String(step.values[index]);
        field.onchange=()=>write(Number(field.value));
      }else if(param.max===0xffffff){
        const field=document.createElement('input');field.type='color';
        field.value='#'+step.values[index]!.toString(16).padStart(6,'0');
        labelledField(host,param.label,field);field.oninput=()=>write(Number.parseInt(field.value.slice(1),16));
      }else if(param.min===0&&param.max===1&&param.step===1){
        const control=document.createElement('input');control.type='checkbox';control.checked=!!step.values[index];
        labelledField(host,param.label,control);control.onchange=()=>write(Number(control.checked));
      }else{
        const field=numberField(host,param.label,step.values[index]!,param.min,param.max,param.step);
        field.oninput=()=>{if(field.validity.valid&&Number.isFinite(field.valueAsNumber))write(field.valueAsNumber);else invalidate();};
      }
      rows[index]=host.lastElementChild as HTMLElement;
    });
    reveal();

    const center=step.kind==='rays'?3:step.kind==='vignette'||step.kind==='fringe'?2:-1;
    if(api.point&&(center>=0||step.kind==='rimLight'||step.kind==='aerial')){
      const place=button(center>=0?'絵の上で中心を指定':'絵の上で方向を指定',()=>{
        if(placement){stopPlacement();return;}
        const controller=new AbortController();placement=controller;
        place.ariaPressed='true';
        controller.signal.onabort=()=>{place.ariaPressed='false';};
        status.textContent='キャンバス上で位置を指定してください。';
        window.addEventListener('pointerdown',e=>{
          if(!(e.target instanceof Element)||!e.target.closest('#canvas'))return;
          const p=api.point?.(e);if(!p||!e.isPrimary)return;
          e.preventDefault();e.stopImmediatePropagation();
          const current=steps[selected]!,values=[...current.values];
          if(center>=0){
            values[center]=Math.round(Math.min(1,Math.max(0,p.x))*100);
            values[center+1]=Math.round(Math.min(1,Math.max(0,p.y))*100);
          }else values[0]=Math.round(Math.atan2((p.y-.5)*(result?.capture.height??1),(p.x-.5)*(result?.capture.width??1))*180/Math.PI);
          steps[selected]={...current,values};refresh();invalidate();
        },{capture:true,signal:controller.signal});
      },status);
      parameters.append(place);
    }
    if(step.kind==='lut'||step.kind==='displace'||step.kind==='lens'){
      const input=document.createElement('input');input.type='file';
      const lut=step.kind==='lut',index=selected;
      input.accept=lut?'.cube':'image/png,image/jpeg,image/webp';
      labelledField(parameters,lut?'LUTファイル（.cube、出力色は8ビット）':step.kind==='lens'?'深度画像（任意。グレー画像の赤成分を使う）':'変位画像（赤: 横、緑: 縦）',input);
      const fileStatus=document.createElement('span');fileStatus.textContent=step.resource?.name??(step.kind==='lens'?'未指定時は画面の高さで焦点を決めます。':'参照ファイルを選んでください。');
      parameters.append(fileStatus);
      if(step.kind==='lens'&&step.resource)parameters.append(button('深度画像を外す',()=>{
        const {resource,...settings}=steps[index]!;
        steps[index]=settings;invalidate();refresh();
      },status));
      input.onchange=async()=>{
        const file=input.files?.[0],original=steps[index],ticket=revision;
        // A slow decode must not reopen a discarded effect or publish into a new work.
        const valid=()=>!applying&&ticket===revision&&steps[index]===original&&input.files?.[0]===file;
        if(!file||!original||original.kind!==step.kind)return;
        try{
          if(lut&&file.size>4_194_304)throw Error('LUTファイルは4MBまでです。');
          const resource=lut?parseCube(await file.text(),file.name):await readDisplacementImage(file);
          if(!valid())return;
          steps[index]={...original,resource};invalidate();refresh();status.textContent='参照データを読み込みました。';
        }catch(error){if(valid())status.textContent=error instanceof Error?error.message:String(error);}
      };
    }
    const blend=selectField(fineGrid,'効果の合成',[
      ['normal','通常'],['multiply','乗算'],['screen','スクリーン'],['difference','差の絶対値'],
    ]);
    blend.value=step.blend??'normal';
    blend.onchange=()=>{steps[selected]={...steps[selected]!,blend:blend.value as EffectBlend};invalidate();};
    const maskInfo=document.createElement('span');
    maskInfo.textContent=step.mask?'この効果に範囲マスクを保存しています。':'この効果に個別の範囲マスクはありません。';
    const setMask=button('現在の選択範囲をこの効果に固定',()=>{
      const mask=api.selectionMask();
      if(!mask)throw Error('先に選択範囲を作ってください。');
      steps[selected]={...steps[selected]!,mask};invalidate();refresh();
    },status);
    const removeMask=button('この効果のマスクを外す',()=>{
      const {mask,...plain}=steps[selected]!;steps[selected]=plain;invalidate();refresh();
    },status);
    removeMask.disabled=!step.mask;
    explainAccess(removeMask,()=>({message:'この効果にマスクはありません'}));
    setMask.hidden=!api.hasSelection();removeMask.hidden=maskInfo.hidden=!step.mask;
    fineGrid.append(maskInfo,setMask,removeMask);
    const strength=numberField(parameters,'効果の強さ（%）',step.strength,0,100,1);
    parameters.append(fine);
    strength.oninput=()=>{
      if(strength.validity.valid&&Number.isFinite(strength.valueAsNumber))steps[selected]={...steps[selected]!,strength:strength.valueAsNumber};
      invalidate(true,false,true);
    };
  }
  let pending:Promise<Result|null>|null=null,pendingRevision=0;
  let cached:{explicit:boolean;capture:EffectCapture}|null=null;
  function calculate():Promise<Result|null>{
    const ticket=revision;
    if(pending&&running){
      if(pendingRevision===ticket)return pending;
      // Apply/compare during tuning waits for the exact current settings,
      // never the older preview that happens to be in flight.
      return pending.catch(()=>null).then(()=>ticket===revision?calculate():null);
    }
    pendingRevision=ticket;
    const promise=compute(ticket).finally(()=>{if(pending===promise)pending=null;});
    pending=promise;
    return promise;
  }
  async function compute(ticket:number){
    if(running)return null;
    if(stillCurrent&&!stillCurrent())throw Error('効果の対象が変わりました。元のレイヤーに戻るか破棄してください。');
    if(!steps.some(step=>step.enabled&&step.strength>0))throw Error('少なくとも1つの効果を有効にしてください。');
    if(steps.some(step=>step.enabled&&step.strength>0&&(step.kind==='lut'||step.kind==='displace')&&!step.resource))
      throw Error('LUTや変位の参照ファイルを選んでください。');
    if(parameters.querySelector('input:invalid')||[...parameters.querySelectorAll<HTMLInputElement>('input[type=number]')].some(field=>!field.value))
      throw Error('効果の設定値を確認してください。');
    if(result?.capture.valid())return result;
    const abort=new AbortController();running=abort;cancel.disabled=false;panel.ariaBusy='true';
    const snapshot=[...steps];
    try{
      status.textContent='レイヤーの画素を取得しています。';
      const explicit=snapshot.some(step=>step.enabled&&step.mask);
      const capture=session??(cached?.explicit===explicit&&cached.capture.valid()?cached.capture:await api.capture(false,explicit));
      abort.signal.throwIfAborted();
      if(!capture.valid())throw Error('対象が変わりました。「新しい効果」から開き直してください。');
      if(!session)cached={explicit,capture};
      if(ticket!==revision)return null;
      status.textContent='効果を計算しています。';
      const {source,width,height,mask,alphaLocked}=capture;
      if(prefix&&(mask||prefix.capture!==capture||snapshot.length<=prefix.steps.length||
        !prefix.steps.every((step,i)=>step===snapshot[i])))prefix=null;
      const pixels=await renderer.run({source:prefix?.source??source,width,height,mask,alphaLocked,
        steps:prefix?snapshot.slice(prefix.steps.length):snapshot},abort.signal);
      abort.signal.throwIfAborted();
      if(!capture.valid())throw Error('計算中に対象が変わりました。');
      if(ticket!==revision){
        if(!applying&&panel.open&&draft.dirty())present({capture,pixels});
        return null;
      }
      return result={capture,pixels};
    }catch(error){if(!abort.signal.aborted)throw error;return null;}
    finally{
      if(running===abort||!running){
        running=null;cancel.disabled=!draft.dirty();panel.ariaBusy='false';
        if(ticket!==revision)schedulePreview();
      }
    }
  }
  choose.onchange=()=>{
    if(applying)return;
    const next=newEffect(choose.value as RasterEffect);
    if(intent==='fresh'){
      remember();session=null;steps=[next];selected=0;
    }else if(intent==='append'&&steps.length<8){
      if(result&&result.capture.valid()&&result.pixels.byteLength<=64*1024*1024){
        const {pixels,capture}=result;
        prefix={capture,steps:[...steps],source:new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.length)};
      }
      selected=steps.push(next)-1;
    }else steps[selected]=next;
    intent='replace';more.open=permanent.open=false;invalidate();refresh();details.show(true);details.body.scrollTop=0;
  };
  const add=button('＋ 効果を追加',()=>showList('append'),status);
  const count=document.createElement('span');
  const fresh=button('すべて置き換える',()=>{more.open=false;showList('fresh');},status);
  async function openSaved(){
    if(applying||running)return;
    const ticket=revision,capture=await api.capture(true);
    if(ticket!==revision||!panel.open||!panel.checkVisibility()||!capture.valid())return;
    if(steps.length)remember();
    more.open=false;session=capture;steps=[...capture.steps];selected=steps.length-1;
    invalidate(false);refresh();
    details.show(true);details.body.scrollTop=0;
    status.textContent=capture.name+'の効果設定を開きました。';
  }
  const edit=button('保存した設定を開く',openSaved,status);
  const revisit=button('直前の効果を再調整',openSaved,status);
  revisit.className='fx-revisit';revisit.hidden=true;
  const compare=button('前後を比較',async()=>{
    if(applying)return;
    const ready=await calculate();if(!ready)return;
    const {capture}=ready;
    showPreview(before,capture.source,capture.width,capture.height);
    const enabled=steps.filter(step=>step.enabled);
    if(enabled.length===1&&enabled[0]?.kind==='median'&&enabled[0].values[2])display.value='highlight';
    drawComparison();
    lastCompared=capture;after.hidden=false;comparison.hidden=false;
    status.textContent=capture.name+'の比較。選択範囲がある場合はその内側を編集します。';
  },status);
  before.style.touchAction='none';
  function sampleImage(event:PointerEvent){
    if(!curve||!lastCompared)return;
    const bounds=before.getBoundingClientRect();
    const x=Math.min(before.width-1,Math.max(0,Math.floor((event.clientX-bounds.left)*before.width/bounds.width)));
    const y=Math.min(before.height-1,Math.max(0,Math.floor((event.clientY-bounds.top)*before.height/bounds.height)));
    const value=before.getContext('2d')?.getImageData(x,y,1,1).data;
    if(value)curve.inspect(value);
  }
  before.onpointerdown=event=>{
    if(!curve||!lastCompared||event.button!==0)return;
    sampleImage(event);samplePointer={id:event.pointerId,y:event.clientY};before.setPointerCapture(event.pointerId);
    curve.drag(event,null);
  };
  before.onpointermove=event=>{
    if(samplePointer?.id===event.pointerId)curve?.drag(event,event.clientY-samplePointer.y);
    else sampleImage(event);
  };
  before.onlostpointercapture=()=>{samplePointer=null;curve?.release();};
  const cancel=button('変更を取り消す',()=>{invalidate(false);status.textContent='計算を中止しました。';},status);
  cancel.disabled=true;
  const bake=button('効果を画素に固定',async()=>{
    if(applying||running)return;
    if(!await api.bake(false))return;
    session=null;invalidate(false);status.textContent='現在の見た目を画素として固定しました。';
  },status);
  const bakeCopy=button('元を残して固定コピーを作る',async()=>{
    if(applying||running||!await api.bake(true))return;
    session=null;invalidate(false);status.textContent='元の効果を保ち、同じ画素の非表示コピーを作りました。';
  },status);
  const bakeComposite=button('マスク・合成を含めて外観を固定',async()=>{
    if(applying||running||!await api.bake(true,true))return;
    session=null;invalidate(false);status.textContent='作品全体の外観を固定したコピーを作りました。';
  },status);
  const preserve=button('元を複製して適用',async()=>{
    if(applying||!draft.dirty())return;
    backup=true;
    try{await draft.finish();status.textContent='適用前の画像を非表示のレイヤーに残しました。';}
    finally{backup=false;}
  },status);
  const asLayer=button('調整レイヤーへ',async()=>{
    const value=steps[0];
    if(!value||applying||!draft.dirty())return;
    invalidate(false);session=null;details.show(false);
    await api.asAdjustment(value);
  },status);
  explainAccess(preserve,()=>({message:'先に効果を選んでください'}));
  explainAccess(cancel,()=>({message:'取り消すプレビューがありません'}));
  function syncChoices(){
    const value=steps[0];
    preserve.disabled=!draft.dirty();
    asLayer.hidden=!draft.dirty()||!!session||steps.length!==1||!value||!!value.mask||
      !!value.resource||!!(value.blend&&value.blend!=='normal')||!ADJUSTMENT_KINDS.some(k=>k===value.kind);
  }
  document.addEventListener('illustro-draft-change',()=>{syncChoices();permanent.hidden=draft.dirty()||applying;});
  const more=document.createElement('details'),menu=document.createElement('summary');
  menu.textContent='…';menu.ariaLabel='フィルターの設定';more.append(menu,fresh,edit,restore);
  controls.append(pick,adjust,more);
  const tail=document.createElement('div');tail.className='box-actions';tail.append(add,count);
  const actions=document.createElement('div');actions.className='box-actions';
  const permanent=document.createElement('details');permanent.className='fx-fine';
  permanent.innerHTML='<summary>効果の固定・統合</summary>';permanent.append(bakeCopy,bake,bakeComposite);
  actions.append(compare);
  const confirmation=document.createElement('div');confirmation.className='tool-confirmation-actions';
  confirmation.append(preserve,asLayer);
  const results=document.createElement('section');results.className='tool-comparison-results';
  const resultsTitle=document.createElement('h4');resultsTitle.textContent='補正の前後を見比べる';
  results.setAttribute('aria-label',resultsTitle.textContent);
  results.append(resultsTitle,comparison);
  const note=document.createElement('small');
  note.textContent='適用後に同じ層へ描くと再編集できません。「元を複製して適用」で適用前の画像を残せます。';
  function syncMenu(){
    controls.classList.toggle('fx-idle',!steps.length);
    const owner=steps.length?details.body:panel;
    if(status.parentElement!==owner){if(steps.length)confirmation.before(status);else panel.append(status);}
    if(!panel.open)return;
    const saved=api.hasSaved();
    revisit.hidden=!saved||!!steps.length;
    edit.hidden=!saved||!steps.length;
    more.hidden=!steps.length&&edit.hidden&&restore.hidden;
    bakeCopy.hidden=bake.hidden=!saved;
    permanent.hidden=draft.dirty();
  }
  function browse(update=true){
    if(update)syncMenu();intent='replace';
    if(gallery.list.hidden)gallery.open(steps[selected]?.kind);
  }
  more.addEventListener('toggle',()=>{if(more.open)syncMenu();});
  panel.append(title,revisit,controls,recipe,tail,gallery.jump,gallery.list,permanent,note);
  details.body.append(hold.button,results,parameters,actions,status,confirmation);
  panel.addEventListener('toggle',()=>{
    if(!panel.open){stopPlacement();details.show(false);gallery.close();}
    else if(!steps.length)browse();
    else if(draft.dirty()&&!result)schedulePreview();
  });
  // Keep one group in view, including when entered from the command menu.
  host.addEventListener('toggle',event=>{
    const group=event.target;
    if(!(group instanceof HTMLDetailsElement)||group.parentElement!==host||!group.open)return;
    for(const other of host.querySelectorAll<HTMLDetailsElement>(':scope > details[open]')){
      if(other!==group)other.open=false;
    }
    if(host.checkVisibility())group.scrollIntoView({block:'nearest',behavior:motionAllowed()?'smooth':'instant'});
  },true);
  function syncTarget(){
    if(!panel.open||draft.dirty()||applying)return;
    if(session&&!session.valid()){
      session=null;previous=null;steps=[];selected=0;invalidate(false,true);refresh();
    }else if(!steps.length)syncMenu();
  }
  new MutationObserver(()=>{
    if(panel.open&&host.checkVisibility())syncTarget();
  }).observe(document.getElementById('canvas')!,{attributes:true,attributeFilter:['data-revision-id','data-selected-layer-id']});
  document.addEventListener('illustro:panel-jump',e=>{
    if((e as CustomEvent<string>).detail!=='effectsBox')return;
    if(!host.querySelector(':scope > details[open]')){panel.open=true;browse();}
    else syncTarget();
  });

  panel.addEventListener('toggle',()=>{
    if(panel.open||applying||draft.dirty())return;
    // An untouched saved recipe belongs to its pre-filter source. Leaving
    // the steps behind would let a later edit run on already filtered pixels.
    if(session){
      session=null;steps=[];selected=0;previous=null;status.textContent='';refresh();
    }
    invalidate(false);
  });
  host.append(panel);refresh();
  function releaseDocument(){
    // The old surface is already detached. Never clear an overlay on its successor.
    stopPlacement();
    session=null;previous=null;restore.hidden=true;steps=[];selected=0;panel.open=false;refresh();
    gallery.close();
    invalidate(false,true);
    status.textContent='';
  }
  return {releaseDocument,open:(kind?:RasterEffect)=>{
    panel.open=true;
    if(draft.dirty()){details.show(true);return;}
    if(!kind){details.show(false);browse();return;}
    intent='replace';choose.value=kind;
    choose.dispatchEvent(new Event('change',{bubbles:true}));
    focusFrame=requestAnimationFrame(()=>{
      if(pick.checkVisibility()){pick.scrollIntoView({block:'nearest'});pick.focus({preventScroll:true});}
      status.textContent='「'+rasterEffects[kind].label+'」を選択中です。現在の効果に追加できます。';
    });
  }};
}

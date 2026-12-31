import type {ArtworkAccess} from '../artworkAccess';
import {editStudioStroke,previewStroke} from '../interaction/strokeEdit';
import {icon} from './icons';
import {clamp,rgb,hex,fromHex,rgbToHsv,hsvToRgb,type RGB} from '../color/model';

type StrokeHost=Parameters<typeof editStudioStroke>[3]&{
  readonly foreground:RGB;
  open():void;
  correct():void;
  close():void;
};

export function installStrokePanel(access:ArtworkAccess,host:StrokeHost){
  const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
  const strokePage=document.createElement('section');
  strokePage.id='strokePage';strokePage.dataset.toolPanel='stroke';
  strokePage.innerHTML='<h3>この一筆</h3><output role="status"></output><button type="button" data-edit="color" class="stroke-color-swatch" aria-label="この線の色" aria-expanded="false"></button><div class="stroke-color-controls" hidden><div class="stroke-sv-plane" role="group" aria-label="色を選ぶ"><span></span></div><label>色相<input type="range" min="0" max="359" data-stroke-hue aria-label="色相"></label><label>線の色<input type="text" data-stroke-hex maxlength="7" aria-label="一筆の色（16進数）"></label><label>赤<input type="range" min="0" max="255" data-color-channel="r"></label><label>緑<input type="range" min="0" max="255" data-color-channel="g"></label><label>青<input type="range" min="0" max="255" data-color-channel="b"></label><button type="button" data-edit="use-foreground">現在の描画色を使う</button></div><label>不透明度<input type="range" min="0" max="100" step="1" data-unit="%" data-stroke-density aria-label="この一筆の濃さ"><span data-density-value></span></label><div class="stroke-edit-actions"><button type="button" data-edit="close">閉じる</button><button type="button" data-edit="style" hidden>この線に反映</button></div>';
  const strokeSize=document.createElement('input');strokeSize.id="strokeWidth";strokeSize.type='number';strokeSize.step='any';strokeSize.inputMode='decimal';
  const strokeSizeLabel=document.createElement('label');strokeSizeLabel.append('太さ',strokeSize,'px');
  strokePage.querySelector('.stroke-color-controls')!.after(strokeSizeLabel);
  strokeSize.oninput=()=>{if(strokeSize.validity.valid&&Number.isFinite(strokeSize.valueAsNumber))queueStrokeDraft();};
  const channelsDetail=document.createElement('details');
  channelsDetail.innerHTML='<summary>RGB・HEX</summary>';
  strokePage.querySelector('.stroke-color-controls')!.append(channelsDetail);
  for(const input of strokePage.querySelectorAll('[data-stroke-hex],[data-color-channel]'))channelsDetail.append(input.closest('label')!);
  const strokeDensity=strokePage.querySelector<HTMLInputElement>('[data-stroke-density]')!,strokeMessage=strokePage.querySelector('output')!;
  const strokeHex=strokePage.querySelector<HTMLInputElement>('[data-stroke-hex]')!,strokeChannels=[...strokePage.querySelectorAll<HTMLInputElement>('[data-color-channel]')];
  let strokeColor:RGB=rgb(0,0,0),strokeHue=0,strokeSaturation=0;
  const strokePlane=strokePage.querySelector<HTMLElement>('.stroke-sv-plane')!,strokeHueInput=strokePage.querySelector<HTMLInputElement>('[data-stroke-hue]')!;
  let planeDrag:{id:number;color:RGB;hue:number;saturation:number;message:string}|null=null;
  function syncStrokePicker(){
    const hsv=rgbToHsv(strokeColor);
    // Black carries no horizontal coordinate in RGB.
    if(hsv.v>0){strokeSaturation=hsv.s;if(hsv.s>0)strokeHue=hsv.h;}
    strokeHueInput.value=String(Math.round(strokeHue));
    strokePlane.style.setProperty('--stroke-hue',hex(hsvToRgb(strokeHue,1,1)));
    const marker=strokePlane.querySelector('span')!;
    marker.style.left=strokeSaturation*100+'%';marker.style.top=(1-hsv.v)*100+'%';
  }
  function pickStrokePoint(e:PointerEvent){
    if(planeDrag?.id!==e.pointerId||strokeBusy||!displayedStroke)return;
    const bounds=strokePlane.getBoundingClientRect();
    if(!bounds.width||!bounds.height)return;
    strokeSaturation=clamp((e.clientX-bounds.left)/bounds.width);
    const v=clamp((bounds.bottom-e.clientY)/bounds.height);
    setStrokeColor(hsvToRgb(strokeHue,strokeSaturation,v));
  }
  function cancelPlane(){
    if(!planeDrag)return;
    const before=planeDrag;planeDrag=null;
    clearStrokeDraft();
    strokeHue=before.hue;strokeSaturation=before.saturation;
    strokeMessage.textContent=before.message;
    setStrokeColor(before.color);
  }
  strokePlane.onpointerdown=e=>{
    if(planeDrag||!e.isPrimary||e.button!==0||strokeBusy||!displayedStroke)return;
    e.preventDefault();strokePlane.setPointerCapture(e.pointerId);
    planeDrag={id:e.pointerId,color:strokeColor,hue:strokeHue,saturation:strokeSaturation,message:strokeMessage.textContent};
    pickStrokePoint(e);
  };
  strokePlane.onpointermove=pickStrokePoint;
  strokePlane.onpointerup=e=>{
    if(planeDrag?.id!==e.pointerId)return;
    pickStrokePoint(e);planeDrag=null;
  };
  strokePlane.onpointercancel=strokePlane.onlostpointercapture=e=>{if(planeDrag?.id===e.pointerId)cancelPlane();};
  strokeHueInput.addEventListener('input',()=>{strokeHue=Number(strokeHueInput.value);const hsv=rgbToHsv(strokeColor);setStrokeColor(hsvToRgb(strokeHue,hsv.s,hsv.v));});
  function setStrokeColor(value:RGB){strokeColor=value;strokeHex.value=hex(value);strokeChannels.forEach((input,i)=>input.value=String(Math.round([value.r,value.g,value.b][i]!*255)));strokePage.querySelector<HTMLElement>('.stroke-color-swatch')!.style.backgroundColor=hex(value);syncStrokePicker();queueStrokeDraft();}
  function updateStrokeDensity(){strokePage.querySelector('[data-density-value]')!.textContent=strokeDensity.value+'%';queueStrokeDraft();}
  strokeChannels.forEach(input=>input.addEventListener('input',()=>setStrokeColor(rgb(...strokeChannels.map(field=>Number(field.value)/255) as [number,number,number]))));
  strokeHex.addEventListener('change',()=>{const color=fromHex(strokeHex.value);if(color)setStrokeColor(color);else{strokeHex.value=hex(strokeColor);strokeMessage.textContent='色は #RRGGBB の形式で入力してください。';}});
  strokeDensity.addEventListener('input',updateStrokeDensity);
  const strokeMore=document.createElement('details'),strokeFooter=strokePage.querySelector('.stroke-edit-actions')!;
  strokeMore.innerHTML='<summary>その他</summary><button type="button" data-edit="reset">元の線に戻す</button>';
  strokeFooter.before(strokeMore);
  const strokeSwatch=strokePage.querySelector<HTMLButtonElement>('.stroke-color-swatch')!;
  const strokeControls=strokePage.querySelector<HTMLElement>('.stroke-color-controls')!;
  strokeMore.before(strokeSwatch,strokeControls);
  const strokeExample=document.createElement('canvas');strokeExample.width=320;strokeExample.height=56;
  strokeExample.style.cssText='width:100%;height:48px;background:#f1f4f8';strokeSizeLabel.before(strokeExample);
  const resets=[strokeSize,strokeDensity].map(input=>{
   const reset=document.createElement('button');reset.type='button';reset.textContent='開始時';
   reset.onclick=()=>{input.value=input.dataset.start!;input.dispatchEvent(new Event('input',{bubbles:true}));};
   input.parentElement!.append(reset);return reset;
  });
  let initialLineColor='',strokeChanged=false;
  const restoreStrokeColor=document.createElement('button');
  restoreStrokeColor.type='button';restoreStrokeColor.textContent='色を開始時に戻す';
  restoreStrokeColor.onclick=()=>{const value=fromHex(initialLineColor);if(value)setStrokeColor(value);};
  strokeControls.append(restoreStrokeColor);
  function reflectLine(){
   const changes=[strokeSize,strokeDensity].map((input,i)=>{
     const changed=input.value!==input.dataset.start;
     resets[i]!.hidden=!changed;return changed;
   });
   restoreStrokeColor.hidden=initialLineColor===hex(strokeColor);
   strokeChanged=!!displayedStroke&&(changes.some(Boolean)||initialLineColor!==hex(strokeColor));
   strokeMore.querySelector<HTMLElement>('[data-edit=reset]')!.hidden=!strokeChanged;
   strokeFooter.querySelector<HTMLElement>('[data-edit=close]')!.textContent=strokeChanged?'破棄':'閉じる';
   strokeFooter.querySelector<HTMLElement>('[data-edit=style]')!.hidden=!strokeChanged;
   const ctx=strokeExample.getContext('2d')!;
   ctx.clearRect(0,0,320,56);ctx.strokeStyle=hex(strokeColor);ctx.globalAlpha=+strokeDensity.value/100;
   ctx.lineWidth=Math.min(28,Math.max(1,+strokeSize.value));ctx.lineCap='round';
   ctx.beginPath();ctx.moveTo(22,38);ctx.bezierCurveTo(123,-28,155,86,298,19);ctx.stroke();
  }
  for(const [action,name,glyph] of [['separate','別レイヤーに分離','layers'],['guide','線から定規を作成','guide'],['brush','この筆を取り出す','brush']] as const){
   const b=document.createElement('button');b.type='button';b.dataset.edit=action;b.innerHTML=icon(glyph)+name;strokeMore.append(b);
  }
  const correct=document.createElement('button');
  correct.type='button';correct.innerHTML=icon('shape')+'図形に整える';
  correct.onclick=()=>{
    if(displayedStroke!==readCurrentStroke())return;
    if(strokeChanged){strokeMessage.textContent='太さや色の変更を反映するか、元の線に戻してください。';return;}
    clearStrokeDraft();host.correct();
  };
  strokeMore.querySelector('summary')!.after(correct);
  byId('documentBoxBody').append(strokePage);
  let strokeBusy=false,displayedStroke:ReturnType<typeof readCurrentStroke>;
  function readCurrentStroke(){return access.drawing?.correctionStroke;}
  function strokePageActive(){return byId('documentBoxBody').dataset.activeToolPanel==='stroke'&&byId('rightDock').classList.contains('open')&&strokePage.checkVisibility();}
  function readStyle(){
    return {size:strokeSize.valueAsNumber,color:strokeColor,opacity:Number(strokeDensity.value)/100};
  }

  // Keep one running replay and at most one request to read the latest controls.
  // An aborted replay may still own CPU buffers until its current await returns.
  let timer=0,flight:AbortController|null=null,queued=false;
  let shown:ArtworkAccess['drawing']=null;
  function invalidate(){
    clearTimeout(timer);
    flight?.abort();
    queued=false;
  }
  function clearStrokeDraft(){
    invalidate();
    shown?.showStrokeStylePreview(null);
    shown=null;
  }
  function queueStrokeDraft(){
    if(!strokePageActive()||strokeBusy)return;
    reflectLine();
    if(!strokeChanged){clearStrokeDraft();return;}
    invalidate();
    timer=window.setTimeout(()=>{
      if(flight)queued=true;
      else void renderStrokeDraft();
    },140);
  }
  async function renderStrokeDraft(){
    const drawing=access.drawing,source=readCurrentStroke(),doc=access.controller.document;
    if(!drawing||!source||source!==displayedStroke||!strokePageActive()||drawing.busy||strokeBusy)return;
    const head=doc.head,request=new AbortController();
    flight=request;
    const valid=()=>!request.signal.aborted&&strokePageActive()&&!strokeBusy&&access.drawing===drawing&&
      access.controller.document===doc&&doc.head===head&&readCurrentStroke()===source&&!drawing.busy;
    try{
      const result=await previewStroke(doc,source,readStyle(),request.signal,valid);
      if(!valid())return;
      if(result==='unchanged'){clearStrokeDraft();return;}
      if(result){
        drawing.showStrokeStylePreview(result);
        shown=drawing;
        strokeMessage.textContent='仮表示中・確定すると保存されます';
      }
    }catch{
      if(valid())strokeMessage.textContent='仮表示できませんでした。確定で反映できます。';
    }finally{
      flight=null;
      if(queued){queued=false;queueStrokeDraft();}
    }
  }
  function syncStrokePage(){
   if(!strokePageActive()){clearStrokeDraft();return;}if(strokeBusy)return;
   const line=readCurrentStroke();
   if(displayedStroke!==line||!line){
     planeDrag=null;strokeSaturation=0;
     clearStrokeDraft();displayedStroke=line;strokeMessage.textContent=line?access.controller.document.root.getLayer(line.layer).name:'編集できる一筆がありません';
     const preset=line?.record.version===3?line.record.foundation:line?.record.preset;
     if(line?.record.version===3){
       const brush=line.record.foundation;strokeSize.value=String(brush.size);
       strokeSize.min=String(brush.limits.size[0]);strokeSize.max=String(brush.limits.size[1]);
     }
     strokeSizeLabel.hidden=line?.record.version!==3;
     strokeDensity.value=String(Math.round((preset?.opacity??1)*100));
     strokeSize.dataset.start=strokeSize.value;strokeDensity.dataset.start=strokeDensity.value;
     const color=preset?.color;initialLineColor=color?hex(rgb(color[0]!,color[1]!,color[2]!)):'#000000';setStrokeColor(color?rgb(color[0]!,color[1]!,color[2]!):rgb(0,0,0));
     strokeDensity.dispatchEvent(new Event('input',{bubbles:true}));
   }
   for(const b of strokePage.querySelectorAll('button,input'))(b as HTMLButtonElement).disabled=!line;
  }
  function showStrokePage(){
   if(!access.drawing?.correctionStroke)return;
   host.open();byId('documentBoxBody').dataset.activeToolPanel='stroke';
   syncStrokePage();byId('boxStack').scrollTop=0;
  }
  async function applyStrokeEdit(action:string){
   if(strokeBusy||!displayedStroke||displayedStroke!==readCurrentStroke()){syncStrokePage();return;}
   clearStrokeDraft();strokeBusy=true;for(const b of strokePage.querySelectorAll('button,input'))(b as HTMLButtonElement).disabled=true;strokeMessage.textContent='反映中…';
   try{
     const style=readStyle();
     if(action==='style'&&(!strokeSize.validity.valid||!Number.isFinite(style.size)))throw Error('太さを設定範囲内で入力してください。');
     await editStudioStroke(access,action,style,host);
     strokeMessage.textContent=action==='separate'?'分離しました':'反映しました';
   }catch(error){strokeMessage.textContent=error instanceof Error?error.message:String(error);}
   finally{strokeBusy=false;syncStrokePage();}
  }
  strokePage.onclick=e=>{const action=(e.target as Element).closest('button')?.dataset.edit;
   if(action)cancelPlane();
   if(action==='color'){strokeControls.hidden=!strokeControls.hidden;strokeSwatch.ariaExpanded=String(!strokeControls.hidden);return;}
   if(action==='close'){clearStrokeDraft();displayedStroke=undefined;strokeControls.hidden=true;strokeSwatch.ariaExpanded='false';host.close();return;}
   if(action==='use-foreground'){setStrokeColor(host.foreground);return;}
   if(action==='reset'){displayedStroke=undefined;syncStrokePage();return;}
   if(action)void applyStrokeEdit(action);
  };
  let strokePageFrame=0;
  new MutationObserver(()=>{
    if(!strokePageFrame)strokePageFrame=requestAnimationFrame(()=>{strokePageFrame=0;syncStrokePage();});
  }).observe(byId('canvas'),{attributes:true,attributeFilter:['data-revision-id']});
  new MutationObserver(()=>{if(!strokePageActive())clearStrokeDraft();}).observe(byId('rightDock'),{attributes:true,attributeFilter:['class','data-panel']});
  new MutationObserver(()=>{if(!strokePageActive())clearStrokeDraft();}).observe(byId('documentBoxBody'),{attributes:true,attributeFilter:['data-active-tool-panel']});
  byId('canvas').closest('.surface')?.addEventListener('pointerdown',clearStrokeDraft,{capture:true});
  function reset(){
    planeDrag=null;
    clearStrokeDraft();
    if(strokePageFrame)cancelAnimationFrame(strokePageFrame);
    strokePageFrame=0;
    displayedStroke=undefined;
  }
  return {show:showStrokePage,reset};
}

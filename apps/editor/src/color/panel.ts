import {measureRows} from '../ui/flowMotion';
import {motion,motionAllowed,playMotion,enterGroup,cancelMotion} from '../ui/motion';
import {currentSwatch,palettePreview} from './palettePreview';
import {installWorkspaceDetails} from '../ui/workspaceDetails';
import {icon} from '../ui/icons';
import {uiLocale} from '../ui/language';
import {installGamutPicker} from './gamutPicker';
import {installOrbitPicker} from './orbit';
import {installHarmonyTools} from './harmony';
import {ORBIT_WHEEL,orbitHuePaths} from './orbitGeometry';
import {ForegroundColor,exportPalette,clamp,hex,fromHex,hslToRgb,hsvToRgb,rgb,rgbToHsl,rgbToHsv,type RGB,type ColorSource} from './model';
import {appChoose,showEditorDialog} from '../ui/appDialogs';

const hueNames=['赤','オレンジ','黄','黄緑','緑','青緑','水色','青','紫','赤紫','赤'];
const hueNamesEn=['red','orange','yellow','yellow-green','green','teal','cyan','blue','purple','magenta','red'];
const hueLimits=[15,43,66,93,148,182,214,252,292,342,361];

const id=<T extends HTMLElement>(name:string)=>document.getElementById(name) as T;
const button=(label:string,action:string,cls='')=>'<button type="button" class="'+cls+'" data-color-action="'+action+'">'+label+'</button>';

export function colorSettingsMarkup(){
 return '<div id="workspaceColorSettings"></div>'+
 '<div class="c04-secondary-color"><label>背景の色 <input id="c04BackgroundColor" type="color" value="#FFFFFF" aria-label="背景色を選ぶ"></label><button id="c04SwapColor" type="button">描画色と交換</button></div>'+
 '<button type="button" id="openEyedropperSettings">スポイトの設定</button>';
}
export function colorMarkup():string {
 const arcs=orbitHuePaths();
 return '<div class="color-workbench">'+
 '<div class="color-current" aria-label="現在の色">'+
  '<button id="colorCurrent" class="color-chip" type="button" aria-label="現在の色"></button>'+
  '<div class="color-describe"><strong>現在の色</strong><output id="colorCode">#1F2633</output><small id="colorName"></small></div>'+
 '</div>'+
 '<div class="color-mode-switch" role="tablist" aria-label="カラーウィンドウ">'+
  '<button type="button" id="colorShowColor" role="tab" aria-controls="colorScreen" aria-selected="true" tabindex="0">カラー</button>'+
  '<button type="button" id="colorShowPalette" role="tab" aria-controls="colorPaletteScreen" aria-selected="false" tabindex="-1">パレット</button>'+
 '</div>'+
 '<section id="colorScreen" role="tabpanel" aria-labelledby="colorShowColor" class="color-primary">'+
  '<div id="colorOrbitPicker" class="color-orbit-picker" aria-label="オービット色選択">'+
   '<div id="colorOrbitPlane" class="color-orbit-plane" role="group" aria-label="彩度・明るさの調整"><div class="color-orbit-white"></div><div class="color-orbit-black"></div><span id="colorOrbitSvMarker" class="color-orbit-sv-marker" aria-hidden="true"></span></div>'+
   '<canvas id="colorOrbitWheel" class="color-orbit-wheel" role="slider" tabindex="0" width="640" height="320" aria-label="色相。短くタップして表示中の色を選択。円周をなぞって回転、手前は左右スライド" aria-valuemin="0" aria-valuemax="359" aria-valuenow="0"></canvas>'+
   '<svg id="colorOrbitHueBackHit" class="color-orbit-hue-hit color-orbit-hue-back" viewBox="0 0 '+ORBIT_WHEEL.width+' '+ORBIT_WHEEL.height+'" preserveAspectRatio="none" aria-hidden="true">'+
    '<path id="colorOrbitTopArc" d="'+arcs.top+'" fill="transparent"/>'+
   '</svg>'+
   '<canvas id="colorOrbitWheelFront" class="color-orbit-wheel color-orbit-wheel-front" width="640" height="320" aria-hidden="true"></canvas>'+
   '<svg id="colorOrbitHueHit" class="color-orbit-hue-hit color-orbit-hue-front" viewBox="0 0 '+ORBIT_WHEEL.width+' '+ORBIT_WHEEL.height+'" preserveAspectRatio="none" aria-hidden="true">'+
    '<path id="colorOrbitFrontArc" d="'+arcs.front+'" fill="transparent"/>'+
   '</svg>'+
  '</div><p id="colorOrbitHint" class="color-orbit-hint" hidden>タップで色を選び、円周をなぞって回します。</p>'+
  '<div class="paint-color-values">'+
  '<label class="color-hex-label" for="colorHex"><span>カラーコード</span><input id="colorHex" maxlength="7" spellcheck="false" inputmode="text" autocomplete="off" aria-describedby="colorHexError" value="#1F2633"></label>'+
  '<small id="colorHexError" class="color-error" role="status"></small>'+
  '<div role="tablist" class="color-models" aria-label="色の数値形式">'+
   ['HSV','RGB','HSL'].map((m,i)=>'<button type="button" id="colorModel'+m+'" role="tab" aria-controls="colorValueChannels" aria-selected="'+(i===0)+'" tabindex="'+(i===0?0:-1)+'" value="'+m+'">'+m+'</button>').join('')+
  '</div><div id="colorValueChannels" role="tabpanel" aria-labelledby="colorModelHSV" class="color-value-channels"></div>'+
  '<div class="c04-color-opacity"><label for="c04ColorOpacity">不透明度</label><input id="c04ColorOpacity" type="range" data-unit="%" min="0" max="100" step="1" value="100" aria-label="描画色の不透明度"><input id="c04ColorOpacityNumber" type="number" min="0" max="100" step="1" value="100" aria-label="描画色の不透明度の数値"></div><small id="c04ColorOpacityStatus" role="status"></small>'+
  '</div></section>'+
  '<dialog id="colorEyedropperOptions" class="color-sample-options" aria-labelledby="eyedropperSettingsTitle"><h3 id="eyedropperSettingsTitle">スポイトの設定</h3><div class="color-detail-inner">'+
   '<label class="color-sample-source" for="colorSampleSource">取得する場所<select id="colorSampleSource"><option value="composite">見えている絵全体</option><option value="layer">選んでいるレイヤー</option><option value="specific">指定したレイヤー</option></select></label>'+
   '<label class="color-sample-source" id="colorSampleLayerLabel" hidden>取得するレイヤー<select id="colorSampleLayerId"></select></label>'+
   '<label class="color-sample-source">取得する範囲<select id="colorSampleDiameter"><option value="1">1画素（点）</option><option value="3">3×3画素の平均</option><option value="5">5×5画素の平均</option></select></label>'+
   '<label class="color-sample-source">透明の扱い<select id="colorSampleTransparency"><option value="skip">透明な画素は除外</option><option value="keep">透明も平均に含める</option><option value="white">白背景上の見た目</option></select></label>'+
   '<output id="colorSampleActiveSummary" class="color-sample-current" role="status" aria-live="polite">現在の採色元: 見えている作品全体</output>'+
   '<button id="referenceSampleOpen" type="button">参考画像から色を取る</button><small>作品の補助線・選択枠・色覚確認表示は採色に含めません。</small>'+
  '</div><form method="dialog"><button type="submit">閉じる</button></form></dialog>'+
 '<section id="colorPaletteScreen" role="tabpanel" aria-labelledby="colorShowPalette" class="color-palette-screen" hidden>'+
  '<div class="color-section-header">'+button('＋ 色を追加','add-current','color-add-button')+'</div>'+
  '<label for="colorPaletteSelect" class="color-palette-choice"><select id="colorPaletteSelect" aria-label="使うパレット"></select></label>'+
  '<div id="colorPaletteList" class="color-swatch-grid color-favorites-grid" role="group" aria-label="カラーパレット"></div>'+
  '<div class="color-section-header color-history-heading"><h3>最近の色</h3>'+button('履歴を消去','clear-history')+'</div>'+
  '<div id="colorHistoryList" class="color-swatch-grid color-history-strip" role="group" aria-label="カラー履歴"></div>'+
  '<details id="colorPaletteTools" class="color-disclosure color-manage"><summary>パレット管理</summary><div class="color-detail-inner">'+
   '<div class="color-palette-actions">'+button('新規作成','new-palette')+button('名前の変更','rename-palette')+'</div>'+
   '<div class="color-palette-actions">'+button('書き出す','export-palette')+button('読み込む','import-palette')+'</div>'+
  '<label class="c04-palette-folder-label">整理用フォルダー名<input id="c04PaletteFolder" type="text" maxlength="80" placeholder="例：背景・人物・資料"></label>'+
   '<input type="file" id="colorPaletteFile" accept=".json,application/json" hidden>'+
   '<p class="color-help">色の並べ替え・削除</p><div id="colorPaletteManageList" class="color-manage-grid" role="group" aria-label="パレットの色の並べ替え・削除"></div>'+
   '<small id="colorPaletteError" class="color-error" role="status"></small>'+
  '</div></details>'+
 '</section>'+
 '<div class="color-palette-notice" id="colorActionNotice" role="status" aria-live="polite"></div>'+
 '<dialog id="colorPaletteDialog" class="color-palette-dialog" aria-labelledby="colorPaletteDialogTitle"><form id="colorPaletteForm"><h3 id="colorPaletteDialogTitle">新しいパレット</h3><label for="colorPaletteName">パレットの名前<input id="colorPaletteName" type="text" maxlength="80" required autocomplete="off"></label><small id="colorPaletteDialogError" class="color-error" role="alert"></small><div class="color-dialog-actions"><button id="colorPaletteCancel" type="button">やめる</button><button id="colorPaletteConfirm" type="submit">保存</button></div></form></dialog>'+
 '</div>';
}

export function installColorPanel(state:ForegroundColor,options:{fillOpacity?:()=>{opacity:()=>number;setOpacity:(v:number)=>void}|undefined;onPickTool:()=>void,onBrushColor:()=>void,onReferenceSource?:(source:ColorSource)=>Promise<boolean>}){
 const harmony=installHarmonyTools(state);
 let model='HSV' as 'HSV'|'HSL'|'RGB',hueMemory=rgbToHsv(state.current).h;
 // Black RGB cannot encode the selected saturation. Preserve the SV marker
 // coordinate separately when Value reaches zero.
 let saturationMemory=rgbToHsv(state.current).s,orbitStartSaturation=saturationMemory,orbitStartHue=hueMemory;
 const current=id<HTMLElement>('colorCurrent'),code=id<HTMLOutputElement>('colorCode'),name=id<HTMLElement>('colorName'),
hexField=id<HTMLInputElement>('colorHex'),
  notice=id<HTMLElement>('colorActionNotice'),
  colorScreen=id<HTMLElement>('colorScreen'),paletteScreen=id<HTMLElement>('colorPaletteScreen'),
  showColor=id<HTMLButtonElement>('colorShowColor'),showPalette=id<HTMLButtonElement>('colorShowPalette');
 const screenStage=document.createElement('div');screenStage.className='color-swipe-stage';colorScreen.before(screenStage);screenStage.append(colorScreen,paletteScreen);
 const previous=document.createElement('button'),pick=document.createElement('button');
 previous.type=pick.type='button';previous.id='previousPaint';pick.id='samplePaint';
 pick.innerHTML=icon('eyedropper');pick.ariaLabel=pick.title='絵から色を拾う';
 pick.onclick=()=>options.onPickTool();
 previous.onclick=()=>state.choose(state.previous,state.sourceFor(state.previous));
 const swap=document.createElement('span');swap.className='paint-swap';
 swap.innerHTML='<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h17l-4-4M21 16H4l4 4"/></svg>';
 previous.append(swap);
 current.after(previous,pick);
 const recent=document.createElement('div');recent.id='recentPaint';recent.role='group';recent.ariaLabel='最近の色';
 screenStage.before(recent);
 const numbers=document.createElement('button');numbers.type='button';numbers.id='colorAdvanced';
 numbers.ariaLabel=numbers.title='配色・色域';numbers.innerHTML=icon('tune');
 pick.after(numbers);
 const advanced=installWorkspaceDetails('配色・色域','colorBox',numbers);
 advanced.body.append(colorScreen.querySelector('.c04-color-harmony')!);
 showColor.title=showColor.ariaLabel='色相環';showColor.innerHTML='<svg viewBox="0 0 24 24" class="ui-icon" aria-hidden="true"><circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="4" fill="none"/></svg>';
 showPalette.title=showPalette.ariaLabel='パレット';showPalette.innerHTML=icon('color');
 const orbitPicker=id<HTMLElement>('colorOrbitPicker');
 const hsvPicker={
  getHue:()=>hueMemory,
  getSv:()=>{const c=rgbToHsv(state.current);return {s:c.v<=1e-7?saturationMemory:c.s,v:c.v};},
  onPreview:(h:number,s:number,v:number)=>{hueMemory=h;saturationMemory=clamp(s);state.preview(hsvToRgb(h,s,v));},
  begin:()=>{orbitStartHue=hueMemory;orbitStartSaturation=saturationMemory;state.begin();},
  commit:()=>state.commit(),cancel:()=>{hueMemory=orbitStartHue;saturationMemory=orbitStartSaturation;state.cancel();},
 };
 const orbit=installOrbitPicker(orbitPicker,hsvPicker);
 let channelEditing=false,editingHex=false;
 const selectScreen=(next:'color'|'palette',focus=false,swiped=false)=>{
  const target=next==='color'?colorScreen:paletteScreen;
  const changed=target.hidden;
  colorScreen.hidden=next!=='color';paletteScreen.hidden=next!=='palette';
  showColor.setAttribute('aria-selected',String(next==='color'));showPalette.setAttribute('aria-selected',String(next==='palette'));
  showColor.tabIndex=next==='color'?0:-1;showPalette.tabIndex=next==='palette'?0:-1;
  if(next==='color')orbit.request();
  if(changed&&!swiped){
   if(screenMotion)resetScreenMotion();
   enterGroup(target,next==='color'?-1:1);
  }
  if(focus)(next==='color'?showColor:showPalette).focus();
 };
 showColor.onclick=()=>selectScreen('color');showPalette.onclick=()=>selectScreen('palette');
 for(const tab of [showColor,showPalette])tab.onkeydown=e=>{
  if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;
  e.preventDefault();selectScreen(e.key==='ArrowRight'||e.key==='End'?'palette':'color',true);
 };
 const effectiveAlpha=()=>options.fillOpacity?.()?.opacity()??state.opacity;
 const changeAlpha=(v:number)=>{
   const fill=options.fillOpacity?.();
   if(fill){fill.setOpacity(v);reflect();}else state.setOpacity(v);
 };
 function reflect(){
  const c=state.current,hsv=rgbToHsv(c),value=hex(c),prior=hex(state.previous);
  if(hsv.v>1e-7){saturationMemory=hsv.s;if(hsv.s>1e-7){
    // Both endpoints are red. Preserve the endpoint chosen on the linear slider.
    if(hueMemory!==360||hsv.h!==0)hueMemory=hsv.h;
  }}
  const displayS=hsv.v<=1e-7?saturationMemory:hsv.s;
  const alpha=effectiveAlpha(),opacity=Math.round(alpha*100);
  const paint=value+Math.round(255*alpha).toString(16).padStart(2,'0');
  document.documentElement.style.setProperty('--current-paint-color',paint);
  for(const target of [document.getElementById('colorPage'),document.getElementById('studioColor')])if(target){
    target.ariaLabel=target.title='描画色 '+value+' ・ '+opacity+'%';
  }
  previous.style.backgroundColor=prior;
  previous.title=previous.ariaLabel=(uiLocale()==='en-US'?'Swap with previous color ':'直前の色と入れ替える ')+prior;
  current.style.backgroundColor='transparent';code.textContent=value;
  const hueIndex=hueLimits.findIndex(limit=>hsv.h<limit);
  const en=uiLocale()==='en-US';
  const roughName=en?(hsv.v<.1?'black':hsv.s<.12?(hsv.v>.93?'white':'gray'):
    (hsv.v<.37?'dark ':hsv.s<.37&&hsv.v>.7?'pale ':'')+(hueNamesEn[hueIndex]??'red')):
    (hsv.v<.1?'黒':hsv.s<.12?(hsv.v>.93?'白':'グレー'):
    (hsv.v<.37?'暗い':hsv.s<.37&&hsv.v>.7?'淡い':'')+(hueNames[hueIndex]??'赤'));
  name.textContent=(en?'Approx. ':'目安：')+roughName;
  current.setAttribute('aria-label',en?'Current color '+roughName+' (approx.) '+value:'現在の色 '+roughName+'（目安） '+value);
  id<HTMLInputElement>('c04BackgroundColor').value=hex(state.background);
  const alphaSlider=id<HTMLInputElement>('c04ColorOpacity');
  alphaSlider.value=String(opacity);
  alphaSlider.style.setProperty('--opacity-color',value);
  const opacityNumber=id<HTMLInputElement>('c04ColorOpacityNumber');
  if(document.activeElement!==opacityNumber)opacityNumber.value=String(opacity);
  id<HTMLElement>('colorBoxSummary').textContent=value;
  orbit.reflect(hueMemory,displayS,hsv.v);
  if(document.activeElement!==hexField)hexField.value=value;
  if(!channelEditing)updateChannels();
  // Preview can fire on every pointer move. Touch only chips whose selected
  // state actually changes; avoid walking 2×256 palette controls each move.
  const nextHex=value;
  if(nextHex!==selectedChipHex){
    for(const chips of [paletteChips,historyChips]){
      for(const chip of chips.get(selectedChipHex)??[])chip.ariaPressed='false';
      for(const chip of chips.get(nextHex)??[])chip.ariaPressed='true';
    }
    selectedChipHex=nextHex;
  }
  options.onBrushColor();
 }
 const opacityRange=id<HTMLInputElement>('c04ColorOpacity'),opacityNumeric=id<HTMLInputElement>('c04ColorOpacityNumber'),
   opacityStatus=id<HTMLElement>('c04ColorOpacityStatus');
 opacityRange.oninput=()=>{changeAlpha(Number(opacityRange.value)/100);opacityStatus.textContent='';};
 const finishOpacity=()=>{
  if(!opacityNumeric.validity.valid||!Number.isFinite(opacityNumeric.valueAsNumber)){
    opacityStatus.textContent='0〜100の数字を入力してください。';
    return false;
  }
  const value=opacityNumeric.valueAsNumber/100;
  if(value!==effectiveAlpha())changeAlpha(value);
  opacityStatus.textContent='';
  return true;
 };
 opacityNumeric.onchange=finishOpacity;
 opacityNumeric.onblur=()=>{opacityNumeric.value=String(Math.round(effectiveAlpha()*100));};
 opacityNumeric.onkeydown=event=>{
  if(event.key==='Enter'){event.preventDefault();if(finishOpacity())opacityNumeric.blur();}
  if(event.key==='Escape'){event.preventDefault();opacityNumeric.value=String(Math.round(effectiveAlpha()*100));opacityStatus.textContent='';opacityNumeric.blur();}
 };
 current.onclick=()=>id<HTMLElement>('colorOrbitWheel').focus({preventScroll:true});
 id<HTMLInputElement>('c04BackgroundColor').onchange=event=>{const next=fromHex((event.target as HTMLInputElement).value);if(next)state.setBackground(next);};
 id<HTMLButtonElement>('c04SwapColor').onclick=()=>state.swapBackground();
 const commitHex=()=>{if(!editingHex)return;const parsed=fromHex(hexField.value);
  if(!parsed){id('colorHexError').textContent='#の後に6桁の英数字を入力してください。';if(document.activeElement!==hexField){editingHex=false;state.cancel();hexField.value=hex(state.current);}return;}
  editingHex=false;id('colorHexError').textContent='';state.commit(parsed);
 };
 hexField.addEventListener('focus',()=>{editingHex=true;state.begin();});
 hexField.addEventListener('input',()=>{const c=fromHex(hexField.value);if(c){id('colorHexError').textContent='';state.preview(c);}});
 hexField.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();editingHex=false;state.cancel();hexField.value=hex(state.current);id('colorHexError').textContent='';hexField.blur();}else if(e.key==='Enter'){e.preventDefault();commitHex();hexField.blur();}});
 hexField.addEventListener('blur',commitHex);
 // Use inverse 45-degree rotation for the ibisPaint-style HSB diamond.
 const models=[...document.querySelectorAll<HTMLButtonElement>('.color-models [role=tab]')];
 const channels=id<HTMLElement>('colorValueChannels');
 const selectModel=(next:typeof model,focus=false,swiped=false)=>{
  if(next!==model&&!swiped){
   modelMotion?.cancel();modelMotion=null;modelStage.classList.remove('swiping');
   enterGroup(channels,Math.sign(models.findIndex(t=>t.value===next)-models.findIndex(t=>t.value===model)));
  }
  model=next;
  for(const tab of models){
   const selected=tab.value===model;
   tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;
   if(selected){channels.setAttribute('aria-labelledby',tab.id);if(focus)tab.focus();}
  }
  renderChannels();
 };
 for(const [index,tab] of models.entries()){
  tab.onclick=()=>selectModel(tab.value as typeof model);
  tab.onkeydown=event=>{
   const key=event.key;
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(key))return;
   event.preventDefault();
   const at=key==='Home'?0:key==='End'?models.length-1:(index+models.length+(key==='ArrowRight'?1:-1))%models.length;
   selectModel(models[at]!.value as typeof model,true);
  };
 }
 // Horizontal gestures claim only non-editing regions, after direction lock.
 // The surface follows the pointer in the same frame; vertical scrolling,
 // the orbit wheel, swatches, and sliders retain their existing gestures.
 function swipe(area:HTMLElement,handlers:{allowed:(step:number)=>boolean;move:(dx:number,step:number)=>void;end:(step:number,commit:boolean)=>void},nested=false){
  let g:{id:number;x:number;y:number;dx:number;step:number;active:boolean;time:number}|null=null;
  let suppressUntil=0;
  area.addEventListener('pointerdown',e=>{
   if(g||!e.isPrimary||e.button!==0||!(e.target instanceof Element))return;
   // A new intentional gesture may interrupt a still-running slide.
   // Finish the visual transition before measuring the new gesture.
   if(nested&&screenMotion)resetScreenMotion();
   if(e.target.closest('input,select,textarea,.workspace-choice,.workspace-options,.color-swatch,.color-orbit-picker,.color-history-strip,dialog,[data-key]'))return;
   if(!nested&&e.target.closest('.color-models,.color-value-channels'))return;
   if(e.target.closest('button:not([role=tab]),summary'))return;
   g={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,step:0,active:false,time:performance.now()};
  });
  const move=(e:PointerEvent)=>{
   if(!g||e.pointerId!==g.id)return;
   const dx=e.clientX-g.x,dy=e.clientY-g.y;
   if(!g.active){
    if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){g=null;return;}
    if(Math.abs(dx)<8||Math.abs(dx)<Math.abs(dy)*1.25)return;
    g.active=true;
    try{area.setPointerCapture(e.pointerId);}catch{/* pointer already cancelled */}
   }
   e.preventDefault();e.stopPropagation();
   const step=dx<0?1:-1;g.dx=dx;g.step=step;
   handlers.move(handlers.allowed(step)?dx:dx*.18,step);
  };
  const finish=(e:PointerEvent,cancel=false)=>{
   if(!g||g.id!==e.pointerId)return;const previous=g;g=null;
   if(!previous.active)return;
   e.preventDefault();e.stopPropagation();suppressUntil=performance.now()+320;
   const distance=Math.abs(previous.dx),fast=distance/Math.max(1,performance.now()-previous.time)>.45;
   handlers.end(previous.step,!cancel&&handlers.allowed(previous.step)&&(distance>Math.min(72,area.clientWidth*.22)||(fast&&distance>28)));
   if(area.hasPointerCapture(e.pointerId))area.releasePointerCapture(e.pointerId);
  };
  area.addEventListener('pointermove',move);
  area.addEventListener('pointerup',e=>finish(e));
  area.addEventListener('pointercancel',e=>finish(e,true));
  // Touch implicitly captures the tab itself; moving capture to the swipe
  // surface must not cancel the gesture when the child's loss bubbles up.
  area.addEventListener('lostpointercapture',e=>{if(e.target===area)finish(e,true);});
  document.addEventListener('pointerup',e=>{if(g&&g.id===e.pointerId&&!g.active)g=null;});
  document.addEventListener('pointercancel',e=>{if(g&&g.id===e.pointerId&&!g.active)g=null;});
  area.addEventListener('click',e=>{if(performance.now()<suppressUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
 }
 const activeScreen=()=>colorScreen.hidden?paletteScreen:colorScreen;
 let screenMotion:Animation|null=null;
 const resetScreenMotion=()=>{
  screenMotion?.cancel();screenMotion=null;
  for(const s of [colorScreen,paletteScreen]){s.style.removeProperty('transform');s.removeAttribute('data-swipe-preview');s.inert=false;}
  screenStage.classList.remove('swiping');
 };
 const screenAllowed=(step:number)=>step===1?!colorScreen.hidden:!paletteScreen.hidden;
 swipe(showColor.closest<HTMLElement>('#colorBoxBody')!,{
  allowed:screenAllowed,
  move:(dx,step)=>{
   if(screenMotion)resetScreenMotion();
   cancelMotion(activeScreen(),'group');
   const current=activeScreen(),next=current===colorScreen?paletteScreen:colorScreen,w=screenStage.clientWidth;
   screenStage.classList.add('swiping');const offset=Math.max(-w,Math.min(w,dx));
   current.style.transform='translateX('+offset+'px)';
   if(screenAllowed(step)){next.dataset.swipePreview='';next.inert=true;next.style.transform='translateX('+(offset+step*w)+'px)';if(next===colorScreen)orbit.request();}
   else{next.removeAttribute('data-swipe-preview');next.style.removeProperty('transform');next.inert=false;}
  },
  end:(step,commit)=>{
   const current=activeScreen(),next=current===colorScreen?paletteScreen:colorScreen;
   const from=(commit?next:current).style.transform||'translateX(0px)';
   resetScreenMotion();
   if(commit)selectScreen(next===colorScreen?'color':'palette',false,true);
   if(!motionAllowed())return;
   const target=activeScreen();screenStage.classList.add('swiping');
   const flight=playMotion(target,'swipe',[{transform:from},{transform:'none'}],
    {duration:motion.shift,easing:motion.settle});
   if(!flight){screenStage.classList.remove('swiping');return;}
   screenMotion=flight;
   flight.onfinish=flight.oncancel=()=>{
    if(screenMotion!==flight)return;
    screenMotion=null;screenStage.classList.remove('swiping');
   };
  }
 });
 const modelTabs=models[0]!.parentElement!;
 let modelMotion:Animation|null=null;
 const cycle=(step:number)=>selectModel(models[(models.findIndex(t=>t.value===model)+step+models.length)%models.length]!.value as typeof model,false,true);
 const modelStage=document.createElement('div');modelStage.className='color-model-swipe-stage';channels.before(modelStage);modelStage.append(channels);
 const preview=document.createElement('div');preview.className='color-model-preview';preview.hidden=true;preview.inert=true;preview.ariaHidden='true';modelStage.append(preview);
 let previewModel='';
 const modelHandlers={
  allowed:(_step:number)=>true,
  move:(dx:number,step:number)=>{
   modelMotion?.cancel();modelMotion=null;cancelMotion(channels,'group');
   const next=models[(models.findIndex(t=>t.value===model)+step+models.length)%models.length]!.value as typeof model,w=modelStage.clientWidth;
   const offset=Math.max(-w,Math.min(w,dx));
   if(previewModel!==next){previewModel=next;const v=values(next);preview.replaceChildren(...channelDef(next).map(([,label,max],i)=>{
    const row=document.createElement('div');row.className='color-model-preview-row';
    const name=document.createElement('span');name.textContent=label;
    const value=document.createElement('span');value.textContent=String(Math.round(v[i]!*10)/10);
    const bar=document.createElement('i');bar.style.setProperty('--channel-progress',String(clamp(v[i]!/max)*100)+'%');
    row.append(name,value,bar);return row;
   }));}
   modelStage.classList.add('swiping');preview.hidden=false;channels.style.transform='translateX('+offset+'px)';preview.style.transform='translateX('+(offset+step*w)+'px)';
  },
  end:(step:number,commit:boolean)=>{
   const from=(commit?preview:channels).style.transform||'translateX(0px)';
   preview.hidden=true;channels.style.removeProperty('transform');preview.style.removeProperty('transform');previewModel='';
   if(commit)cycle(step);
   modelStage.classList.remove('swiping');
   if(!motionAllowed())return;
   modelStage.classList.add('swiping');
   const flight=playMotion(channels,'swipe',[{transform:from},{transform:'none'}],
    {duration:motion.shift,easing:motion.settle});
   if(!flight){modelStage.classList.remove('swiping');return;}
   modelMotion=flight;
   flight.onfinish=flight.oncancel=()=>{
    if(modelMotion!==flight)return;
    modelMotion=null;modelStage.classList.remove('swiping');
   };
  }
 };
 swipe(modelTabs,modelHandlers,true);swipe(channels,modelHandlers,true);
 const channelDef=(format:typeof model=model)=>format==='RGB'?[['R','R',255],['G','G',255],['B','B',255]] as const:format==='HSL'?[['H','色相',360],['S','彩度',100],['L','明るさ',100]] as const:[['H','色相',360],['S','彩度',100],['V','明るさ',100]] as const;
 const values=(format:typeof model=model)=>{const c=state.current,hsv=rgbToHsv(c),hsl=rgbToHsl(c);return format==='RGB'?[c.r*255,c.g*255,c.b*255]:format==='HSL'?[hueMemory,hsl.s*100,hsl.l*100]:[hueMemory,(hsv.v<=1e-7?saturationMemory:hsv.s)*100,hsv.v*100];};
 function previewValue(index:number,value:number){
  if(!Number.isFinite(value))return false;const defs=channelDef();if(value<0||value>defs[index]![2])return false;
  const v=values();v[index]=value;if(model!=='RGB'&&index===0)hueMemory=value;
  if(model==='HSV'&&index===1)saturationMemory=value/100;
  state.preview(model==='RGB'?rgb(v[0]!/255,v[1]!/255,v[2]!/255):model==='HSL'?hslToRgb(v[0]!,v[1]!/100,v[2]!/100):hsvToRgb(v[0]!,v[1]!/100,v[2]!/100));return true;
 }
 function renderChannels(){
  channels.replaceChildren();channelDef().forEach(([,label,max],i)=>{
   const row=document.createElement('div');row.className='color-value-row';
   row.innerHTML='<label for="colorSlider'+i+'">'+label+'</label><input type="range" id="colorSlider'+i+'" min="0" max="'+max+'" step="0.1" data-unit="'+(model==='RGB'?'':i===0?'°':'%')+'" aria-label="'+label+'のスライダー"><input type="number" id="colorNumber'+i+'" min="0" max="'+max+'" step="0.1" aria-label="'+label+'の数値">';
   channels.append(row);const slider=id<HTMLInputElement>('colorSlider'+i),number=id<HTMLInputElement>('colorNumber'+i);
   // Hue is a direction on the wheel even when the current color is gray.
   // Draw the guide once. The actual saturation and value are unchanged.
   if(i===0&&model!=='RGB')slider.style.setProperty('--channel-ramp','linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)');
   slider.onpointerdown=()=>state.begin();slider.oninput=()=>{state.begin();previewValue(i,Number(slider.value));};
   slider.onchange=()=>state.commit();slider.onpointercancel=()=>state.cancel();
   number.onfocus=()=>{channelEditing=true;state.begin();};
   number.oninput=()=>{number.setCustomValidity('');if(number.value!==''&&number.validity.valid){if(!channelEditing){channelEditing=true;state.begin();}previewValue(i,Number(number.value));}};
   const finish=()=>{if(!channelEditing)return;const n=Number(number.value);
    if(number.value===''||!Number.isFinite(n)||!number.validity.valid||!previewValue(i,n)){
     if(document.activeElement===number){
      number.setCustomValidity('0〜'+max+'の数字を入力してください。');number.reportValidity();
     }else{number.setCustomValidity('');channelEditing=false;state.cancel();}
     return;
    }number.setCustomValidity('');channelEditing=false;state.commit();
   };
   number.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();channelEditing=false;number.setCustomValidity('');state.cancel();updateChannels();number.blur();}else if(e.key==='Enter'){e.preventDefault();finish();if(!channelEditing)number.blur();}};
   number.onchange=finish;number.onblur=finish;
  });updateChannels();
 }
 function updateChannels(){const v=values();v.forEach((n,i)=>{const s=document.getElementById('colorSlider'+i) as HTMLInputElement|null,f=document.getElementById('colorNumber'+i) as HTMLInputElement|null;if(s){
    s.value=String(n);
    if(i!==0||model==='RGB'){
      const colors=[0,.5,1].map(fraction=>{
        const a=[...v];a[i]=fraction*channelDef()[i]![2];
        return hex(model==='RGB'?rgb(a[0]!/255,a[1]!/255,a[2]!/255):model==='HSL'?hslToRgb(a[0]!,a[1]!/100,a[2]!/100):hsvToRgb(a[0]!,a[1]!/100,a[2]!/100));
      });
      const ramp='linear-gradient(to right,'+colors.join(',')+')';
      if(s.style.getPropertyValue('--channel-ramp')!==ramp)s.style.setProperty('--channel-ramp',ramp);
    }
  }if(f&&document.activeElement!==f)f.value=String(Math.round(n*10)/10);});}
 // HSB/RGB/HSL values are directly visible below the diamond.
 const list=id<HTMLElement>('colorPaletteList'),manager=id<HTMLElement>('colorPaletteManageList'),history=id<HTMLElement>('colorHistoryList'),selector=id<HTMLSelectElement>('colorPaletteSelect');
 const register=paletteScreen.querySelector<HTMLButtonElement>('[data-color-action="add-current"]')!;
 // Keep the relocated button connected when the action handlers are bound below.
 register.parentElement!.remove();list.append(register);
 const paletteTools=id<HTMLDetailsElement>('colorPaletteTools');
 const manage=document.createElement('button');manage.type='button';manage.textContent='…';manage.ariaLabel='パレット管理';
 const choice=selector.parentElement!;
 const bar=document.createElement('div');bar.className='palette-tools-bar';choice.before(bar);
 bar.append(choice,manage);bar.after(paletteTools);
 const previews=palettePreview(state,selector);
 const direct=currentSwatch(state,notice);numbers.after(direct.button);
 paletteTools.querySelector('summary')!.hidden=true;
 manage.ariaExpanded='false';manage.onclick=()=>{paletteTools.open=!paletteTools.open;manage.ariaExpanded=String(paletteTools.open);};
 const older=document.createElement('details');older.innerHTML='<summary>色の履歴</summary>';
 const heading=paletteScreen.querySelector('.color-history-heading')!;
 history.before(older);older.append(heading,history);heading.querySelector('h3')!.remove();
 const clearHistory=document.querySelector<HTMLButtonElement>('[data-color-action="clear-history"]')!;
 const paletteChips=new Map<string,HTMLButtonElement[]>(),historyChips=new Map<string,HTMLButtonElement[]>();
 let chipsByHex=paletteChips,renderedPalette=-1,renderedHistory:RGB[]|undefined;
 let selectedChipHex=hex(state.current),renderedCollectionsVersion=-1;
 function makeChip(color:RGB,label:string,onSelect:()=>void):HTMLButtonElement{
  const b=document.createElement('button');b.type='button';b.className='color-swatch';b.style.backgroundColor=hex(color);b.dataset.hex=hex(color);b.title=label+' '+hex(color);b.setAttribute('aria-label',label+' '+hex(color));b.setAttribute('aria-pressed',String(hex(color)===hex(state.current)));b.onclick=onSelect;
  const key=b.dataset.hex!;const registered=chipsByHex.get(key);
  if(registered)registered.push(b);else chipsByHex.set(key,[b]);
  return b;
 }
 function renderPalette(){
  const reflow=measureRows(list);
  previews();
  chipsByHex=paletteChips;paletteChips.clear();
  selector.replaceChildren(...state.availablePalettes.map(p=>{const op=new Option((p.folder?p.folder+' / ':'')+p.name,p.id);op.selected=p.id===state.paletteId;return op;}));
  const folder=id<HTMLInputElement>('c04PaletteFolder');if(document.activeElement!==folder)folder.value=state.palette.folder??'';
  list.replaceChildren();manager.replaceChildren();
  for(const [i,s] of state.palette.swatches.entries()){
   list.append(makeChip(s.color,'保存した色 '+(i+1)+(s.tags?.length?' タグ: '+s.tags.join('・'):''),()=>state.choose(s.color)));
   const chip=list.lastElementChild as HTMLButtonElement;
   chip.dataset.paletteIndex=String(i);chip.dataset.flowId=s.id;
   let start:PointerEvent|null=null,over:HTMLElement|null=null;
   chip.onpointerdown=e=>{if(e.button===0){start=e;chip.setPointerCapture(e.pointerId);}};
   chip.onpointermove=e=>{
    if(start?.pointerId!==e.pointerId||Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)<5)return;
    over?.classList.remove('palette-drop');
    over=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-palette-index]')??null;
    over?.classList.add('palette-drop');
   };
   chip.onlostpointercapture=chip.onpointercancel=()=>{start=null;over?.classList.remove('palette-drop');over=null;};
   chip.onpointerup=e=>{
    if(start?.pointerId!==e.pointerId||!over)return;
    const delta=Number(over.dataset.paletteIndex)-i;
    if(delta)state.moveSwatch(s.id,delta);
   };
   const cell=document.createElement('div');cell.className='color-swatch-cell';
   cell.append(makeChip(s.color,'保存した色 '+(i+1),()=>state.choose(s.color)));
   for(const [mark,move] of [['◀',-1],['▶',1],['×',0]] as const){
    const b=document.createElement('button');b.className='color-swatch-move';b.type='button';b.textContent=mark;
    b.setAttribute('aria-label',move===0?'色を削除':move<0?'前へ移動':'後へ移動');
    b.disabled=move!==0&&(i+move<0||i+move>=state.palette.swatches.length);
    b.onclick=()=>move===0?state.removeSwatch(s.id):state.moveSwatch(s.id,move);cell.append(b);
   }
   const tags=document.createElement('input');tags.type='text';tags.className='c04-color-tags';
   tags.maxLength=240;tags.placeholder='タグ（カンマ区切り）';tags.value=(s.tags??[]).join(', ');
   tags.setAttribute('aria-label','保存した色 '+(i+1)+' のタグ');
   tags.onchange=()=>state.setSwatchTags(s.id,tags.value.split(/[,、，]+/));
   cell.append(tags);manager.append(cell);
  }
  register.textContent=list.childElementCount?'＋':'この色を登録';register.ariaLabel='この色を登録';
  register.style.setProperty('--current',hex(state.current));list.append(register);
  if(!manager.childElementCount)manager.innerHTML='<span class="color-empty">保存した色はありません。</span>';
  reflow?.();renderedPalette=state.paletteVersion;
 }
 function renderHistory(){
  chipsByHex=historyChips;historyChips.clear();
  older.hidden=!state.history.length;
  recent.replaceChildren(...state.history.slice(0,6).map(c=>makeChip(c,'最近の色',()=>state.choose(c,state.sourceFor(c)))));
  history.replaceChildren(...state.history.map((c,i)=>{
   const source=state.sourceFor(c),chip=makeChip(c,'最近の色 '+(i+1)+(source?'・採色元 '+source.name:''),()=>state.choose(c,source));
   if(!source)return chip;
   const cell=document.createElement('span');cell.style.cssText='display:grid;justify-items:center;gap:2px';
   const details=document.createElement('button');details.type='button';details.textContent='資料';details.setAttribute('aria-label','採色元を確認：'+source.name);
   details.onclick=async()=>{
    const choices=[{value:'close' as const,label:'閉じる'},...(source.assetId&&options.onReferenceSource?[{value:'open' as const,label:'元の参考画像を表示'}]:[])];
    const selected=await appChoose('資料名：'+source.name+'\n出典：'+(source.origin||'記録なし'),choices);
    const notice=id<HTMLElement>('colorActionNotice');
    if(selected==='open'){
     try{if(!await options.onReferenceSource?.(source))notice.textContent='元の資料は現在の作品で利用できません。色はそのまま使えます。';}
     catch{notice.textContent='資料を表示できませんでした。';}
    }
   };
   cell.append(chip,details);return cell;
  }));
  clearHistory.disabled=state.history.length===0;
  if(!history.childElementCount)history.innerHTML='<span class="color-empty">履歴なし</span>';
  renderedHistory=state.history;
 }
 function renderCollections(){
  if(renderedPalette!==state.paletteVersion)renderPalette();
  if(renderedHistory!==state.history)renderHistory();
  selectedChipHex=hex(state.current);
  renderedCollectionsVersion=state.collectionsVersion;
 }
 selector.onchange=()=>state.selectPalette(selector.value);
 id<HTMLInputElement>('c04PaletteFolder').onchange=e=>state.setPaletteFolder((e.target as HTMLInputElement).value);
 const error=id<HTMLElement>('colorPaletteError');
 const dialog=id<HTMLDialogElement>('colorPaletteDialog'),form=id<HTMLFormElement>('colorPaletteForm'),paletteName=id<HTMLInputElement>('colorPaletteName');
 let dialogMode:'new'|'rename'='new';
 function showPaletteDialog(mode:'new'|'rename'){dialogMode=mode;id('colorPaletteDialogTitle').textContent=mode==='new'?'新しいパレットを作る':'パレットの名前を変える';paletteName.value=mode==='new'?'':state.palette.name;id('colorPaletteDialogError').textContent='';showEditorDialog(dialog);paletteName.focus();}
 id<HTMLButtonElement>('colorPaletteCancel').onclick=()=>dialog.close();
 form.onsubmit=e=>{e.preventDefault();try{if(dialogMode==='new')state.createPalette(paletteName.value);else state.renamePalette(paletteName.value);dialog.close();notice.textContent='パレットを更新しました。';}catch(ex){id('colorPaletteDialogError').textContent=ex instanceof Error?ex.message:String(ex);}};
 document.querySelectorAll<HTMLButtonElement>('[data-color-action]').forEach(b=>b.onclick=async()=>{
  const name=b.dataset.colorAction;error.textContent='';notice.textContent='';
  try{
   switch(name){
    case 'eyedropper':options.onPickTool();break;
    case 'add-current':notice.textContent=state.addSwatch()?'今の色を保存しました。':'同じ色が登録されています。';break;
    case 'clear-history':state.clearHistory();notice.textContent='カラー履歴を消去しました。';break;
    case 'new-palette':showPaletteDialog('new');break;
    case 'rename-palette':showPaletteDialog('rename');break;
    case 'export-palette':{const payload=new Blob([exportPalette(state.palette)],{type:'application/json'});const url=URL.createObjectURL(payload),a=document.createElement('a');a.href=url;a.download='illustro-palette.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);break;}
    case 'import-palette':id<HTMLInputElement>('colorPaletteFile').click();break;
   }
  }catch(e){error.textContent=e instanceof Error?e.message:String(e);}
 });
 id<HTMLInputElement>('colorPaletteFile').onchange=async e=>{
  const field=e.target as HTMLInputElement,file=field.files?.[0];field.value='';if(!file)return;
  if(file.size>262144){error.textContent='ファイルが大きすぎます（256KBまで）。';return;}
  try{state.importPalette(await file.text());selectScreen('palette');notice.textContent='パレットを読み込みました。';}catch(ex){error.textContent=ex instanceof Error?ex.message:String(ex);}
 };
 const unsubscribe=state.subscribe(()=>{
  reflect();direct.sync();register.style.setProperty('--current',hex(state.current));
  if(!state.isEditing&&state.collectionsVersion!==renderedCollectionsVersion)renderCollections();
 });
 window.addEventListener('illustro:language-change',reflect);
 renderChannels();reflect();renderCollections();
 const abandonGamut=installGamutPicker(advanced.body,state);
 return {reflect,hsvPicker,destroy:()=>{window.removeEventListener('illustro:language-change',reflect);unsubscribe();abandonGamut();orbit.destroy();harmony.destroy();},showTab:(n:number)=>{selectScreen(n>=2?'palette':'color');if(n===1)selectModel('RGB');}};
}

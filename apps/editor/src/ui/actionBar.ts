import {liveText} from './liveText';
import {installSecondaryPages} from './progressive';
import {installAdaptive} from './adaptive';
import {bindChoices,quickButton,quickPicker} from './quickPicker';
import {installQuickBrush,type QuickBrush} from './quickBrush';
import {installQuickColor,type Picker} from './quickColor';
import type {ForegroundColor,RGB} from '../color/model';
import {icon,type IconName} from './icons';
import type {ShellControl} from './shellBehavior';
import './actionBar.css';
import './adaptive.css';
import './interaction.css';
import './studio.css';
import './instruments.css';
import './contextTools.css';
import './discoverability.css';
import './directTools.css';
import './response.css';
import {enterGroup,motionAllowed} from './motion';
import {followTool} from './panelMotion';
import {installCornerActions} from './cornerActions';

const el=(id:string)=>document.getElementById(id)!;
function button(label:string,glyph:IconName,run:()=>void){
 const b=document.createElement('button');
 b.type='button';b.title=label;b.setAttribute('aria-label',label);
 b.innerHTML=icon(glyph)+'<span>'+label+'</span>';b.onclick=run;
 return b;
}
export function installActionBar(shell:ShellControl,api:{
 run:(id:string)=>void;
 layerInks:()=>readonly RGB[];
 brushes:QuickBrush;colors:ForegroundColor;hsvPicker:Picker;
 read:()=>{ready:boolean;width:number;height:number;name:string;target:string;parent:string;tool:string;brush:string;stroke:boolean;selected:boolean;fill:string|null;pending:boolean;areaReady?:boolean;redoArea?:boolean;straight?:boolean};
}){
 document.body.classList.add('studio');
 const canvas=el('canvasArea');
 const dismiss=button('パネルを閉じる','close',()=>shell.close());
 dismiss.id='studioDismiss';
 const title=el('fileActionsOpen').querySelector('span')!;
 const state=document.createElement('small');state.id='studioSave';state.role='status';
 const save=el('saveState');
 let timeout=0,lastStep='';
 const mirror=()=>{
  const failed=/保存できません|未保存/.test(save.textContent??'');
  if(state.classList.contains('failed')!==failed)state.classList.toggle('failed',failed);
  const step=failed?'':save.dataset.step??(save.dataset.saving==='true'?'保存中':'');
  if(step!==lastStep){
    window.clearTimeout(timeout);lastStep=step;
    if(step)timeout=window.setTimeout(()=>{
      liveText(state,step+'・時間がかかっています');
      state.title=state.textContent;
    },12000);
    liveText(state,step);
  }
  const compact=failed?'未保存・再試行':save.textContent?.replace('アプリ内に保存済み','端末内保存済').replace('アプリ内に保存中','保存中');
  if(!step)liveText(state,compact??'');
  if(state.title!==state.textContent)state.title=state.textContent??'';
 };
 new MutationObserver(mirror).observe(save,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['data-saving','data-step']});mirror();
 el('fileActionsOpen').append(state);
 const fileCommand=(label:string,glyph:IconName,id:string)=>button(label,glyph,()=>{
   el('fileActions').hidePopover();
   api.run(id);
 });
 const resize=button('サイズ変更・切り抜き','transform',()=>{
   el('fileActions').hidePopover();shell.openBox('documentBox');
   el('boxStack').scrollTop=0;
 });
 el('fileDocumentInfo').after(resize,fileCommand('作業時間','history','workTime'));
 const batch=button('複数の作品','export',()=>{(el('exportDialog') as HTMLDialogElement).close();api.run('batch');});
 batch.id='exportBatch';el('exchangeExport').after(batch);
 const workFile=button('作品ファイルを保存','save',()=>{el('fileActions').hidePopover();el('save').click();});
 workFile.id='saveWorkFile';
 const syncSave=()=>{workFile.disabled=(el('save') as HTMLButtonElement).disabled;};
 new MutationObserver(syncSave).observe(el('save'),{attributes:true,attributeFilter:['disabled']});syncSave();
 el('new').before(workFile,el('exportImage'),el('saveCopy'));
 el('open').after(el('recover'));
 const fullscreen=el('c04FullscreenToggle');
 const toggleScreen=button(fullscreen.textContent!,'zoom',()=>fullscreen.click());
 const syncScreen=()=>{
   toggleScreen.querySelector('span')!.textContent=toggleScreen.title=toggleScreen.ariaLabel=fullscreen.textContent!;
 };
 new MutationObserver(syncScreen).observe(fullscreen,{childList:true});
 el('navigatorBoxBody').querySelector('.box-actions')?.append(toggleScreen);
 const settings=button('設定','settings',()=>{
   shell.openBox('workspaceBox');
   el('boxStack').scrollTop=0;
 });settings.id='studioSettings';
 const settingsIndex=document.createElement('nav');settingsIndex.className='settingsIndex';
 el('workspaceBoxBody').prepend(settingsIndex);
 for(const [name,selector] of [['指・ペン','#studioInput'],['利き手と配置','.c04-workspace-settings'],['広い画面のボタン','#studioCornerSettings'],['キー','.c04-shortcut-settings'],['表示・通知','#ihColorSettings'],['言語と作品管理','#ihLanguageSettings']] as const){
   const b=document.createElement('button');b.type='button';b.textContent=name;
   if(selector.startsWith('#ih'))b.className='opensSettings';
   b.onclick=()=>{
     const section=document.querySelector<HTMLElement>(selector);if(!section)return;
     if(section.closest('.ih-screen'))el('ihNavSettings').click();
     for(let n:HTMLElement|null=section;n;n=n.parentElement)if(n instanceof HTMLDetailsElement)n.open=true;
     requestAnimationFrame(()=>{
       const stack=el('boxStack');
       const behavior=motionAllowed()?'smooth':'instant';
       if(!stack.contains(section)){(section.closest('details')??section).scrollIntoView({block:'start',behavior});return;}
       const header=section.closest('.workspace-box')?.querySelector('.box-heading');
       stack.scrollBy({top:section.getBoundingClientRect().top-stack.getBoundingClientRect().top-(header?.clientHeight??0)-8,behavior});
     });
   };settingsIndex.append(b);
 }
 const search=el('commandSearchOpen');
 search.innerHTML=icon('search');
 search.ariaLabel='全機能検索';search.title='機能を探す';
 el('save').after(settings);
 const objects=document.createElement('div');objects.id='studioTarget';
 const target=button('レイヤー','layers',()=>shell.setLayerPage(true));
 target.id='studioLayerTarget';
 const preview=document.createElement('canvas');
 preview.width=preview.height=96;preview.id='studioLayerThumb';
 preview.setAttribute('aria-hidden','true');preview.dataset.empty='';
 target.prepend(preview);
 // Keep the existing popover anchor and the live zoom badge used by main.ts.
 const zoom=el('viewActionsOpen');zoom.innerHTML='<span id="studioZoom"><span>100%</span></span>';
 zoom.title='表示倍率・回転・集中表示';zoom.ariaLabel='表示倍率・回転・集中表示';
 const view=el('viewActions');
 view.append(el('c04FocusToggle'));
 const navigator=button('表示の詳細設定','settings',()=>{view.hidePopover();shell.openBox('navigatorBox');});
 view.append(navigator);
 el('zoomIn').after(el('fitView'));
 const pixels=document.createElement('div');pixels.className='box-actions';
 for(const [id,name] of [['view100','100%表示'],['actualPixels','実画素表示']] as const){
   const b=el(id);b.textContent=b.title=b.ariaLabel=name;pixels.append(b);
 }
 el('navigatorBoxBody').prepend(pixels);
 const samples=el('colorEyedropperOptions') as HTMLDialogElement;
 samples.querySelector('.color-detail-inner')!.prepend(button('配色を拾う','eyedropper',()=>{samples.close();api.run('trail');}));
 const pick=button('絵から層を選ぶ','pick',()=>api.run('pick'));pick.id='studioPick';
 const stroke=button('この一筆','editStroke',()=>api.run('stroke'));stroke.id='studioStroke';
 const color=button('色','color',()=>{});
 color.querySelector('svg')?.replaceWith(Object.assign(document.createElement('i'),{className:'current-color'}));
 const panels=button('パネル一覧','workspace',()=>el('workspaceToggle').click());panels.id='studioPanels';
 color.id='studioColor';
 // Reserve the current colour before the return strip. A new swatch or
 // a layer name changing length must not move the colour picker.
 const inks=document.createElement('div');inks.id='studioInks';inks.append(color);
 el('save').after(inks);
 objects.append(target,zoom,panels,search);
 settings.before(objects);
 const utility=document.querySelector('.fixed-workspace-actions')!;

 // Preserve the original buttons and their event bindings; move them to their own destinations.
 const layerShortcut=el('layer');
 layerShortcut.classList.add('tool-button');
 const layerCaption=document.createElement('span');layerCaption.className='tool-caption';layerCaption.textContent='レイヤー';layerShortcut.append(layerCaption);
 el('allFeatures').before(layerShortcut);
 installCornerActions(utility as HTMLElement);
 const decorateRail=(b:HTMLButtonElement)=>{
   b.classList.add('tool-button');b.querySelector('span')?.classList.add('tool-caption');return b;
 };
 el('selection').after(decorateRail(pick));
 const effects=decorateRail(button('効果','effects',()=>api.run('adjust')));effects.id='studioEffects';
 layerShortcut.before(effects);
 // A first tool tap retains the original production route. Re-tapping the
 // active tool opens its settings, without installing a second tool engine.
 for(const id of ['paint','erase','smartFill','selection','shapes','rulers','move','transform','smudge','softBlur','fingerDrag','repairInk','eyedropper']){
   const b=el(id);
   b.addEventListener('click',event=>{
     if(!event.isTrusted||!api.read().ready)return;
     if(b.getAttribute('aria-pressed')==='true'){
       event.stopImmediatePropagation();
       const owner=id==='eyedropper'?'colorBox':id==='paint'||id==='erase'?'brushBox':'documentBox';
       const host=el('rightDock');
       const wet=['smudge','softBlur','fingerDrag','repairInk'].includes(id)||
         id==='paint'&&(el('brush') as HTMLSelectElement).value.startsWith('wet-');
       const atSettings=host.dataset.panel==='documentBox'&&
         el('documentBoxBody').dataset.activeToolPanel===(wet?'smudge':id);
       if(host.classList.contains('open')&&(atSettings||owner!=='documentBox'&&host.dataset.panel===owner))shell.close();
       else if(id==='eyedropper')shell.openBox('colorBox');else api.run('detail');
     }else if(['paint','erase','smartFill','selection','shapes'].includes(id)){
       event.stopImmediatePropagation();api.run(id);
     }
   },{capture:true});
 }
 // Match the actual expanded panel width, not an unrelated hard-coded strip.
 const dock=el('rightDock');
 const sectionName=document.createElement('strong');
 sectionName.id='toolPageName';dock.append(sectionName);
 const toolPage=el('documentBoxBody');
 const namePanel=()=>{
   const kind=toolPage.dataset.activeToolPanel;
   const active=dock.dataset.panel==='documentBox'&&kind;
   const isLayers=dock.dataset.panel==='layers';
   const page=active?toolPage.querySelector<HTMLElement>('[data-tool-panel="'+kind+'"]'):null;
   const caption=isLayers?'レイヤー':active?
     (kind==='smudge'&&page?.hasAttribute('data-repair')?'修復':kind==='stroke'?'この一筆':document.getElementById(kind)?.ariaLabel||
       page?.querySelector('summary')?.textContent?.trim()||'道具の設定'):'';
   const onlyTune=Boolean(page?.querySelector(':scope > .tool-primary-actions > .tool-tune:only-child'));
   dock.classList.toggle('inline-tool-heading',onlyTune);
   if(sectionName.textContent!==caption)sectionName.textContent=caption;
 };
 const sectionWatcher=new MutationObserver(namePanel);
 sectionWatcher.observe(toolPage,{attributes:true,attributeFilter:['data-active-tool-panel']});
 const wetPanel=toolPage.querySelector('[data-tool-panel=smudge]');
 if(wetPanel)sectionWatcher.observe(wetPanel,{attributes:true,attributeFilter:['data-repair']});
 sectionWatcher.observe(dock,{attributes:true,attributeFilter:['data-panel']});namePanel();
 const syncDockWidth=(measured?:number)=>{
   if(!dock.classList.contains('open'))return;
   const w=parseFloat(dock.style.getPropertyValue('--detail-dock-width'))||(measured??dock.getBoundingClientRect().width);
   if(w>=220&&document.body.style.getPropertyValue('--studio-dock-width')!==w+'px')
     document.body.style.setProperty('--studio-dock-width',w+'px');
 };
 // Use the browser's post-layout measurement on resizes. Dragging a
 // sheet or switching its heading can change classes without changing width.
 new ResizeObserver(entries=>syncDockWidth(entries[0]?.borderBoxSize?.[0]?.inlineSize)).observe(dock,{box:'border-box'});
 const dockState=()=>Number(dock.classList.contains('open'))+2*Number(dock.classList.contains('with-workspace-details'));
 let widthState=dockState();
 new MutationObserver(()=>{
   const next=dockState();
   if(widthState!==next){widthState=next;syncDockWidth();}
 }).observe(dock,{attributes:true,attributeFilter:['class']});
 syncDockWidth();
 const controls=document.querySelector<HTMLElement>('.drawing-controls')!;
 const brush=button('ブラシ','brush',()=>{});brush.id='studioBrush';
 // On phones a floating sheet would intercept the next pen-down after
 // picking a brush or color. Leave it in place if the choice was cancelled.
 const returnToInk=()=>{
   if(brush.parentElement?.id==='handBar'&&!dock.inert&&dock.classList.contains('open'))shell.close(false);
 };
 installQuickBrush(brush,{...api.brushes,choose:id=>{returnToInk();api.brushes.choose(id);}});
 installQuickColor(color,api.colors,api.hsvPicker,()=>shell.openBox('colorBox'),returnToInk,api.layerInks);
 const context=document.createElement('div');context.id='studioContext';
 const correction=button('形状補正','correctShape',()=>api.run('correction'));
 correction.id='quickCorrection';
 controls.prepend(brush,stroke,correction,context);
 const tabsPanel=el('rightDock').querySelector('.workspace-tabs')!;
 tabsPanel.prepend(dismiss);
 // All ordinary panels live in a single scrolling list. No page-back button.
 const barItems:Record<string,[string,IconName,string][]>={
   smartFill:[['自動','smartFill','auto'],['一面','color','single'],['横切り','brush','cross'],['囲い','selectLasso','loop'],['投げ縄','selectLasso','lasso'],['境界を直す','guide','repair'],['範囲にする','selection','mask'],['移動','move','moveFill'],['影','layers','shade'],['光','layers','light'],['色を流す','color','pour']],
   selection:[['複製','copy','duplicateSelection'],['貼り付け','paste','pasteSelection'],['貼り付け先・コピーの詳細','more','clipboard'],['反転','invert','invert'],['移動','move','move'],['変形','transform','transform'],['コピー','copy','copySelection'],['切り取り','cut','cutSelection'],['すべて選ぶ','selectRectangle','all'],['選択を戻す','undo','undoSelection'],['やり直す','redo','redoSelection']],
   shapes:[['図形','shape','shapes'],['文字','document','text'],['グラデ','gradient','gradient'],['線編集','brush','vector']],
   smudge:[['設定','tune','detail']],
   softBlur:[['設定','tune','detail']],
   fingerDrag:[['設定','tune','detail']],
   repairInk:[['設定','tune','detail']],
   adjust:[['フィルター','effects','filters'],['調整レイヤー','layers','colorAdjustment'],['階調配色','color','gradientMap']],
 };
 const shelf=document.createElement('div');shelf.id='studioSelection';shelf.role='group';shelf.ariaLabel='選択範囲の操作';
 const commands=document.createElement('div');commands.className='selection-track';
 // A confirmed deselection removes the target for the next tap. Do not
 // leave a stale command above the artwork until an unrelated animation
 // frame. If the transform is still publishing, retain its actual state.
 const clear=button('解除','close',()=>{
   api.run('clear');
   if(frame){cancelAnimationFrame(frame);frame=0;}
   render();
 });clear.dataset.command='clear';
 const operations=el('selectionOperations');
 const combine=document.querySelector('.selection-combine')!;
 combine.append(operations);
 const extra=document.createElement('div');extra.id='selectionOther';extra.popover='auto';extra.className='studioChoices';
 const more=button('その他','more',()=>{});
 extra.ariaLabel='選択範囲の操作';
 const methods=button('その他','more',()=>{});
 methods.id='selectionMethod';
 const shapes=quickPicker('quickSelection','選択方法');
 const shapeList=document.createElement('div');shapeList.className='quick-shapes';
 const shapeDetails=quickButton('選択の設定','tune');
 shapeDetails.onclick=()=>{shapes.hidePopover();api.run('selectionOptions');};
 shapes.append(shapeList,shapeDetails);
 bindChoices(methods,shapes,284,()=>{
   // Keep one owner of selection state and pending magnetic/polygon jobs.
   const sources=document.querySelectorAll<HTMLButtonElement>('.selection-shapes [data-select-shape]');
   shapeList.replaceChildren(...[...sources].map(source=>{
     const item=source.cloneNode(true) as HTMLButtonElement;
     item.removeAttribute('data-select-shape');
     item.onclick=()=>{
       shapes.hidePopover();source.click();
       if(['polygon','magnetic'].includes(source.dataset.selectShape!))api.run('selectionOptions');
     };
     return item;
   }));
 });
 const shortcuts=document.createElement('div');
 shortcuts.className='selection-shortcuts';shortcuts.role='group';shortcuts.ariaLabel='選択方法';
 for(const [id,label,glyph] of [['autoShape','自動','selection'],['rectangle','四角','selectRectangle'],['ellipse','楕円','selectEllipse'],['lasso','投げ縄','selectLasso'],['polygon','多角形','selectPolygon'],['magnetic','磁石','selectMagnetic']] as const){
   const source=document.querySelector<HTMLButtonElement>('[data-select-shape="'+id+'"]')!;
   const choice=button(label,glyph,()=>source.click());
   choice.dataset.quickShape=id;
   const sync=()=>{choice.ariaPressed=source.ariaPressed;choice.disabled=source.disabled;};
   new MutationObserver(sync).observe(source,{attributes:true,attributeFilter:['aria-pressed','disabled']});
   shortcuts.append(choice);sync();
 }
 const colorSelect=button('色選択','color',()=>{});
 colorSelect.id='quickColorSelection';
 const colorChoices=quickPicker('selectionByColor','色選択');
 const colorSources=['autoColor','autoBrightness','autoInk'].map(id=>el(id) as HTMLButtonElement);
 for(const source of colorSources){
   const item=quickButton(source.textContent!);
   item.onclick=()=>{colorChoices.hidePopover();if(source.ariaPressed!=='true')source.click();};
   const sync=()=>{
     item.ariaPressed=source.ariaPressed;
     colorSelect.ariaPressed=String(colorSources.some(b=>b.ariaPressed==='true'));
   };
   new MutationObserver(sync).observe(source,{attributes:true,attributeFilter:['aria-pressed']});
   sync();colorChoices.append(item);
 }
 const colorOptions=quickButton('色選択の設定','tune');
 colorOptions.onclick=()=>{
   colorChoices.hidePopover();api.run('selectionOptions');
   const section=el('autoColor').closest('details')!;
   section.open=true;requestAnimationFrame(()=>section.scrollIntoView({block:'center',behavior:motionAllowed()?'smooth':'instant'}));
 };
 colorChoices.append(colorOptions);
 bindChoices(colorSelect,colorChoices,225,()=>{
   if(!colorSources.some(b=>b.ariaPressed==='true'))colorSources[0]!.click();
 });
 shortcuts.append(colorSelect);
 const polygonActions=document.createElement('div');polygonActions.className='polygonActions';
 for(const [id,label,glyph] of [['undoPolygonPoint','点を戻す','undo'],['endPolygon','閉じる','check']] as const){
   const source=el(id) as HTMLButtonElement;
   const target=button(label,glyph,()=>source.click());
   const sync=()=>{target.disabled=source.disabled;polygonActions.hidden=source.hidden;};
   new MutationObserver(sync).observe(source,{attributes:true,attributeFilter:['hidden','disabled']});
   polygonActions.append(target);sync();
 }
 const everything=button('すべて選ぶ','selectRectangle',()=>api.run('all'));
 everything.id='quickSelectAll';
 const mainSelection=[['移動・変形','transform','transform'],['複製','duplicate','duplicateSelection'],['コピー','copy','copySelection'],['切り取り','cut','cutSelection'],['貼り付け','paste','pasteSelection'],['反転','invert','invert']] as const;
 for(const [name,glyph,id] of mainSelection){
   const b=button(name,glyph,()=>api.run(id));b.dataset.command=id;commands.append(b);
 }
 const adjust=el('selectionAdjust');adjust.hidden=false;
 commands.append(adjust,more);
 const extras:[string,IconName,string][]=[['影','layers','shade'],['光','layers','light'],['色を流す','gradient','pour'],['選択方法と演算','selection','selectionOptions'],
   ...barItems.selection!.filter(([, ,id])=>id!=='move'&&!mainSelection.some(item=>item[2]===id)),['この範囲を保存','save','saveArea'],['境界・保存範囲','tune','selectionDetails']];
 for(const [name,glyph,id] of extras){
   const b=button(name,glyph,()=>{extra.hidePopover();api.run(id);});b.dataset.command=id;extra.append(b);
 }
 const compactModes=document.createElement('div');compactModes.className='compact-modes';
 compactModes.role='group';compactModes.ariaLabel='選択範囲の組み合わせ';extra.prepend(compactModes);
 const combineQuick=document.createElement('div');combineQuick.className='combine-shortcuts';
 for(const source of operations.querySelectorAll<HTMLButtonElement>('button[data-mode]')){
   const b=source.cloneNode(true) as HTMLButtonElement;delete b.dataset.mode;
   b.onclick=()=>source.click();
   const refresh=()=>{b.ariaPressed=source.ariaPressed;};
   const compact=b.cloneNode(true) as HTMLButtonElement;
   compact.onclick=()=>{extra.hidePopover();source.click();};
   const reflectMode=()=>{refresh();compact.ariaPressed=source.ariaPressed;};
   new MutationObserver(reflectMode).observe(source,{attributes:true,attributeFilter:['aria-pressed']});
   compactModes.append(compact);combineQuick.append(b);reflectMode();
 }
 const fillChoices=document.createElement('div');fillChoices.id='fillChoices';fillChoices.role='group';
 fillChoices.ariaLabel='塗り方';
 const fillModes=barItems.smartFill!.slice(0,5);
 for(const [i,[name,glyph,id]] of fillModes.entries()){
   const b=button(name,glyph,()=>api.run(id));b.dataset.command=id;
   const region='M5 6H12V18H5Z',both=region+'M12 6H19V18H12Z',outline='M5 6H19V18H5ZM12 6V18';
   const loop='M2 10C0 2 16 1 21 6S20 22 12 21Q1 21 2 10Z';
   const gesture=['M16 1V7M13 4H19M21 6V10M19 8H23','M7 12H10M8.5 10.5V13.5','M1 14L23 10',loop,loop][i];
   b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+[region,region,both,both,loop][i]+'" fill="currentColor" opacity=".46"/><path fill="none" stroke="currentColor" d="'+outline+'"/><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="'+gesture+'"/></svg><span>'+name+'</span>';
   fillChoices.append(b);
 }
 document.body.append(extra);
 const fillSettings=button('塗りの設定','tune',()=>api.run('detail'));
 fillSettings.id='fillSettings';
 bindChoices(more,extra,234);
 const toolSettings=button('変形の設定','tune',()=>{
   const dock=el('rightDock');
   if(dock.classList.contains('open')&&dock.dataset.panel==='documentBox'&&el('documentBoxBody').dataset.activeToolPanel==='transform')shell.close();
   else api.run('detail');
 });
 toolSettings.id='transformSettings';
 const redoArea=button('選択をやり直す','redo',()=>api.run('redoSelection'));
 shelf.append(polygonActions,shortcuts,methods,everything,commands,combineQuick,toolSettings,redoArea,clear);shelf.hidden=true;canvas.prepend(shelf);
 // After leaving selection, keep only the release button in the existing
 // overlay. A retained mask must not resize the drawing surface.
 const overlay=canvas.querySelector<HTMLElement>('.canvas-top')!;
 const fullBar=matchMedia('(min-width:680px) and (min-height:501px)');
 const placeSelection=()=>{
   const host=!context.hidden?overlay:fullBar.matches?controls:canvas;
   if(shelf.parentNode!==host){
     if(host===canvas)host.prepend(shelf);else host.append(shelf);
   }
 };
 fullBar.addEventListener('change',placeSelection);
 // Keep the exit button fixed. Fade only the clipped end, never the last command.
 const showOverflow=()=>shelf.toggleAttribute('data-more-right',shelf.scrollWidth-shelf.clientWidth-shelf.scrollLeft>2);
 shelf.addEventListener('scroll',showOverflow,{passive:true});
 const resizeSelection=new ResizeObserver(showOverflow);
 for(const child of [shelf,...shelf.children])resizeSelection.observe(child);
 installSecondaryPages();
 for(const [id,caption] of [['workspaceHistory','履歴'],['workspaceReference','資料'],['morePages','一覧']] as const)
   el(id).dataset.caption=caption;
 const adapt=installAdaptive(shell);
 followTool(el('toolShelf'));
 // Undo, Redo and fill completion often change only the availability of
 // actions. Do not invalidate the whole toolbar or recreate phone icons.
 const reflectFill=(area:boolean,pending:boolean)=>{
   let reveal=false;
   for(const b of context.querySelectorAll<HTMLButtonElement>('[data-command]')){
     const id=b.dataset.command;
     const confirm=id==='commitFill'||id==='cancelFill';
     if(!confirm&&id!=='mask'&&id!=='moveFill')continue;
     const hidden=confirm?!pending:!area;
     if(b.hidden===hidden)continue;
     if(confirm&&pending)reveal=true;
     b.hidden=hidden;
   }
   if(reveal){controls.scrollLeft=0;context.scrollLeft=0;}
 };
 const areaLinks=extra.querySelectorAll<HTMLButtonElement>('[data-command=shade],[data-command=light],[data-command=pour]');
 let previous='',drawingSource='',lastArea:boolean|undefined,lastPending:boolean|undefined;
 const render=()=>{
   const {stroke:hasStroke,areaReady,pending,...s}=api.read();
   if(stroke.hidden !== !hasStroke)stroke.hidden=!hasStroke;
   const area=!!areaReady;
   const changedArea=lastArea!==area;
   if(changedArea){
     for(const b of areaLinks)if(b.hidden !== !area)b.hidden=!area;
     lastArea=area;
   }
   const changedPending=lastPending!==pending;
   lastPending=pending;
   const key=JSON.stringify(s),same=previous===key;
   if(same){
     if(s.tool==='smartFill'&&(changedArea||changedPending))reflectFill(area,pending);
     return;
   }
   previous=key;
   const tool=['move','transform'].includes(s.tool)?'adjust':['text','vector','gradient'].includes(s.tool)?'shapes':s.tool;
   correction.hidden=tool!=='paint';
   liveText(title,s.name);
   liveText(el('artworkDimensions'),s.ready?s.width+' × '+s.height+' px':'');
   const layerName=target.querySelector('span')!;
   liveText(layerName,s.target);
   target.title=target.ariaLabel='描画先を変更　'+(s.parent?s.parent+' / ':'')+s.target;
   const source=[s.ready,s.tool,s.brush].join('/');
   if(source!==drawingSource){
     drawingSource=source;
     for(const id of ['size','brushOpacity'])el(id).dispatchEvent(new Event('studio-reset-values'));
   }
   const brushName=brush.querySelector('span')!;
   liveText(brushName,s.brush);
   pick.disabled=effects.disabled=!s.ready;
   effects.ariaPressed=String(s.tool==='adjust');
   const transforming=s.tool==='move'||s.tool==='transform';
   const editingSelection=tool==='selection'||transforming;
   const visible=s.ready&&(s.selected||editingSelection);
   shortcuts.hidden=methods.hidden=everything.hidden=tool!=='selection'||s.selected;
   combineQuick.hidden=!s.selected||tool!=='selection';
   if(!s.selected||tool!=='selection')extra.hidePopover();
   if(tool!=='selection'||s.selected)colorChoices.hidePopover();
   if(tool!=='selection'||!s.selected)el('rangeAdjustment').hidePopover();
   if(methods.hidden)shapes.hidePopover();

   const mode=fillChoices.querySelector<HTMLButtonElement>('[data-command="'+(s.fill??'auto')+'"]');

   for(const b of fillChoices.querySelectorAll<HTMLButtonElement>('[data-command]'))b.ariaPressed=String(b===mode);

   commands.hidden=!s.selected||tool!=='selection';toolSettings.hidden=!transforming;
   clear.hidden=!visible;
   redoArea.hidden=tool!=='selection'||s.selected||!s.redoArea;
   if(!visible){commands.classList.remove('expanded');more.ariaExpanded='false';}
   const selectionChanged=visible&&(shelf.hidden||shelf.hasAttribute('data-selected')!==s.selected);
   if(selectionChanged)shelf.scrollLeft=0;
   shelf.toggleAttribute('data-selected',s.selected);
   shelf.hidden=!visible;
   clear.disabled=clear.hidden;
   for(const b of commands.querySelectorAll<HTMLButtonElement>('[data-command=move],[data-command=transform]'))
     b.ariaPressed=String(transforming);
   const endLabel=clear.querySelector('span')!;
   endLabel.textContent=s.selected?(editingSelection?'解除':'選択解除'):'終了';
   clear.title=clear.ariaLabel=s.selected?'選択を解除':transforming?'変形を終了':'選択を終了';
   for(const [name,id] of [['duplicateSelection','c06Duplicate'],['pasteSelection','c06Paste'],['copySelection','c06CopySelection'],['cutSelection','c06CutSelection']] as const)
     commands.querySelector<HTMLButtonElement>('[data-command="'+name+'"]')!.disabled=(el(id) as HTMLButtonElement).disabled;
   if(context.hidden!==editingSelection)context.hidden=editingSelection;
   document.body.toggleAttribute('data-slim-controls',tool==='selection'||tool==='adjust'&&context.hidden);
   placeSelection();
   const toolChanged=controls.dataset.action!==tool;
   if(toolChanged){
     controls.dataset.action=tool;
     const items=tool==='selection'?[]:barItems[tool]??[];
     const choices:[string,IconName,string][]=tool==='smartFill'?[['適用','smartFill','commitFill'],['取消','close','cancelFill'],...items.slice(5,7)]:[...items];
     context.replaceChildren(...choices.map(([name,glyph,id])=>{
       const b=button(name,glyph,()=>api.run(id));b.dataset.command=id;if(['clipboard','duplicateSelection','pasteSelection','clear','invert','move','transform','copySelection','cutSelection','all','undoSelection','redoSelection'].includes(id))b.dataset.iconOnly='';if(id==='straight')b.ariaPressed=String(!!s.straight);return b;
     }));
     if(tool==='smartFill'){
       context.querySelector('[data-command=cancelFill]')!.after(fillChoices);
       context.append(fillSettings);
     }
     const alternate=!!barItems[tool]&&!['smudge','softBlur','fingerDrag'].includes(tool);
     controls.classList.toggle('studio-alternate',alternate);
     el('rightDock').toggleAttribute('data-extra-controls',alternate);
     controls.scrollLeft=0;
   }
   context.querySelector('[data-command=straight]')?.setAttribute('aria-pressed',String(!!s.straight));
   if(tool==='smartFill')reflectFill(area,pending);
   adapt(s.tool);
   if(selectionChanged)enterGroup(shelf);
   if(toolChanged&&s.ready&&!context.hidden&&context.childElementCount)enterGroup(context);
 };

 let frame=0;
 const refresh=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;render();});};
 new MutationObserver(refresh).observe(el('rightDock'),{attributes:true,attributeFilter:['data-panel']});
 new MutationObserver(refresh).observe(el('canvas'),{attributes:true,attributeFilter:['data-revision-id','data-document-id']});
 render();return refresh;
}

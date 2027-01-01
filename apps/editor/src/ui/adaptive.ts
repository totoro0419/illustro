import {releaseSpeed,springPath} from './motionPath';
import {cancelMotion,motion,motionAllowed,playMotion} from './motion';
import {panelMotion,stopPanelMotion} from './panelMotion';
import {icon} from './icons';
import type {ShellControl} from './shellBehavior';

const get=(id:string)=>document.getElementById(id)!;
export const COMPACT_EDITOR_QUERY='(max-width: 679px), (max-height: 500px)';
export function installAdaptive(shell:ShellControl){
 const phone=matchMedia(COMPACT_EDITOR_QUERY);
 const rail=document.querySelector<HTMLElement>('.rail')!;
 const dock=get('rightDock'), app=get('app');
 const shortcuts=dock.querySelector<HTMLElement>('.workspace-tab-scroll')!;
 shortcuts.prepend(get('workspaceHistory'),get('workspaceReference'));
 // On a phone, a confirmed preset change should be ready for the next stroke.
 // A second tap on the active row remains the entry to brush editing.
 const catalog=get('brushBoxBody').querySelector<HTMLElement>('.brush-catalog')!;
 catalog.addEventListener('click',e=>{
   if(!phone.matches||!e.isTrusted)return;
   const row=(e.target as Element).closest<HTMLButtonElement>('button[data-brush-id]');
   if(!row||row.ariaPressed==='true')return;
   const id=row.dataset.brushId;
   requestAnimationFrame(()=>{
     if(phone.matches&&dock.dataset.panel==='brushBox'&&!dock.classList.contains('with-workspace-details')&&
        catalog.querySelector<HTMLElement>('[data-brush-id][aria-pressed=true]')?.dataset.brushId===id)shell.close(false);
   });
 },true);
 const bar=document.createElement('nav');
 bar.id='handBar';bar.ariaLabel='描画の基本操作';
 const tools=document.createElement('button');
 tools.id='handTools';tools.type='button';tools.innerHTML=icon('all');
 rail.id='toolShelf';tools.setAttribute('aria-controls',rail.id);
 const setOpen=(open:boolean)=>{
   if(open&&dock.classList.contains('open'))shell.close(false);
   tools.ariaExpanded=String(open);
   const reset=()=>{rail.classList.remove('shelf-leaving');rail.inert=false;};
   if(!phone.matches){
     stopPanelMotion(rail);rail.classList.remove('revealed');reset();return;
   }
   if(rail.classList.contains('revealed')===open)return;
   rail.classList.toggle('revealed',open);
   // Detach from keyboard and canvas dismissal immediately on close.
   if(open)reset();
   else {rail.classList.add('shelf-leaving');rail.inert=true;}
   panelMotion(rail,open,open?undefined:reset,true);
 };
 tools.onclick=()=>setOpen(!rail.classList.contains('revealed'));
 rail.addEventListener('click',e=>{
   if(phone.matches&&(e.target as Element).closest('button'))setOpen(false);
 },true);
 document.addEventListener('pointerdown',e=>{
   if(!rail.classList.contains('revealed'))return;
   if(!e.composedPath().includes(rail)&&!e.composedPath().includes(tools)){
     setOpen(false);
     if((e.target as Element).closest('.surface')){e.preventDefault();e.stopImmediatePropagation();}
   }
 },true);
 document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&rail.classList.contains('revealed')){setOpen(false);tools.focus();}
 });
 // The original buttons can also be reassigned to the custom corner slots.
 const link=(id:string)=>{
   const source=get(id) as HTMLButtonElement,b=document.createElement('button');
   b.type='button';b.dataset.link=id;
   const sync=()=>{
     b.disabled=source.disabled;b.title=b.ariaLabel=source.ariaLabel||source.title;
     const glyph=source.querySelector('svg')?.outerHTML??'';
     if(b.innerHTML!==glyph)b.innerHTML=glyph;
   };
   new MutationObserver(sync).observe(source,{attributes:true,attributeFilter:['disabled','aria-label','title'],childList:true});
   b.onclick=()=>source.click();sync();return b;
 };
 bar.append(link('undo'),link('redo'),link('switchDrawingTool'),tools);
 app.append(bar);
 // A stroke sample distinguishes the preset list from the active tool.
 const brushButton=get('studioBrush');
 brushButton.insertAdjacentHTML('beforeend',icon('presets'));
 brushButton.lastElementChild!.classList.add('presetSample');
 const slots=['studioBrush','studioColor','studioLayerTarget'].map(id=>{
   const item=get(id),mark=document.createComment(id);
   item.before(mark);return {item,mark};
 });
 const grip=document.createElement('button');
 grip.id='sheetGrip';grip.type='button';grip.ariaLabel='パネルの高さを切り替え';
 const close=document.createElement('button');
 close.type='button';close.id='sheetClose';close.ariaLabel='パネルを閉じる';close.innerHTML=icon('close');
 close.onclick=()=>shell.close(false);
 dock.prepend(grip,close);
 get('canvasArea').addEventListener('pointerdown',e=>{
   // A sheet leaving after a preset choice is already inert. Do not consume
   // the first stroke while the close animation is still finishing.
   if(phone.matches&&!dock.inert&&dock.classList.contains('open')&&(e.target as Element).closest('.surface')){
     shell.close(false);e.preventDefault();e.stopImmediatePropagation();
   }
 },true);
 get('studioLayerTarget').addEventListener('click',e=>{
   if(!dock.inert&&dock.classList.contains('open')&&dock.dataset.panel==='layers'){
     e.stopImmediatePropagation();shell.close(false);
   }
 },true);
 let dragged=false,frame=0;
 let settling:Animation|undefined;
 function stopSettling(){
   if(!settling)return;
   settling=undefined;
   cancelMotion(dock,'sheet');
   dock.classList.remove('sheet-lift');
 }
 // The panel is fixed above the canvas. Use a single full-height layout
 // during the glide, keeping the hand bar uncovered without resizing per frame.
 const finger=releaseSpeed();
 function settleSheet(start:number,speed=0){
   if(!phone.matches||!motionAllowed()||dock.inert)return;
   const end=dock.getBoundingClientRect().top;
   if(Math.abs(start-end)<1)return;
   if(start<end)dock.classList.add('sheet-lift');
   const top=dock.getBoundingClientRect().top;
   const state=(y:number)=>({translate:'0 '+(y-top)+'px',clipPath:'inset(0 0 '+Math.max(0,y-top)+'px 0)'});
   const path=springPath(end-start,speed,Math.abs(start-end)<50);
   const flight=playMotion(dock,'sheet',path.samples.map(p=>state(start+(end-start)*p)),{
     duration:path.duration,fill:'both'
   });
   if(!flight){dock.classList.remove('sheet-lift');return;}
   settling=flight;
   const finish=()=>{if(settling===flight)stopSettling();};
   flight.finished.then(finish,finish);
 }
 const heights=new Map<string,boolean>();
 const applyHeight=(v:boolean)=>{
   dock.classList.toggle('tallSheet',v);
   if(grip.ariaExpanded!==String(v))grip.ariaExpanded=String(v);
 };
 const expand=(v:boolean)=>{heights.set(dock.dataset.panel??'',v);applyHeight(v);};
 let drag:{id:number;x:number;y:number;dy:number;initial:number;height:number;panel:string;lift:number|null;scroll?:{node:HTMLElement;top:number}}|null=null;
 // Only a stationary press toggles the sheet. A pull may return all the
 // way to the start; the final height still depends on the release point.
 const movedGrip=(e:PointerEvent,start:{x:number;y:number})=>Math.hypot(e.clientX-start.x,e.clientY-start.y)>=8;
 function moveSheet(){
   frame=0;
   if(!drag)return;
   // Lay out the expanded page just once on the first upward pull.
   // The remaining gesture changes only the translation and exposed area.
   if(drag.dy<0&&drag.lift===null){
     const node=dock.querySelector<HTMLElement>('.workspace-details-pane:not([hidden]) .workspace-details-body')??
       get(drag.panel==='layers'?'layerPageList':'boxStack');
     if(node?.scrollTop)drag.scroll={node,top:node.scrollTop};
     dock.classList.add('sheet-lift');
     drag.lift=Math.max(0,dock.getBoundingClientRect().height-drag.height);
   }
   const lift=drag.lift??0,raw=drag.dy+drag.initial+lift;
   const offset=Math.max(0,Math.min(drag.height+lift,raw));
   // At the upper limit give the grip a little resistance, never pull the
   // sheet itself away from the hand bar or alter the canvas viewport.
   grip.style.translate=raw<0&&motionAllowed()?'0 '+(-9*(1-Math.exp(raw/35)))+'px':'';
   dock.style.translate='0 '+offset+'px';
   dock.style.clipPath='inset(0 0 '+offset+'px 0)';
 }
 function cancelSheet(){
   if(!drag)return;
   if(frame)cancelAnimationFrame(frame);
   const {panel,scroll}=drag;
   frame=0;drag=null;
   const pull=grip.style.translate;
   grip.style.removeProperty('translate');
   if(pull)playMotion(grip,'release',[{translate:pull},{translate:'none'}],{duration:motion.shift,easing:motion.spring});
   dock.style.removeProperty('translate');dock.style.removeProperty('clip-path');
   dock.classList.remove('sheet-lift');
   // A temporary expansion can clamp the scroll offset near the end.
   if(scroll&&panel===dock.dataset.panel&&!dock.classList.contains('tallSheet'))scroll.node.scrollTop=scroll.top;
 }
 grip.onpointerdown=e=>{
   if(drag||e.button!==0||!e.isPrimary)return;
   const current=dock.getBoundingClientRect().top;
   stopSettling();stopPanelMotion(dock);cancelMotion(grip,'release');
   const resting=dock.getBoundingClientRect();
   finger.begin(e.clientY,e.timeStamp);
   grip.setPointerCapture(e.pointerId);
   drag={id:e.pointerId,x:e.clientX,y:e.clientY,dy:0,initial:current-resting.top,height:resting.height,
     panel:dock.dataset.panel??'',lift:dock.classList.contains('tallSheet')?0:null};
   if(Math.abs(drag.initial)>.5)moveSheet();
   dragged=false;
 };
 grip.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   dragged ||= movedGrip(e,drag);
   drag.dy=e.clientY-drag.y;finger.update(e.clientY,e.timeStamp);
   if(!frame)frame=requestAnimationFrame(moveSheet);
 };
 grip.onpointercancel=grip.onlostpointercapture=e=>{if(drag?.id===e.pointerId)cancelSheet();};
 grip.onpointerup=e=>{
   if(drag?.id!==e.pointerId)return;
   const dy=e.clientY-drag.y,speed=finger.read(e.timeStamp);
   const top=dock.getBoundingClientRect().top;
   const offset=Math.max(0,Math.min(drag.height,drag.initial+dy));
   dragged ||= movedGrip(e,drag);
   if(dy< -18)expand(true);
   cancelSheet();
   if(dy>36&&offset>0)shell.close(false,offset,Math.max(0,speed));
   else if(dragged)settleSheet(top,speed);
 };
 grip.onclick=e=>{
   if(dragged&&e.detail)return;
   const top=dock.getBoundingClientRect().top;
   stopSettling();expand(!dock.classList.contains('tallSheet'));settleSheet(top);
 };
 new MutationObserver(records=>{
   const open=dock.classList.contains('open');
   if(!open||dock.inert||records.some(r=>r.attributeName==='data-panel'))stopSettling();
   if(drag&&(!open||drag.panel!==(dock.dataset.panel??'')))cancelSheet();
   applyHeight(phone.matches&&open&&!!heights.get(dock.dataset.panel??''));
   if(open&&rail.classList.contains('revealed'))setOpen(false);
 }).observe(dock,{attributes:true,attributeFilter:['class','data-panel','inert']});
 window.addEventListener('resize',()=>{stopSettling();cancelSheet();});
 const layout=()=>{
   cancelSheet();get('pageIndex').hidden=true;
   setOpen(false);applyHeight(phone.matches&&!!heights.get(dock.dataset.panel??''));
   for(const {item,mark} of slots)if(phone.matches)bar.append(item);else mark.after(item);
 };
 phone.addEventListener('change',layout);layout();
 const heading=document.createElement('strong');heading.className='toolHeading';rail.prepend(heading);
 const other=get('allFeatures');other.ariaLabel=other.title='その他';
 const caption=other.querySelector('span');if(caption)caption.textContent='その他';
 document.addEventListener('show-history',()=>shell.openBox('historyBox'));
 const update=(tool:string)=>{
   const active=get(tool)??rail.querySelector<HTMLButtonElement>('.tool-button[aria-pressed=true]');
   const label=active?.title||active?.ariaLabel||'道具';
   tools.title=tools.ariaLabel='道具一覧・'+label;
   const glyph=(active?.querySelector('svg')?.outerHTML??icon('all'))+'<i></i>';
   if(tools.innerHTML!==glyph)tools.innerHTML=glyph;
   heading.textContent=label;

   const brush=get('studioBrush');
   brush.title=brush.ariaLabel='ブラシを選択・'+brush.textContent;
   app.dataset.activeTool=tool;
   tools.dataset.tool=tool;
 };
 return update;
}

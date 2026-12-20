import {icon} from './icons';
import type {ShellControl} from './shellBehavior';

const get=(id:string)=>document.getElementById(id)!;
export function installAdaptive(shell:ShellControl){
 const phone=matchMedia('(max-width: 679px), (max-height: 500px)');
 const rail=document.querySelector<HTMLElement>('.rail')!;
 const dock=get('rightDock'), app=get('app');
 const bar=document.createElement('nav');
 bar.id='handBar';bar.ariaLabel='描画の基本操作';
 const tools=document.createElement('button');
 tools.id='handTools';tools.type='button';tools.innerHTML=icon('all');
 rail.id='toolShelf';tools.setAttribute('aria-controls',rail.id);
 const setOpen=(open:boolean)=>{
   if(open&&dock.classList.contains('open'))shell.close(false);
   rail.classList.toggle('revealed',open);
   tools.ariaExpanded=String(open);
 };
 tools.onclick=()=>setOpen(!rail.classList.contains('revealed'));
 rail.addEventListener('click',e=>{
   if(phone.matches&&(e.target as Element).closest('button'))setOpen(false);
 },true);
 document.addEventListener('pointerdown',e=>{
   if(!rail.classList.contains('revealed'))return;
   if(!e.composedPath().includes(rail)&&!e.composedPath().includes(tools))setOpen(false);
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
     b.innerHTML=source.querySelector('svg')?.outerHTML??'';
   };
   new MutationObserver(sync).observe(source,{attributes:true,attributeFilter:['disabled','aria-label','title'],childList:true});
   b.onclick=()=>source.click();sync();return b;
 };
 bar.append(link('undo'),link('redo'),link('switchDrawingTool'),tools);
 app.append(bar);
 // A stroke sample distinguishes the preset list from the active tool.
 const sample=document.createElementNS('http://www.w3.org/2000/svg','svg');
 sample.setAttribute('viewBox','0 0 24 24');sample.setAttribute('aria-hidden','true');
 sample.classList.add('presetSample');
 sample.innerHTML='<path fill="currentColor" d="M2 8Q20 -2 21 5C23 10 8 13 7 16Q13 14 22 15Q14 16 6 21C2 23 0 18 3 15C6 12 18 7 17 6Q13 5 2 8Z"/>';
 get('studioBrush').append(sample);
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
   if(phone.matches&&dock.classList.contains('open')&&(e.target as Element).closest('.surface'))shell.close(false);
 },true);
 for(const [id,panel] of [['studioLayerTarget','layers'],['studioBrush','brushBox'],['studioColor','colorBox']] as const){
   get(id).addEventListener('click',e=>{
     if(get('pageIndex').hidden&&dock.classList.contains('open')&&dock.dataset.panel===panel&&!dock.classList.contains('with-workspace-details')){
       e.stopImmediatePropagation();shell.close(false);
     }
   },true);
 }
 let start:number|null=null,dragged=false;
 const heights=new Map<string,boolean>();
 const applyHeight=(v:boolean)=>{dock.classList.toggle('tallSheet',v);grip.ariaExpanded=String(v);};
 const expand=(v:boolean)=>{heights.set(dock.dataset.panel??'',v);applyHeight(v);};
 grip.onpointerdown=e=>{start=e.clientY;dragged=false;grip.setPointerCapture(e.pointerId);};
 grip.onpointercancel=()=>{start=null;};
 grip.onpointerup=e=>{
   if(start===null)return;
   const dy=e.clientY-start;start=null;
   dragged=Math.abs(dy)>18;
   if(dy>36)shell.close(false);
   else if(dy< -18)expand(true);
 };
 grip.onclick=e=>{if(!dragged||!e.detail)expand(!dock.classList.contains('tallSheet'));};
 new MutationObserver(()=>{
   applyHeight(phone.matches&&dock.classList.contains('open')&&!!heights.get(dock.dataset.panel??''));
   if(dock.classList.contains('open'))setOpen(false);
 }).observe(dock,{attributes:true,attributeFilter:['class','data-panel']});
 const layout=()=>{
   get('pageIndex').hidden=true;
   setOpen(false);applyHeight(phone.matches&&!!heights.get(dock.dataset.panel??''));
   for(const {item,mark} of slots)if(phone.matches)bar.append(item);else mark.after(item);
 };
 phone.addEventListener('change',layout);layout();
 const extras=document.createElement('div');extras.id='toolExtras';
 rail.append(extras);
 for(const [id,label] of [['trail','配色を拾う'],['straight','直線']] as const){
   const b=document.createElement('button');b.type='button';b.innerHTML=icon(id==='trail'?'color':'guide')+'<span>'+label+'</span>';
   b.onclick=()=>document.querySelector<HTMLButtonElement>('#studioContext [data-command="'+id+'"]')?.click();
   extras.append(b);
 }

 const update=(tool:string)=>{
   const active=get(tool)??rail.querySelector<HTMLButtonElement>('.tool-button[aria-pressed=true]');
   const label=active?.title||active?.ariaLabel||'道具';
   tools.title=tools.ariaLabel='道具一覧・'+label;
   tools.innerHTML=(active?.querySelector('svg')?.outerHTML??icon('all'))+'<i></i>';
   extras.hidden=!document.querySelector('#studioContext [data-command="trail"]');

   const brush=get('studioBrush');
   brush.title=brush.ariaLabel='ブラシ一覧・'+brush.textContent;
   app.dataset.activeTool=tool;
   tools.dataset.tool=tool;
 };
 return update;
}

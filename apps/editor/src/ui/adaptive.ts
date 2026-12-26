import {icon} from './icons';
import type {ShellControl} from './shellBehavior';

const get=(id:string)=>document.getElementById(id)!;
export function installAdaptive(shell:ShellControl){
 const phone=matchMedia('(max-width: 679px), (max-height: 500px)');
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
   rail.classList.toggle('revealed',open);
   tools.ariaExpanded=String(open);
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
 for(const [id,panel] of [['studioLayerTarget','layers'],['studioBrush','brushBox'],['studioColor','colorBox']] as const){
   get(id).addEventListener('click',e=>{
     if(dock.classList.contains('open')&&dock.dataset.panel===panel){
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
   brush.title=brush.ariaLabel='ブラシ一覧・'+brush.textContent;
   app.dataset.activeTool=tool;
   tools.dataset.tool=tool;
 };
 return update;
}

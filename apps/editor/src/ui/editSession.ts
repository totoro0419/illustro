// An edit keeps a single draft through slider and keyboard input. Commit it
// once before another tool takes ownership. Escape/cancel discards the draft.
let current:(()=>Promise<void>)|undefined;
const previews=new WeakMap<()=>Promise<void>,()=>void>();
export function hasDraftPreview(){return !!current&&previews.has(current);}
export function cancelDraftPreview(){
 const cancel=current&&previews.get(current);
 if(!cancel||finishing)return false;
 cancel();return true;
}
function changed(){document.dispatchEvent(new Event('illustro-draft-change'));}
let finishing:Promise<void>|undefined;
export function editSession(panel:HTMLDetailsElement,save:()=>Promise<void>,status:HTMLOutputElement,discard?:()=>void){
 let dirty=false;
 const finish=async()=>{
   if(!dirty)return;
   dirty=false;
   if(current===finish)current=undefined;
   if(discard)changed();
   try{await save();}
   catch(error){dirty=true;current=finish;if(discard)changed();status.textContent=error instanceof Error?error.message:String(error);throw error;}
 };
 if(discard)previews.set(finish,discard);
 const mark=()=>{const fresh=current!==finish;dirty=true;current=finish;if(fresh&&discard)changed();};
 const cancel=()=>{dirty=false;if(current===finish){current=undefined;if(discard)changed();}};
 panel.addEventListener('toggle',()=>{if(!panel.open&&dirty)void finish().catch(()=>{panel.open=true;});});
 // A drag starts saving on pointer-up, before the next toolbar click.
 // Keep the same navigation barrier as a save initiated by a tool change.
 const finishDrag=(onFailure:()=>void)=>{
   const pending=finish().catch(onFailure).finally(()=>{
     if(finishing===pending)finishing=undefined;
   });
   finishing=pending;
 };
 return {mark,cancel,finish,finishDrag,dirty:()=>dirty};
}
export function installEditSessions(){
 document.addEventListener('click',event=>{
   if(!(event.target instanceof Element)||(!current&&!finishing)||event.target.closest('dialog'))return;
   const target=event.target.closest<HTMLElement>('[data-action-id],#paint,#erase,#smartFill,#selection,#selectionClear,#shapes,#rulers,#move,#transform,#smudge,#eyedropper,#studioEffects,#exportImage,#saveCopy,#addLayerPage,[data-command],#studioLayerTarget,#studioBrush,#studioExport,#studioDismiss,#studioBack,#undo,#redo,#layerPageList button,#addLayer,#save,#home,#rightDock>.workspace-tabs button,#studioTarget button,.workspace-details-pane>header button,#effectsBoxBody>details:not([open])>summary');
   // Navigating back to the tool must not commit the draft or drop its handles.
   if(!target||target.closest('.workspace-details-pane:has(>.tool-options) .workspace-detail-back'))return;
   if(hasDraftPreview()&&target.closest('#undo,#compactUndo,#redo,#compactRedo'))return;
   event.preventDefault();event.stopImmediatePropagation();
   if(finishing){
     void finishing.then(()=>{if(!current&&target.isConnected)target.click();});
     return;
   }
   const save=current!;
   target.setAttribute('aria-busy','true');
   finishing=save().finally(()=>target.removeAttribute('aria-busy')).then(()=>{finishing=undefined;if(target.isConnected)target.click();},()=>{finishing=undefined;});
 },true);
 const progress=document.createElement('output');
 progress.id='studioProgress';progress.setAttribute('role','status');progress.hidden=true;
 document.getElementById('app')!.append(progress);
 const active=new Set<HTMLElement>();
 let delay=0,stall=0;
 new MutationObserver(records=>{
   for(const record of records){
     const item=record.target as HTMLElement;
     if(item.ariaBusy==='true')active.add(item);else active.delete(item);
   }
   for(const item of active)if(!item.isConnected)active.delete(item);
   if(!active.size){
     clearTimeout(delay);clearTimeout(stall);delay=0;progress.hidden=true;
   }else if(!delay){
     delay=window.setTimeout(()=>{
       progress.textContent=Array.from(active).some(el=>el.id==='undo')?'履歴を反映中':'処理中';
       progress.className='studio-busy';progress.hidden=false;
       stall=window.setTimeout(()=>{progress.textContent='処理に時間がかかっています';},12000);
     },180);
   }
 }).observe(document.getElementById('app')!,{subtree:true,attributes:true,attributeFilter:['aria-busy']});
}

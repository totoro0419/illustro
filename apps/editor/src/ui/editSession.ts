import {cue,sequence} from './flowMotion';
// Browsing settings keeps the draft. A transform is accepted on tool
// change, while effects and object creation still need explicit approval.
const owners=new WeakMap<()=>Promise<void>,HTMLDetailsElement>();
let current:(()=>Promise<void>)|undefined;
const labels=new WeakMap<()=>Promise<void>,()=>string>();
const revisit=new WeakMap<()=>Promise<void>,()=>void>();
const previews=new WeakMap<()=>Promise<void>,()=>void>();
export function hasDraftPreview(){return !!current&&previews.has(current);}
export function cancelDraftPreview(){
 const cancel=current&&previews.get(current);
 if(!cancel||finishing)return false;
 cancel();return true;
}
function changed(){document.dispatchEvent(new Event('illustro-draft-change'));}
let finishing:Promise<void>|undefined;
// Use the same save path for actual tool buttons, brush presets and
// commands. Failed commits keep the draft, its handles and its owner.
export function finishTransformBefore(next:()=>void,accept?:(ready:Promise<void>)=>boolean){
 if(!current||owners.get(current)?.dataset.toolPanel!=='transform')return false;
 if(finishing)return true;
 const save=current;
 let admitted=false;
 const pending=save().then(()=>{
   if(finishing===pending)finishing=undefined;
   if(!current&&!admitted)next();
 },error=>{
   if(finishing===pending)finishing=undefined;
   const status=document.getElementById('status');
   if(status)status.textContent=error instanceof Error?error.message:'変形を確定できませんでした。';
 });
 finishing=pending;
 // The synchronous start of save() has locked the source and final pose.
 // A drawing owner may now reserve the original contact, including pressure.
 admitted=accept?.(pending)??false;
 return !admitted;
}
export function editSession(panel:HTMLDetailsElement,save:()=>Promise<void>,status:HTMLOutputElement,discard?:()=>void,label?:()=>string,back?:()=>void){
 let dirty=false;
 const finish=async()=>{
   if(!dirty)return;
   dirty=false;
   if(current===finish)current=undefined;
   if(discard)changed();
   try{await save();}
   catch(error){dirty=true;current=finish;if(discard)changed();status.textContent=error instanceof Error?error.message:String(error);throw error;}
 };
 owners.set(finish,panel);
 if(label)labels.set(finish,label);if(back)revisit.set(finish,back);
 if(discard)previews.set(finish,discard);
 const mark=()=>{const fresh=current!==finish;dirty=true;current=finish;if(fresh&&discard)changed();};
 const cancel=()=>{dirty=false;if(current===finish){current=undefined;if(discard)changed();}};
 panel.addEventListener('toggle',()=>{if(!panel.open&&dirty&&!discard)void finish().catch(()=>{panel.open=true;});});
 // A drag starts saving on pointer-up, before the next toolbar click.
 // Keep the same navigation barrier as a save initiated by a tool change.
 const finishDrag=(onFailure:()=>void)=>{
   const pending=finish().catch(onFailure).finally(()=>{
     if(finishing===pending)finishing=undefined;
   });
   finishing=pending;
 };
 // An explicit confirmation must establish the same input barrier as
 // leaving the tool. Keep the original rejection for the confirm button.
 const confirm=()=>{
   const task=finish();
   if(panel.dataset.toolPanel==='transform'&&!finishing){
     const pending=task.then(()=>{},()=>{}).finally(()=>{
       if(finishing===pending)finishing=undefined;
     });
     finishing=pending;
   }
   return task;
 };
 return {mark,cancel,finish:confirm,finishDrag,dirty:()=>dirty};
}
export function installEditSessions(acceptInk?:(id:string,ready:Promise<void>)=>boolean,
  queuesHistory?:()=>boolean,pendingInk?:()=>{settleLogicalStrokes:()=>Promise<void>}|undefined,
  followHandles?:(id:string)=>boolean){
 const bar=document.createElement('div');
 bar.id='draftChoice';bar.hidden=true;bar.setAttribute('role','group');bar.ariaLabel='プレビューの操作';
 const hint=document.createElement('button'),apply=document.createElement('button'),cancel=document.createElement('button');
 apply.type=cancel.type='button';apply.textContent='適用';cancel.textContent='破棄';
 bar.append(hint,apply,cancel);document.getElementById('canvasArea')!.append(bar);
 hint.type='button';hint.onclick=()=>{
   if(!current)return;
   const owner=owners.get(current);
   if(owner)document.dispatchEvent(new CustomEvent('illustro:resume-edit',{detail:owner}));
   revisit.get(current)?.();
   reflect();
 };
 const reflect=()=>{
   const owner=current&&owners.get(current),tool=owner?.dataset.toolPanel;
   const artwork=tool==='text'||tool==='shapes';
   const label=current?labels.get(current)?.()??'プレビュー':'';
   apply.textContent=artwork?(label.endsWith('更新')?'更新':'追加'):'適用';
   const detail=current&&label==='階調配色'
     ?document.querySelector<HTMLElement>('[data-draft-footer="gradient-map"]:not([hidden])'):null;
   const dock=document.getElementById('rightDock')!;
   const footer=artwork&&owner?.open&&dock.classList.contains('open')&&!dock.classList.contains('dock-collapsed')&&owner.checkVisibility()?owner:null;
   const container=detail??footer??document.getElementById('canvasArea')!;
   const moved=bar.parentElement!==container;
   if(moved)container.append(bar);
   bar.dataset.owner=tool??'';
   const hidden=tool==='transform'||!hasDraftPreview();
   const entering=!hidden&&(bar.hidden||moved);
   if(bar.hidden!==hidden)bar.hidden=hidden;
   dock.toggleAttribute('data-draft-actions',!hidden);
   hint.disabled=!(current&&revisit.has(current));
   hint.textContent=label;
   if(entering)sequence(bar,':scope > button','x',3);
 };
 document.addEventListener('illustro-draft-change',reflect);
 new MutationObserver(()=>{if(current)reflect();}).observe(document.getElementById('rightDock')!,{attributes:true,attributeFilter:['class','data-panel']});
 document.addEventListener('toggle',e=>{if(current&&e.target===owners.get(current))reflect();},true);
 cancel.onclick=()=>{cancelDraftPreview();};
 apply.onclick=()=>{
   if(!current||finishing)return;
   const save=current;
   finishing=save().catch(error=>{hint.textContent=error instanceof Error?error.message:'適用できません。';}).finally(()=>{finishing=undefined;});
 };
 document.addEventListener('click',event=>{
   if((!current&&!finishing&&!pendingInk?.())||!(event.target instanceof Element)||event.target.closest('dialog,#workspaceFeedback,#feedbackDetails'))return;
   const target=event.target.closest<HTMLElement>('[data-action-id],#paint,#erase,#smartFill,#selection,#selectionClear,#shapes,#rulers,#move,#transform,#smudge,#softBlur,#fingerDrag,#repairInk,#eyedropper,#studioEffects,#exportImage,#saveCopy,#addLayerPage,[data-command],#studioLayerTarget,#studioBrush,#studioExport,#studioDismiss,#studioBack,#undo,#redo,#layerPageList button,#layerBatchActions button,#duplicateLayer,#deleteLayer,#addLayer,#save,#home,#rightDock>.workspace-tabs button,#studioTarget button,#studioColor,.workspace-details-pane>header button,#effectsBoxBody>details:not([open])>summary');
   // Navigating back to the tool must not commit the draft or drop its handles.
   if(!target||target.closest('.workspace-details-pane:has(>.tool-options) .workspace-detail-back'))return;
   const command=target.dataset.command??target.dataset.actionId??target.id;
   const ink=command==='paint'||command==='erase';
   if(!current&&ink&&followHandles?.(command)){
     event.preventDefault();event.stopImmediatePropagation();return;
   }
   const wait=!current&&!finishing?pendingInk?.():undefined;
   if(!current&&!finishing&&!wait)return;
   // Keep the native save picker in the trusted click. The save itself
   // reserves a revision in the contact queue before later navigation.
   if((wait||finishing&&queuesHistory?.())&&(target.matches('#save,#saveCopy')||command==='move'||command==='transform'))return;
   // Touch release has already submitted navigation. Let the real button
   // consume its compatibility click, never synthesize a second activation.
   if((wait||finishing&&queuesHistory?.())&&target.closest('#undo,#compactUndo,#redo,#compactRedo'))return;
   if(hasDraftPreview()){
     if(current&&owners.get(current)?.contains(target))return;
     if(target.closest('#undo,#compactUndo,#redo,#compactRedo,#studioLayerTarget,#studioDismiss,#studioBack,#colorPage,#layer,#rightDock>.workspace-tabs button,.workspace-details-pane>header button'))return;
     const transform=current&&owners.get(current)?.dataset.toolPanel==='transform';
     // Opening a picker is reversible. Only the selected preset ends the edit.
     if(transform&&target.matches('#studioBrush,#studioColor,#move[aria-pressed=true],#transform[aria-pressed=true],[data-command=detail]'))return;
     if(transform){
       const admit=ink?(ready:Promise<void>)=>acceptInk?.(command,ready)??false:undefined;
       if(finishTransformBefore(()=>{if(target.isConnected)target.click();},admit)){
         event.preventDefault();event.stopImmediatePropagation();
       }
       return;
     }
     event.preventDefault();event.stopImmediatePropagation();
     hint.textContent='先に適用か破棄を選択';
     cue(bar);
     return;
   }
   if(finishing&&ink&&acceptInk?.(command,finishing))return;
   event.preventDefault();event.stopImmediatePropagation();
   if(finishing||wait){
     const pending=wait?wait.settleLogicalStrokes():finishing!.then(()=>pendingInk?.()?.settleLogicalStrokes());
     void pending.then(()=>{if(!current&&target.isConnected)target.click();},error=>{
       const status=document.getElementById('status');
       if(status)status.textContent=String(error);
     });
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
 const prune=()=>{
   for(const item of active)if(!item.isConnected||item.ariaBusy!=='true')active.delete(item);
   return active.size;
 };
 const inspect=()=>{
   if(!prune()){if(!progress.hidden)progress.hidden=true;delay=0;return;}
   if(active.has(document.getElementById('undo')!))progress.textContent='履歴を反映中';
   else progress.textContent='処理中';
   progress.hidden=false;
   const start=performance.now();
   const check=()=>{
     if(!prune()){if(!progress.hidden)progress.hidden=true;delay=0;return;}
     if(performance.now()-start>=12000&&progress.textContent!=='処理に時間がかかっています')progress.textContent='処理に時間がかかっています';
     stall=window.setTimeout(check,500);
   };
   stall=window.setTimeout(check,500);
 };
 new MutationObserver(records=>{
   for(const record of records){
     const item=record.target as HTMLElement;
     if(item.ariaBusy==='true')active.add(item);else active.delete(item);
   }
   if(!prune()){
     clearTimeout(delay);clearTimeout(stall);delay=0;if(!progress.hidden)progress.hidden=true;
   }else if(!delay)delay=window.setTimeout(inspect,420);
 }).observe(document.getElementById('app')!,{subtree:true,attributes:true,attributeFilter:['aria-busy']});
}

import {motion,playMotion,cancelMotion} from './motion';
import {accessReason,type AccessReason} from './accessReasons';
import {feedback,imageExportPending} from './feedbackKind';
import './feedback.css';

const unavailable='button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled=true]';
const kept='#fileActionsOpen,#feedbackDetails,#workspaceFeedback';
type Note=AccessReason & {kind:'pending'|'result'|'important'|'reason'|'hold'};

export function compactMessage(message:string){
 return message.replace(/。$/,'').replace('レイヤーがロックされています','レイヤーロック中')
   .replace('グループがロックされています','グループロック中')
   .replace('選択範囲がありません','選択範囲なし')
   .replace('戻せる操作がありません','取り消し履歴なし')
   .replace('やり直せる操作がありません','やり直し履歴なし');
}
function part<K extends keyof HTMLElementTagNameMap>(tag:K,id:string){
 const node=document.createElement(tag);node.id=id;return node;
}
export function mountFeedback(status:HTMLElement){
 const get=(id:string)=>document.getElementById(id);
 const app=get('app')!,files=get('fileActions')!,title=get('fileActionsOpen')!;
 const area=part('div','workspaceFeedback'),line=part('div','feedbackLine'),text=part('div','feedbackText');
 const compact=part('strong','feedbackCompact'),details=part('div','feedbackDetails'),full=part('p','feedbackFull');
 const progress=get('studioProgress'),hold=get('shortcutHoldIndicator'),target=get('studioTarget');
 const action=part('button','feedbackAction'),more=part('button','feedbackResolve');
 action.type=more.type='button';
 line.append(text,action);area.append(line);target?.append(area);
 details.append(full,more);files.prepend(details);title.append(compact);
 // Text echoes of live regions are visual only. Reasons have a single polite announcement.
 const spoken=part('div','feedbackReason');spoken.role='status';app.append(spoken);
 compact.setAttribute('aria-hidden','true');text.setAttribute('aria-hidden','true');
 let small=true,notice:Note|undefined,reason:Note|undefined,current:Note|undefined,delay=0,expire=0,reasonTimer=0;
 const source=(el:HTMLElement|null,kind:Note['kind'])=>el&&!el.hidden&&el.textContent?{message:el.textContent,kind}:undefined;
 let last:{message:string|undefined;kind:Note['kind']|undefined;label:string|undefined;condensed:boolean;action:boolean}|undefined;
 const render=()=>{
   const note:Note|undefined=reason??(notice?.kind==='important'?notice:null)??source(hold,'hold')??notice??source(progress,'pending');
   current=note;
   const condensed=!target||small||document.body.classList.contains('illustro-focus-mode');
   // Repeated busy notifications should not re-style the entire workspace.
   // Keep the current action above even if its visible label is unchanged.
   if(last&&last.message===note?.message&&last.kind===note?.kind&&last.label===note?.action?.label&&
      last.condensed===condensed&&last.action===!!note?.action)return;
   const previous=last;
   last={message:note?.message,kind:note?.kind,label:note?.action?.label,condensed,action:!!note?.action};
   line.hidden=!note||condensed;compact.hidden=!note||!condensed;details.hidden=!note;
   action.hidden=more.hidden=!note?.action;
   if(!note){
     title.removeAttribute('aria-describedby');
     if(text.textContent)text.textContent=full.textContent=compact.textContent='';
     return;
   }
   const label=note.action?.label??'';
   text.textContent=full.textContent=note.message;
   compact.textContent=compactMessage(note.message);
   action.textContent=more.textContent=label;
   line.dataset.kind=compact.dataset.kind=note.kind;
   title.setAttribute('aria-describedby','feedbackFull');
   line.title=compact.title=note.message;
   // First appearance is handled by CSS. Replace a live note locally and
   // never infer a successful save or a percentage from a status string.
   if(previous?.message&&previous.condensed===condensed&&
      (previous.kind!==note.kind||note.kind!=='pending'&&previous.message!==note.message)){
     playMotion(condensed?compact:text,'notice-change',[
       {opacity:.48,translate:'0 4px'},{opacity:1,translate:'none'}
     ],{duration:motion.shift,easing:motion.settle});
   }
   if((note.kind==='important'||note.kind==='reason')&&note.action&&!condensed){
     playMotion(action,'reason-action',[
       {clipPath:'inset(0 55% 0 0)'},{clipPath:'inset(0)'}
     ],{duration:motion.enter,easing:motion.settle});
   }
 };
 // Keep the slot in the flex layout even when empty. No resizing on arrival.
 new ResizeObserver(([entry])=>{
   const next=(entry?.contentRect.width??0)<245;
   if(small!==next){small=next;render();}
 }).observe(area);
 // Follow only explicit file-save stages, never changes to autosave on a stroke.
 const save=get('saveState')!;
 new MutationObserver(()=>{
   const label=get('studioSave');
   if(!label)return;
   if(!save.dataset.step||app.inert){cancelMotion(label,'save-step');return;}
   playMotion(label,'save-step',[
     {opacity:.6,translate:'0 3px'},{opacity:1,translate:'none'}
   ],{duration:motion.shift,easing:motion.settle});
 }).observe(save,{attributes:true,attributeFilter:['data-step']});
 const clearReason=()=>{clearTimeout(reasonTimer);reason=undefined;spoken.textContent='';};
 const clear=()=>{clearTimeout(delay);clearTimeout(expire);notice=undefined;};
 const resolve=()=>{
   if(current?.action?.valid&&!current.action.valid()){clearReason();render();return;}
   const id=current?.action?.id;
   if(!id)return;
   const button=get(id);
   if(files.matches(':popover-open'))files.hidePopover();
   clearReason();render();
   if(button?.matches(unavailable))explain(accessReason(button));
   else button?.click();
 };
 action.onclick=more.onclick=resolve;
 const explain=(why:AccessReason)=>{
   clearTimeout(reasonTimer);
   reason={...why,kind:'reason'};
   if(spoken.textContent!==why.message)spoken.textContent=why.message;
   render();
   reasonTimer=window.setTimeout(()=>{
     if(files.matches(':popover-open')||action===document.activeElement)return;
     clearReason();render();
   },why.action?12000:6000);
 };
 document.addEventListener('illustro:access-reason',event=>explain((event as CustomEvent<AccessReason>).detail));
 function update(){
   const message=status.textContent?.trim()??'',kind=feedback(message);
   if(notice?.message===message)return;
   clear();
   if(kind==='important'&&/容量|未保存|失敗|エラー|救出/.test(message))clearReason();
   // The export dialog closes before encoding. Keep its immediate handoff visible.
   if(kind==='pending'&&message!==imageExportPending)delay=window.setTimeout(()=>{notice={message,kind};render();},420);
   else if(kind!=='quiet'){
     notice={message,kind};
     if(kind==='result')expire=window.setTimeout(()=>{
       if(!files.matches(':popover-open')){notice=undefined;render();}
     },3500);
   }
   render();
 }
 new MutationObserver(update).observe(status,{childList:true,characterData:true,subtree:true});
 for(const node of [progress,hold])if(node)new MutationObserver(render).observe(node,{childList:true,attributes:true,attributeFilter:['hidden']});
 const reset=()=>{clear();clearReason();render();};
 window.addEventListener('hashchange',reset);
 files.addEventListener('toggle',()=>{
   if(files.matches(':popover-open'))return;
   if(notice?.kind==='result')clear();
   if(reason)clearReason();
   render();
 });
 // Native disabled controls do not dispatch click. Explain a tap without ever
 // enabling the control, capturing the pointer or suppressing a scroll.
 let press:{node:HTMLElement;x:number;y:number;id:number}|undefined;
 document.addEventListener('pointerdown',e=>{
   press=undefined;
   if(!(e.target instanceof Element)||app.inert||e.target.closest(kept))return;
   if((reason||notice?.kind==='result'||notice?.kind==='important')&&!e.target.closest('#fileActions'))reset();
   const node=e.target.closest<HTMLElement>(unavailable);
   if(node&&app.contains(node)&&e.isPrimary&&e.button===0)press={node,x:e.clientX,y:e.clientY,id:e.pointerId};
 },true);
 document.addEventListener('pointercancel',()=>{press=undefined;},true);
 document.addEventListener('pointerup',e=>{
   if(!press||press.id!==e.pointerId)return;
   const {node,x,y}=press;press=undefined;
   if(node.isConnected&&node.matches(unavailable)&&Math.hypot(x-e.clientX,y-e.clientY)<10){
     const glyph=node.querySelector('.ui-icon');
     if(glyph)playMotion(glyph,'unavailable',[
       {translate:'none'},{translate:'-2px 0',offset:.24},{translate:'1.5px 0',offset:.62},{translate:'none'}
     ],{duration:motion.enter,easing:'ease-in-out'});
     explain(accessReason(node));
   }
 },true);
 document.addEventListener('click',e=>{
   if(!e.detail&&e.target instanceof Element&&app.contains(e.target)){
     const node=e.target.closest<HTMLElement>('[aria-disabled=true]');
     if(node)explain(accessReason(node));
   }
 },true);
 new MutationObserver(()=>{if(reason||notice)reset();}).observe(get('canvas')!,{attributes:true,attributeFilter:['data-document-id']});
 render();
}

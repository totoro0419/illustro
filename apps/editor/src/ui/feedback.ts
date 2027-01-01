import {mountFeedback} from './workspaceFeedback';
import {feedback} from './feedbackKind';
export {feedback} from './feedbackKind';

export function installFeedback(status:HTMLElement){
 // The workspace is assembled synchronously after the shell.
 queueMicrotask(()=>mountFeedback(status));
 // Local editor status outputs also serve screen readers. Never hide controls,
 // numeric values, validation errors or prompts contained in an output.
 const dock=document.getElementById('rightDock')!;
 new MutationObserver(records=>{
   for(const {target} of records){
     const out=target instanceof HTMLOutputElement?target:target.parentElement;
     if(!(out instanceof HTMLOutputElement)||out.getAttribute('role')!=='status')continue;
     const text=out.textContent?.trim()??'';
     out.classList.toggle('quietFeedback',!!text&&!out.childElementCount&&feedback(text)==='quiet');
   }
 }).observe(dock,{childList:true,subtree:true,characterData:true});
}

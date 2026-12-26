import {hex,type ForegroundColor} from './model';
import {uiLocale} from '../ui/language';

// A fixed slot swaps the two working colors. The neighbors follow actual
// marks on the canvas, not intermediate slider values or palette browsing.
export function installPaintReturn(state:ForegroundColor,anchor:HTMLElement){
 const strip=document.createElement('div');
 strip.id='paintReturn';strip.role='group';
 const slots=Array.from({length:6},(_,index)=>{
   const b=document.createElement('button');b.type='button';
   const dot=document.createElement('i');dot.ariaHidden='true';b.append(dot);
   b.onclick=()=>{
     const color=index?state.history[index-1]:state.previous;
     if(color)state.choose(color,state.sourceFor(color));
   };
   strip.append(b);
   return b;
 });
 anchor.after(strip);
 let previous='',current='',history:typeof state.history|undefined;
 const update=()=>{
   if(state.isEditing)return;
   const next=hex(state.current),last=hex(state.previous);
   if(previous===last&&current===next&&history===state.history)return;
   const english=uiLocale()==='en-US';
   strip.ariaLabel=english?'Working colors':'作業中の色';
   strip.hidden=next===last&&!state.history.length;
   slots.forEach((b,index)=>{
     const color=index?state.history[index-1]:state.previous;
     b.hidden=!color;
     if(!color)return;
     const code=hex(color);
     const label=index?(english?'Recent color ':'最近の色 ')+(index)+' ':
       (english?'Swap with previous color ':'直前の色と入れ替える ');
     if(b.dataset.hex!==code){
       b.dataset.hex=code;b.style.setProperty('--swatch',code);
     }
     b.title=b.ariaLabel=label+code;
     if(index)b.ariaPressed=String(next===code);
     else b.disabled=next===last;
   });
   previous=last;current=next;history=state.history;
 };
 state.subscribe(update);update();
 window.addEventListener('illustro:language-change',()=>{previous='';update();});
}

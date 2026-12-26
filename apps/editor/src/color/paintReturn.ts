import {hex,type RGB,type ForegroundColor} from './model';
import {otherInks} from './layerInks';
import {uiLocale} from '../ui/language';

// A fixed slot swaps the two working colors. The neighbors follow actual
// marks on the canvas, not intermediate slider values or palette browsing.
export function installPaintReturn(state:ForegroundColor,anchor:HTMLElement,local:()=>readonly RGB[]|undefined){
 const strip=document.createElement('div');
 strip.id='paintReturn';strip.role='group';
 const arrows='<svg aria-hidden="true" viewBox="0 0 20 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M1 4h16l-3-3M19 8H3l3 3"/></svg>';
 let alternatives:typeof state.history=[];
 const slots=Array.from({length:6},(_,index)=>{
   const b=document.createElement('button');b.type='button';
   if(!index)b.innerHTML=arrows;
   const dot=document.createElement('i');dot.ariaHidden='true';b.append(dot);
   b.onclick=()=>{
     const color=index?alternatives[index-1]:state.previous;
     if(color)state.choose(color,state.sourceFor(color));
   };
   strip.append(b);
   return b;
 });
 const inks=anchor.parentElement?.querySelector('#studioInks');
 if(inks)inks.append(strip);else anchor.after(strip);
 // A stable thumb target beside the current color, independent of an open
 // sheet. Reuse the same foreground transaction as the wide-screen strip.
 const swap=document.createElement('button');
 swap.id='handSwapColor';swap.type='button';
 swap.innerHTML='<i aria-hidden="true"></i>'+arrows;
 const align=()=>{const current=document.getElementById('studioColor');if(current?.parentElement?.id==='handBar')current.before(swap);else swap.remove();};
 const mobile=matchMedia('(max-width:679px),(max-height:500px)');
 mobile.addEventListener('change',align);align();
 swap.onclick=()=>slots[0]!.click();
 let remembered:readonly RGB[]|undefined;
 let previous='',current='',history:typeof state.history|undefined;
 const update=()=>{
   if(state.isEditing)return;
   const next=hex(state.current),last=hex(state.previous),layer=local();
   if(previous===last&&current===next&&history===state.history&&remembered===layer)return;
   remembered=layer;
   const english=uiLocale()==='en-US';
   strip.ariaLabel=english?'Working colors':'作業中の色';
   alternatives=otherInks(state.current,state.previous,layer?.length?[...layer,...state.history]:state.history);
   strip.hidden=next===last&&!alternatives.length;
   slots.forEach((b,index)=>{
     const color=index?alternatives[index-1]:state.previous;
     b.hidden=!color;delete b.dataset.layerInk;
     if(!color){delete b.dataset.hex;return;}
     const code=hex(color);
     const used=index&&layer?.some(c=>hex(c)===code);
     if(used)b.dataset.layerInk=code;
     const label=used?(english?'Used on this layer ':'このレイヤーで使った色 '):index?(english?'Recent color ':'最近の色 ')+(index)+' ':
       (english?'Swap with previous color ':'直前の色と入れ替える ');
     if(b.dataset.hex!==code){
       b.dataset.hex=code;b.style.setProperty('--swatch',code);
     }
     b.title=b.ariaLabel=label+code;
     if(!index){
       b.disabled=swap.disabled=next===last;
       swap.style.setProperty('--swatch',code);
       swap.ariaLabel=swap.title=b.title;
       swap.dataset.hex=code;
     }
   });
   previous=last;current=next;history=state.history;
 };
 state.subscribe(update);update();
 window.addEventListener('illustro:language-change',()=>{previous='';update();});
 return update;
}

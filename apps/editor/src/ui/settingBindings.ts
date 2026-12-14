import {fromHex,hex,hsvToRgb,rgbToHsv} from '../color/model';

const emit=(field:HTMLInputElement,type='input')=>field.dispatchEvent(new Event(type,{bubbles:true}));

/** The input stays the owner of constraints and native text/IME editing.
 * A drag edits the same value and commits once, on release. */
export function installSettingBindings(){
 const number=(node:EventTarget|null)=>node instanceof HTMLInputElement&&node.type==='number'&&!node.disabled&&!node.readOnly?node:null;
 const before=new WeakMap<HTMLInputElement,string>();
 let drag:{field:HTMLInputElement;id:number;x:number;start:number;original:string;moved:boolean}|undefined;
 function finish(cancel:boolean){
   const d=drag;drag=undefined;
   if(!d)return;
   const f=d.field;
   if(f.hasPointerCapture(d.id))f.releasePointerCapture(d.id);
   if(!d.moved)return;
   if(cancel){f.value=d.original;emit(f);}
   else if(f.value!==d.original){emit(f,'change');before.set(f,f.value);}
   f.classList.remove('scrubbing');
 }
 document.addEventListener('focusin',event=>{
   const f=number(event.target);if(f)before.set(f,f.value);
 });
 document.addEventListener('keydown',event=>{
   if(event.isComposing)return;
   if(event.key==='Escape'&&drag?.moved){event.preventDefault();event.stopPropagation();finish(true);return;}
   const f=number(event.target);if(!f)return;
   if(event.key==='Escape'&&before.has(f)){
     event.preventDefault();event.stopPropagation();
     f.value=before.get(f)!;emit(f);f.blur();
   }else if(event.key==='Enter'&&!f.validity.valid){
     event.preventDefault();event.stopPropagation();f.select();
   }else if(event.key==='Enter'&&!f.closest('form')){
     queueMicrotask(()=>{if(!event.defaultPrevented)f.blur();});
   }else if(['ArrowUp','ArrowDown'].includes(event.key)&&(event.shiftKey||f.step==='any')){
     event.preventDefault();event.stopPropagation();
     adjust(f,f.valueAsNumber||0,(event.key==='ArrowUp'?1:-1)*(event.shiftKey?10:1));
     emit(f);
   }
 },true);
 function adjust(f:HTMLInputElement,start:number,ticks:number){
   const step=f.step==='any'?(f.id==='sizeNumber'?Math.max(.01,10**(Math.floor(Math.log10(Math.max(.1,start)))-1)):.1):Number(f.step)||1;
   const min=f.min===''?-Infinity:Number(f.min),max=f.max===''?Infinity:Number(f.max);
   const value=Math.min(max,Math.max(min,start+ticks*step));
   f.value=String(Number(value.toFixed(10)));
 }
 document.addEventListener('pointerdown',event=>{
   const f=number(event.target);
   if(!f||drag||!event.isPrimary||event.button||!Number.isFinite(f.valueAsNumber)||!f.validity.valid)return;
   drag={field:f,id:event.pointerId,x:event.clientX,start:f.valueAsNumber,original:f.value,moved:false};
 },true);
 document.addEventListener('pointermove',event=>{
   const d=drag;if(!d||event.pointerId!==d.id)return;
   const dx=event.clientX-d.x,f=d.field;
   if(!d.moved){
     if(Math.abs(dx)<6)return;
     if(!f.isConnected||!event.buttons||f.disabled){finish(true);return;}
     f.setPointerCapture(d.id);d.moved=true;f.classList.add('scrubbing');
   }
   event.preventDefault();
   const old=f.value;
   adjust(f,d.start,Math.trunc(dx/(event.altKey?14:4))*(event.shiftKey?10:1));
   if(old!==f.value)emit(f);
 },true);
 for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)
   document.addEventListener(type,event=>{if(drag?.id===event.pointerId)finish(type!=='pointerup');},true);
 window.addEventListener('blur',()=>finish(true));

 // A draft color cannot notify or mutate the target until accepted.
 document.addEventListener('click',event=>{
   const f=event.target;
   if(!(f instanceof HTMLInputElement)||f.type!=='color'||f.disabled)return;
   event.preventDefault();
   const initial=f.value;
   const dialog=document.createElement('dialog');dialog.className='studio-color';
   dialog.innerHTML='<form method="dialog"><h2>色を指定</h2><div><i></i><input type="text" aria-label="HEX" maxlength="7" spellcheck="false"></div>'+
     ['色相','彩度','明るさ'].map((label,i)=>'<label>'+label+'<input type="range" min="0" max="'+(i?100:359)+'" step="1"></label>').join('')+
     '<footer><button type="button">取消</button><button type="submit">適用</button></footer></form>';
   document.body.append(dialog);
   const input=dialog.querySelector('input')!,chip=dialog.querySelector('i')!,ranges=dialog.querySelectorAll<HTMLInputElement>('[type=range]');
   const sync=()=>{
     const color=fromHex(input.value);
     dialog.querySelector('button[type=submit]')!.toggleAttribute('disabled',!color);
     if(!color)return;
     const {h,s,v}=rgbToHsv(color);
     [h,s*100,v*100].forEach((val,i)=>ranges[i]!.value=String(Math.round(val)));
     chip.style.background=hex(color);
   };
   input.value=initial;input.oninput=sync;sync();
   ranges.forEach(r=>r.oninput=()=>{
     input.value=hex(hsvToRgb(+ranges[0]!.value,+ranges[1]!.value/100,+ranges[2]!.value/100));
     chip.style.background=input.value;dialog.querySelector('button[type=submit]')!.removeAttribute('disabled');
   });
   dialog.querySelector('button')!.onclick=()=>dialog.close();
   dialog.onsubmit=e=>{
     e.preventDefault();const c=fromHex(input.value);if(!c)return;
     dialog.close();
     if(!f.isConnected||f.disabled||f.value!==initial)return;
     f.value=hex(c);if(f.value!==initial){emit(f);emit(f,'change');}
   };
   dialog.onclose=()=>dialog.remove();dialog.showModal();input.select();
 },true);
}

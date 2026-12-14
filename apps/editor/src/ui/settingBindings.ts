import {fromHex,hex,hsvToRgb,rgbToHsv} from '../color/model';

const emit=(field:HTMLInputElement,type='input')=>field.dispatchEvent(new Event(type,{bubbles:true}));

/** The input stays the owner of constraints and native text/IME editing.
 * A drag edits the same value and commits once, on release. */
export function installSettingBindings(){
 const number=(node:EventTarget|null)=>node instanceof HTMLInputElement&&node.type==='number'&&!node.disabled&&!node.readOnly?node:null;
 const before=new WeakMap<HTMLInputElement,string>();
 // The number field remains the value owner, so all existing validators and
 // form handlers work. The visible step control and all stepping gestures are
 // ours, rather than a browser or OS spinner.
 let focused:HTMLInputElement|null=null,keyboardChanged:{field:HTMLInputElement;value:string}|null=null;
 const stepper=document.createElement('div');stepper.className='studio-number-stepper';
 stepper.hidden=true;stepper.setAttribute('role','group');stepper.setAttribute('aria-label','数値の微調整');
 const stepButtons=[-1,1].map(dir=>{
   const b=document.createElement('button');b.type='button';b.tabIndex=-1;
   b.textContent=dir<0?'−':'＋';b.ariaLabel=dir<0?'1段階減らす':'1段階増やす';
   b.onpointerdown=e=>e.preventDefault();
   b.onclick=()=>{
     const f=focused;if(!f||f.disabled||f.readOnly)return;
     const old=f.value;
     adjust(f,Number.isFinite(f.valueAsNumber)?f.valueAsNumber:0,dir);
     if(f.value!==old){emit(f);emit(f,'change');before.set(f,f.value);}
     f.focus({preventScroll:true});
   };
   stepper.append(b);return b;
 });
 document.body.append(stepper);
 const positionStepper=()=>{
   const f=focused;
   if(!f?.isConnected||f.disabled||f.readOnly||!f.checkVisibility()){hideStepper();return;}
   const rect=f.getBoundingClientRect(),vp=window.visualViewport;
   const left=(vp?.offsetLeft??0)+4,top=(vp?.offsetTop??0)+4;
   const right=left+(vp?.width??innerWidth)-8,bottom=top+(vp?.height??innerHeight)-8;
   if(rect.bottom<top||rect.top>bottom){hideStepper();return;}
   const w=stepper.offsetWidth||88,h=stepper.offsetHeight||36;
   stepper.style.left=Math.max(left,Math.min(right-w,rect.right-w))+'px';
   stepper.style.top=Math.max(top,Math.min(bottom-h,rect.top-h-4>=top?rect.top-h-4:rect.bottom+4))+'px';
   stepButtons.forEach(b=>b.disabled=f.disabled||f.readOnly);
 };
 function hideStepper(){stepper.hidden=true;focused=null;}
 function showStepper(f:HTMLInputElement){
   focused=f;
   // Keep focus on the numeric field. A second top-layer popover can
   // redirect browser focus away from the field inside a popover/dialog.
   const host=f.closest('dialog[open], [popover]:popover-open')??document.body;
   if(stepper.parentElement!==host)host.append(stepper);
   stepper.hidden=false;positionStepper();
 }
 function commitKeyboard(){
   if(!keyboardChanged)return;
   const {field:f,value}=keyboardChanged;keyboardChanged=null;
   if(!f.isConnected||f.disabled||f.readOnly)return;
   // Rendering can synchronize the original field between keydown and keyup.
   // Commit the user's intended value, not the stale value from the render.
   f.value=value;emit(f,'change');before.set(f,f.value);
 }
 window.addEventListener('resize',()=>{if(focused)positionStepper();});
 window.visualViewport?.addEventListener('resize',()=>{if(focused)positionStepper();});
 document.addEventListener('scroll',()=>{if(focused)positionStepper();},{capture:true,passive:true});
 document.addEventListener('focusout',event=>{
   if(event.target===keyboardChanged?.field)commitKeyboard();
   if(event.target===focused)hideStepper();
 });
 document.addEventListener('keyup',event=>{if(event.key==='ArrowUp'||event.key==='ArrowDown')commitKeyboard();},true);
 let drag:{field:HTMLInputElement;id:number;x:number;start:number;original:string;value:string;moved:boolean}|undefined;
 let lastScrub=0;
 function finish(cancel:boolean){
   const d=drag;drag=undefined;
   if(!d)return;
   const f=d.field;
   if(f.hasPointerCapture(d.id))f.releasePointerCapture(d.id);
   if(!d.moved)return;
   lastScrub=performance.now();
   if(cancel){f.value=d.original;emit(f);}
   else if(d.value!==d.original&&f.isConnected&&!f.disabled){f.value=d.value;emit(f,'change');before.set(f,f.value);}
   f.classList.remove('scrubbing');
 }
 document.addEventListener('focusin',event=>{
   const f=number(event.target);if(f){before.set(f,f.value);showStepper(f);}
 });
 document.addEventListener('click',event=>{
   const f=number(event.target);if(f&&document.activeElement===f&&performance.now()-lastScrub>250)showStepper(f);
 },true);
 document.addEventListener('keydown',event=>{
   if(event.isComposing)return;
   if(event.key==='Escape'&&drag?.moved){event.preventDefault();event.stopPropagation();finish(true);return;}
   const f=number(event.target);if(!f)return;
   if(event.key==='Escape'&&before.has(f)){
     event.preventDefault();event.stopPropagation();
     keyboardChanged=null;f.value=before.get(f)!;emit(f);f.blur();
   }else if(event.key==='Enter'&&!f.validity.valid){
     event.preventDefault();event.stopPropagation();f.select();
   }else if(event.key==='Enter'&&!f.closest('form')){
     queueMicrotask(()=>{if(!event.defaultPrevented)f.blur();});
   }else if(['ArrowUp','ArrowDown'].includes(event.key)){
     event.preventDefault();event.stopImmediatePropagation();
     if(keyboardChanged&&keyboardChanged.field!==f)commitKeyboard();
     const old=keyboardChanged?.field===f?keyboardChanged.value:f.value;
     const start=old!==''&&Number.isFinite(Number(old))?Number(old):0;
     adjust(f,start,(event.key==='ArrowUp'?1:-1)*(event.shiftKey?10:1),event.altKey);
     if(f.value!==old){const value=f.value;emit(f);keyboardChanged={field:f,value};}
   }
 },true);
 function adjust(f:HTMLInputElement,start:number,ticks:number,fine=false){
   const any=f.step==='any';
   const step=any?(f.id==='sizeNumber'?Math.max(.01,10**(Math.floor(Math.log10(Math.max(.1,Math.abs(start))))-1)):.1):Number(f.step)||1;
   const min=f.min===''?-Infinity:Number(f.min),max=f.max===''?Infinity:Number(f.max);
   const base=Number.isFinite(min)?min:Number(f.getAttribute('value'))||0;
   const raw=start+ticks*step*(any&&fine ? .1 : 1);
   const snapped=any?raw:base+Math.round((raw-base)/step)*step;
   const lo=any||!Number.isFinite(min)?min:base+Math.ceil((min-base)/step-1e-9)*step;
   const hi=any||!Number.isFinite(max)?max:base+Math.floor((max-base)/step+1e-9)*step;
   f.value=String(Number(Math.min(hi,Math.max(lo,snapped)).toFixed(10)));
 }
 document.addEventListener('pointerdown',event=>{
   const f=number(event.target);
   if(!f||drag||!event.isPrimary||event.button||!Number.isFinite(f.valueAsNumber)||!f.validity.valid)return;
   drag={field:f,id:event.pointerId,x:event.clientX,start:f.valueAsNumber,original:f.value,value:f.value,moved:false};
 },true);
 document.addEventListener('pointermove',event=>{
   const d=drag;if(!d||event.pointerId!==d.id)return;
   const dx=event.clientX-d.x,f=d.field;
   if(!d.moved){
     if(Math.abs(dx)<6)return;
     if(!f.isConnected||!event.buttons||f.disabled){finish(true);return;}
     f.setPointerCapture(d.id);d.moved=true;f.classList.add('scrubbing');hideStepper();
   }
   event.preventDefault();
   const old=f.value;
   adjust(f,d.start,Math.trunc(dx/(event.altKey?14:4))*(event.shiftKey?10:1),event.altKey);
   d.value=f.value;
   if(old!==f.value)emit(f);
 },true);
 for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)
   document.addEventListener(type,event=>{if(drag?.id===event.pointerId)finish(type!=='pointerup');},true);
 window.addEventListener('blur',()=>{finish(true);commitKeyboard();hideStepper();});

 // Keep the original color field as the value owner. Input is live,
 // while change fires once on dismissal, including keyboard dismissal.
 document.addEventListener('click',event=>{
   const f=event.target;
   if(!(f instanceof HTMLInputElement)||f.type!=='color'||f.disabled)return;
   event.preventDefault();
   const initial=f.value,dialog=document.createElement('div');
   dialog.className='studio-color';dialog.popover='auto';dialog.role='dialog';dialog.ariaLabel='色を指定';
   dialog.innerHTML='<div class="studio-color-head"><i></i><input type="text" aria-label="HEX" maxlength="7" spellcheck="false"><button aria-label="閉じる" type="button">×</button></div>'+
     ['色相','彩度','明るさ'].map((label,i)=>'<label>'+label+'<input type="range" min="0" max="'+(i?100:359)+'" step="1"></label>').join('');
   document.body.append(dialog);
   const input=dialog.querySelector('input')!,chip=dialog.querySelector('i')!,ranges=dialog.querySelectorAll<HTMLInputElement>('[type=range]');
   const update=(value:string)=>{
     chip.style.background=value;
     if(f.isConnected&&!f.disabled&&f.value!==value.toLowerCase()){f.value=value;emit(f);}
   };
   const sync=()=>{
     const color=fromHex(input.value);
     input.ariaInvalid=String(!color);
     if(!color)return;
     const {h,s,v}=rgbToHsv(color);
     [h,s*100,v*100].forEach((val,i)=>ranges[i]!.value=String(Math.round(val)));
     update(hex(color));
   };
   input.value=initial;input.oninput=sync;sync();
   ranges.forEach(r=>r.oninput=()=>{
     input.value=hex(hsvToRgb(+ranges[0]!.value,+ranges[1]!.value/100,+ranges[2]!.value/100));
     input.ariaInvalid='false';update(input.value);
   });
   dialog.querySelector('button')!.onclick=()=>dialog.hidePopover();
   dialog.onkeydown=e=>{
     if(e.key==='Escape'){e.preventDefault();e.stopPropagation();update(initial);dialog.hidePopover();}
     if(e.key==='Enter'&&e.target===input){e.preventDefault();if(input.ariaInvalid!=='true')dialog.hidePopover();}
   };
   dialog.addEventListener('beforetoggle',e=>{
     if((e as ToggleEvent).newState!=='closed')return;
     if(f.isConnected&&!f.disabled&&f.value!==initial)emit(f,'change');
     queueMicrotask(()=>dialog.remove());
   });
   dialog.showPopover({source:f});
   const rect=f.getBoundingClientRect();
   dialog.style.left=Math.max(4,Math.min(innerWidth-dialog.offsetWidth-4,rect.right-dialog.offsetWidth))+'px';
   dialog.style.top=Math.max(4,Math.min(innerHeight-245,rect.bottom+6))+'px';
   input.select();
 },true);
}

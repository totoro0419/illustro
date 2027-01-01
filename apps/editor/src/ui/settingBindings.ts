import {motion,playMotion} from './motion';
import {drawingMarkKeys} from './drawingMarks';
import {removeAfterExit} from './surfaceMotion';
import {numericUnit} from './numericEditing';
import {fromHex,hex,hsvToRgb,rgbToHsv} from '../color/model';

const emit=(field:HTMLInputElement,type='input')=>field.dispatchEvent(new Event(type,{bubbles:true}));

/** Existing fields own the values and validation; Illustro owns editing. */
export function installSettingBindings(){
 const number=(node:EventTarget|null)=>node instanceof HTMLInputElement&&node.type==='number'&&!node.disabled&&!node.readOnly?node:null;
 const pad=document.createElement('div');pad.id='studioNumberPad';pad.className='studio-number-pad';pad.popover='manual';pad.role='dialog';pad.ariaLabel='数値入力';pad.tabIndex=-1;
 const names:Record<string,string>={back:'1文字削除',clear:'全消去',plus:'1段階増やす',minus:'1段階減らす',sign:'正負切替','.':'小数点'};
 const glyphs:Record<string,string>={back:'⌫',clear:'C',plus:'＋',minus:'−',sign:'±'};
 pad.innerHTML='<header><strong id="studioNumberTitle">数値入力</strong><button type="button" data-key="cancel" aria-label="取り消す">×</button></header>'+
   '<output class="studio-number-display" aria-live="polite"></output><small class="studio-number-limits"></small>'+
   '<div class="studio-number-grid">'+['7','8','9','back','4','5','6','clear','1','2','3','plus','sign','0','.','minus'].map(k=>'<button type="button" data-key="'+k+'" aria-label="'+(names[k]??k)+'">'+(glyphs[k]??k)+'</button>').join('')+'</div>'+
   '<output class="studio-number-error" role="status"></output><footer><button type="button" data-key="start">開始時</button><button type="button" data-key="ok">確定</button></footer>';
 document.body.append(pad);
 const display=pad.querySelector<HTMLOutputElement>('.studio-number-display')!,limits=pad.querySelector<HTMLElement>('.studio-number-limits')!,error=pad.querySelector<HTMLOutputElement>('.studio-number-error')!,title=pad.querySelector<HTMLElement>('#studioNumberTitle')!,ok=pad.querySelector<HTMLButtonElement>('[data-key=ok]')!;
 const restore=pad.querySelector<HTMLButtonElement>('[data-key=start]')!;
 const starts=new WeakMap<HTMLInputElement,{value:string;last:string}>();
 let start='',unit='';
 function remember(f:HTMLInputElement){
   const old=starts.get(f);
   const value=f.dataset.rangeStart??(old?.last===f.value?old.value:f.value);
   starts.set(f,{value,last:f.value});return value;
 }
 let field:HTMLInputElement|null=null,draft='',fresh=true,closing=false,lastScrub=-1000,host:Element|null=null;
 const showMarks=drawingMarkKeys(pad,value=>{draft=value;fresh=true;sync();});
 const stepFor=(f:HTMLInputElement,start:number)=>f.step==='any'?(f.id==='sizeNumber'?Math.max(.01,10**(Math.floor(Math.log10(Math.max(.1,Math.abs(start))))-1)):.1):Number(f.step)||1;
 function adjusted(f:HTMLInputElement,start:number,ticks:number,fine=false){
   const any=f.step==='any',step=stepFor(f,start),min=f.min===''?-Infinity:Number(f.min),max=f.max===''?Infinity:Number(f.max);
   const base=Number.isFinite(min)?min:Number(f.getAttribute('value'))||0;
   const raw=start+ticks*step*(any&&fine ? .1 : 1);
   const snapped=any?raw:base+Math.round((raw-base)/step)*step;
   const hi=any||!Number.isFinite(max)?max:base+Math.floor((max-base)/step+1e-9)*step;
   return String(Number(Math.min(hi,Math.max(min,snapped)).toFixed(10)));
 }
 const valid=(f:HTMLInputElement,value:string)=>{
   if(!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)||!Number.isFinite(Number(value)))return false;
   const check=f.cloneNode(false) as HTMLInputElement;check.disabled=false;check.readOnly=false;check.value=String(Number(value));
   return check.validity.valid;
 };
 const label=(f:HTMLInputElement)=>f.getAttribute('aria-label')??([...(f.labels??[])].map(l=>{
   const c=l.cloneNode(true) as HTMLElement;c.querySelectorAll('input,select,button,output,svg').forEach(x=>x.remove());return c.textContent?.trim();
 }).filter(Boolean).join(' ')||'数値入力');
 function sync(){
   if(!field)return;
   display.value=(draft||'—')+unit;
   restore.hidden=!valid(field,start);
   restore.disabled=start===draft;
   restore.textContent='開始時 '+start+unit;display.classList.toggle('fresh',fresh);
   const good=valid(field,draft);ok.disabled=!good;
   showMarks(field,draft,unit,good);
   error.value=good||draft===''?'':'入力できる範囲・刻みに合わせてください';
   pad.querySelector<HTMLButtonElement>('[data-key=sign]')!.disabled=field.min!==''&&Number(field.min)>=0;
   const step=stepFor(field,Number(draft)||0);
   pad.querySelector<HTMLButtonElement>('[data-key="."]')!.disabled=field.step!=='any'&&Number.isInteger(step)&&Number.isInteger(Number(field.min||0));
 }
 function position(){
   if(!field)return;
   if(!field.isConnected||field.disabled||!field.checkVisibility()||(host instanceof HTMLDialogElement&&!host.open)||(host?.hasAttribute('popover')&&!host.matches(':popover-open'))){close(false);return;}
   const r=field.getBoundingClientRect(),v=window.visualViewport;
   const left=(v?.offsetLeft??0)+6,top=(v?.offsetTop??0)+6,right=left+(v?.width??innerWidth)-12,bottom=top+(v?.height??innerHeight)-12;
   const w=pad.offsetWidth,h=pad.offsetHeight;
   const below=r.bottom+5,above=r.top-h-5;
   // Beside a value in a short viewport, keep the active field visible.
   const side=above<top&&below+h>bottom&&(r.left-5-w>=left||r.right+5+w<=right);
   const x=side?(r.left-5-w>=left?r.left-5-w:r.right+5):r.right-w;
   const y=side?r.top+(r.height-h)/2:below+h<=bottom?below:above;
   pad.style.left=Math.max(left,Math.min(right-w,x))+'px';
   pad.style.top=Math.max(top,Math.min(bottom-h,y))+'px';
 }
 function valueSettled(f:HTMLInputElement){
   playMotion(f,'number-commit',[
     {boxShadow:'inset 0 -3px var(--a-focus)'},{boxShadow:'inset 0 0 transparent'}
   ],{duration:motion.enter,easing:motion.settle,composite:'add'});
 }
 function close(commit:boolean){
   if(!field||closing)return;
   if(commit&&!valid(field,draft)){sync();return;}
   closing=true;
   const f=field,value=draft;field=null;
   f.classList.remove('studio-number-active');f.setAttribute('aria-expanded','false');
   if(pad.matches(':popover-open'))pad.hidePopover();
   if(commit&&f.isConnected&&!f.disabled&&!f.readOnly){
     const next=String(Number(value));
     if(f.value!==next){f.value=next;emit(f);f.value=next;emit(f,'change');starts.set(f,{value:start,last:f.value});valueSettled(f);}
   }
   closing=false;host=null;
 }
 function open(f:HTMLInputElement){
   if(field===f&&pad.matches(':popover-open'))return;
   if(field)close(false);
   f.inputMode='none';field=f;draft=f.value;fresh=true;
   f.classList.add('studio-number-active');f.setAttribute('aria-expanded','true');
   title.textContent=label(f);
   start=remember(f);
   unit=f.dataset.unit||f.closest('.workspace-range')?.querySelector<HTMLInputElement>('input[type=range]')?.dataset.unit||numericUnit(title.textContent);
   limits.textContent=(f.min!==''||f.max!==''?'範囲 '+(f.min||'制限なし')+' ～ '+(f.max||'制限なし')+'　':'')+(f.step==='any'?'自由入力':'刻み '+(f.step||'1'));
   host=f.closest('dialog[open], [popover]:popover-open')??document.body;
   if(pad.parentElement!==host)host.append(pad);
   if(document.activeElement===f)f.blur();
   pad.showPopover({source:f});sync();position();pad.focus({preventScroll:true});
 }
 function key(k:string,coarse=false,fine=false){
   if(!field)return;
   const previous=draft;
   if(k==='start'){draft=start;fresh=true;}
   if(k==='cancel'){close(false);return;}if(k==='ok'){close(true);return;}
   if(k==='plus'||k==='minus'){
     draft=adjusted(field,Number(draft)||0,(k==='plus'?1:-1)*(coarse?10:1),fine);fresh=false;
   }else if(k==='clear'){draft='';fresh=false;}
   else if(k==='back'){draft=fresh?'':draft.slice(0,-1);fresh=false;}
   else if(k==='sign'){if(field.min===''||Number(field.min)<0){draft=draft.startsWith('-')?draft.slice(1):'-'+draft;fresh=false;}}
   else if(/^\d$/.test(k)||k==='.'){
     if(k==='.'&&pad.querySelector<HTMLButtonElement>('[data-key="."]')!.disabled)return;
     if(fresh){draft='';fresh=false;}
     if(k==='.'&&draft.includes('.'))return;
     if(draft.length>=24)return;
     if(k==='.'&&(draft===''||draft==='-'))draft+='0';
     draft+=k;
   }
   sync();
   if(previous===draft){
     // At either bound, nudge the limits instead of implying a value changed.
     if(k==='plus'||k==='minus')playMotion(limits,'number-limit',[
       {translate:'none'},{translate:k==='plus'?'3px 0':'-3px 0',offset:.32},{translate:'none'}
     ],{duration:motion.shift,easing:motion.settle});
     return;
   }
   const vertical=k==='plus'||k==='minus'||k==='start';
   const next=Number(draft),was=Number(previous);
   const offset=vertical?'0 '+(next>=was?6:-6)+'px':(draft.length>previous.length?5:-5)+'px 0';
   playMotion(display,'number-edit',[
     {translate:offset,opacity:.56},{translate:'none',opacity:1}
   ],{duration:motion.quick,easing:motion.settle});
 }
 pad.addEventListener('click',e=>{
   const b=(e.target as Element).closest<HTMLButtonElement>('button[data-key]');
   if(b&&!b.disabled)key(b.dataset.key!);
 });
 pad.addEventListener('beforetoggle',e=>{if((e as ToggleEvent).newState==='closed'&&field&&!closing){const f=field;field=null;f.classList.remove('studio-number-active');f.setAttribute('aria-expanded','false');host=null;}});
 window.addEventListener('resize',position);window.visualViewport?.addEventListener('resize',position);
 document.addEventListener('scroll',e=>{if(field&&!pad.contains(e.target as Node))position();},{capture:true,passive:true});
 const prepare=(f:HTMLInputElement)=>{
   if(f.inputMode!=='none')f.inputMode='none';
   if(f.getAttribute('aria-haspopup')!=='dialog')f.setAttribute('aria-haspopup','dialog');
   if(f.getAttribute('aria-controls')!==pad.id)f.setAttribute('aria-controls',pad.id);
 };
 const visit=(n:Element)=>{if(n instanceof HTMLInputElement&&n.type==='number')prepare(n);n.querySelectorAll<HTMLInputElement>('input[type=number]').forEach(prepare);};
 visit(document.body);
 new MutationObserver(records=>{for(const r of records){
   if(r.type==='attributes'&&r.target instanceof HTMLInputElement&&r.target.type==='number')prepare(r.target);
   for(const n of r.addedNodes)if(n instanceof Element)visit(n);
 }if(field&&(!field.isConnected||field.disabled||!field.checkVisibility()))close(false);}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['type','inputmode','disabled','hidden']});
 // Touch and pen never focus the native input; keyboard traversal goes straight to the pad.
 document.addEventListener('focusin',e=>{const f=number(e.target);if(f&&!closing)open(f);},true);
 window.addEventListener('keydown',e=>{
   if(e.isComposing)return;
   if(!field){const f=number(e.target);if(f&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open(f);}return;}
   const k=e.key;
   const mapped=k==='Enter'?'ok':k==='Escape'?'cancel':k==='Backspace'?'back':k==='Delete'?'clear':k==='ArrowUp'?'plus':k==='ArrowDown'?'minus':k==='-'?'sign':k===','?'.':k;
   if(!/^\d$/.test(mapped)&&!['ok','cancel','back','clear','plus','minus','sign','.'].includes(mapped))return;
   if(k==='Enter'&&e.target instanceof HTMLButtonElement&&pad.contains(e.target))return;
   e.preventDefault();e.stopImmediatePropagation();key(mapped,e.shiftKey,e.altKey);
 },true);
 let drag:{field:HTMLInputElement;id:number;x:number;start:number;original:string;value:string;moved:boolean}|undefined;
 function finish(cancel:boolean){
   const d=drag;drag=undefined;if(!d)return;
   const f=d.field;
   if(f.hasPointerCapture(d.id))f.releasePointerCapture(d.id);
   if(!d.moved){if(!cancel&&f.isConnected&&!f.disabled)open(f);return;}
   lastScrub=performance.now();
   // Returning to the start does not fire change. Give live previews a
   // terminal event without committing a no-op to other field owners.
   if(cancel||d.value===d.original){
     if(cancel){f.value=d.original;emit(f);}
     emit(f,'studio-scrub-revert');
   }else if(f.isConnected&&!f.disabled){f.value=d.value;emit(f,'change');const state=starts.get(f);if(state)state.last=f.value;valueSettled(f);}
   f.classList.remove('scrubbing');
 }
 document.addEventListener('pointerdown',e=>{
   if(field&&e.target instanceof Node&&!pad.contains(e.target)&&e.target!==field){
     const changed=draft!==field.value;
     close(false);
     // Protect an unfinished number. An untouched field need not swallow
     // the first line or a tap on another action in the canvas strip.
     if(changed&&e.target instanceof Element&&e.target.closest('.surface')){e.preventDefault();e.stopImmediatePropagation();return;}
   }
   const f=number(e.target);if(!f||drag||!e.isPrimary||e.button)return;
   e.preventDefault();prepare(f);remember(f);
   drag={field:f,id:e.pointerId,x:e.clientX,start:Number.isFinite(f.valueAsNumber)?f.valueAsNumber:0,original:f.value,value:f.value,moved:false};
   try{f.setPointerCapture(e.pointerId);}catch{/* detached target */}
 },true);
 document.addEventListener('pointermove',e=>{
   const d=drag;if(!d||e.pointerId!==d.id)return;
   const dx=e.clientX-d.x,f=d.field;
   if(!d.moved){if(Math.abs(dx)<8)return;if(field)close(false);d.moved=true;f.classList.add('scrubbing');}
   e.preventDefault();const old=d.value;
   d.value=adjusted(f,d.start,Math.trunc(dx/(e.altKey?14:4))*(e.shiftKey?10:1),e.altKey);
   if(d.value!==old){f.value=d.value;emit(f);}
 },true);
 for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)document.addEventListener(type,e=>{if(drag?.id===e.pointerId)finish(type!=='pointerup');},true);
 document.addEventListener('click',e=>{
   const f=number(e.target);
   if(f){e.preventDefault();if(performance.now()-lastScrub>250)open(f);}
 },true);
 window.addEventListener('blur',()=>{finish(true);close(false);});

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
   });
   dialog.addEventListener('toggle',e=>{
     if((e as ToggleEvent).newState==='closed')removeAfterExit(dialog);
   });
   dialog.showPopover({source:f});
   const rect=f.getBoundingClientRect();
   dialog.style.left=Math.max(4,Math.min(innerWidth-dialog.offsetWidth-4,rect.right-dialog.offsetWidth))+'px';
   dialog.style.top=Math.max(4,Math.min(innerHeight-245,rect.bottom+6))+'px';
   input.select();
 },true);
}

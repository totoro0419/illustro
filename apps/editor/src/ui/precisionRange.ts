import {drawingTicks} from './drawingMarks';

// Enhance continuous drawing controls only. Leave colors, timelines and
// discrete tool selectors to their own input and cancellation protocols.
export function bindPrecisionRange(range:HTMLInputElement,number:HTMLInputElement){
  const size=range.id==='size',drawing=size||range.id==='brushOpacity';
  const angle=range.id==='brushTipAngle'||range.id==='brushTextureRotation'||range.id==='rotation';
  if(!drawing&&range.id!=='layerOpacity'&&!angle&&!range.id.startsWith('brush'))return;
  const ticks=drawing?drawingTicks(range,number):()=>[];
  range.dataset.precision='normal';
  let pointer:number|undefined;
  for(const type of ['pointerup','pointercancel','lostpointercapture'] as const){
    range.addEventListener(type,event=>{
      if(pointer!==undefined&&event.pointerId!==pointer)event.stopImmediatePropagation();
    },true);
  }
  range.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||pointer!==undefined){
      event.preventDefault();event.stopImmediatePropagation();return;
    }
  },true);
  range.addEventListener('pointerdown',event=>{
    if(event.button!==0||range.disabled||event.defaultPrevented||matchMedia('(forced-colors: active)').matches)return;
    const min=Number(range.min||0),max=Number(range.max||100);
    const bounds=range.getBoundingClientRect(),width=bounds.width-16;
    if(max<=min||width<=0)return;
    try{range.setPointerCapture(event.pointerId);}catch{return;}
    event.preventDefault();
    pointer=event.pointerId;
    const initial=range.valueAsNumber;
    // Chrome also runs native touch range editing after a canceled
    // pointerdown. Ignore those duplicate updates without canceling
    // touchstart, so vertical swipes can still scroll a dock.
    let applied=range.value;
    const suppressNative=(e:Event)=>{
      if(e.isTrusted){e.stopImmediatePropagation();range.value=applied;}
    };
    if(event.pointerType==='touch'){
      range.addEventListener('input',suppressNative,true);
      range.addEventListener('change',suppressNative,true);
    }
    const active=new AbortController(),opts={signal:active.signal};
    const stops=ticks().slice();
    const stop=(value:number)=>stops.push({value,fraction:(value-min)/(max-min)});
    if(angle)for(let deg=Math.ceil(min/90)*90;deg<=max;deg+=90)stop(deg);
    if(range.id==='layerOpacity'||range.id==='brushOpacity')stop(50);
    const start=(initial-min)/(max-min);
    const down=(event.clientX-bounds.left-8)/width;
    const thumb=Math.abs(down-start)*width<=8;
    let x=event.clientX,fraction=thumb?start:down,changed=false,sampled=thumb;
    const input=(field:HTMLInputElement)=>{changed=true;field.dispatchEvent(new Event('input',{bubbles:true}));applied=range.value;};
    let awaitingDirection=event.pointerType==='touch'&&!drawing;
    const move=(e:PointerEvent)=>{
      if(e.pointerId!==pointer||range.disabled)return;
      if(awaitingDirection){
        const horizontal=Math.abs(e.clientX-event.clientX),vertical=Math.abs(e.clientY-event.clientY);
        if(e.type==='pointermove'&&(horizontal<4||horizontal<vertical))return;
        if(vertical>horizontal&&vertical>=4)return;
        awaitingDirection=false;
      }
      const dx=e.clientX-x;
      x=e.clientX;
      // Integrate horizontal deltas. Moving away or returning vertically
      // must not remap the knob to the finger's absolute X coordinate.
      const distance=Math.max(0,Math.abs(e.clientY-event.clientY)-16);
      const speed=e.shiftKey ? .1 : Math.max(.08,1/(1+(distance/34)**2));
      const mode=speed<.8?'fine':'normal';
      if(range.dataset.precision!==mode){
        if(mode==='fine'&&sampled)fraction=(range.valueAsNumber-min)/(max-min);
        range.dataset.precision=mode;
      }
      if(!dx&&sampled)return;
      sampled=true;
      fraction=Math.max(0,Math.min(1,fraction+dx*speed/width));
      let snapped:number|undefined;
      if(speed>=.8&&fraction>0&&fraction<1){
        let best=Math.min(3.5,width*.02);
        for(const tick of stops){
          const gap=Math.abs(tick.fraction-fraction)*width;
          if(gap<=best){snapped=tick.value;best=gap;}
        }
      }
      // A non-linear size track cannot represent every saved pixel count.
      // Pass exact favorites through the same numeric path as the keypad.
      if(size&&snapped!==undefined){
        if(number.valueAsNumber!==snapped){number.value=String(snapped);input(number);}
        return;
      }
      const old=range.value;
      range.value=String(snapped??min+fraction*(max-min));
      if(old!==range.value)input(range);
    };
    const finish=()=>{
      active.abort();
      if(event.pointerType==='touch'){
        range.removeEventListener('input',suppressNative,true);
        // Native change follows pointerup in the same task.
        setTimeout(()=>range.removeEventListener('change',suppressNative,true),0);
      }
      pointer=undefined;
      range.dataset.precision='normal';
      if(range.hasPointerCapture(event.pointerId))range.releasePointerCapture(event.pointerId);
    };
    const abort=()=>{
      if(pointer===undefined)return;
      // Delegate rollback to the owner, including native layer preview
      // cancellation and exact (not quantized) brush-size restoration.
      range.dispatchEvent(new PointerEvent('pointercancel',{pointerId:pointer,bubbles:true}));
    };
    range.addEventListener('pointermove',move,opts);
    range.addEventListener('pointerup',e=>{
      if(pointer!==e.pointerId)return;
      move(e);finish();
      if(changed)range.dispatchEvent(new CustomEvent('change',{bubbles:true,detail:'precision-range'}));
    },opts);
    range.addEventListener('pointercancel',e=>{if(e.pointerId===pointer)finish();},opts);
    range.addEventListener('lostpointercapture',e=>{if(e.pointerId===pointer)abort();},opts);
    range.addEventListener('studio-reset-values',finish,opts);
    window.addEventListener('blur',abort,opts);
    window.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();abort();}
    },{...opts,capture:true});
    range.focus({preventScroll:true});
    if(event.pointerType!=='touch')move(event);
  });
}

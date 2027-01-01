import {isTextEditingTarget} from './editingTarget';
import type {BrushSurface} from '../brushSurface';

type ShortcutHost={
  readonly drawing:Pick<BrushSurface,'inputActive'|'samplingColor'|'brushId'|'brushSize'|'brushes'>|null;
  readonly ready:boolean;
  readonly selected:'brush'|'eraser'|'eyedropper';
  readonly activeTool:string;
  readonly wetTool:string;
  activateEyedropper():void;
  restoreDrawingTool():void;
  startEraser(size:number):void;
  restoreBrush(id:string,tool:string):void;
};

type Eraser={
  brush:string;
  tool:string;
  phase:'held'|'returning';
  pointer:number|undefined;
};

// Only the pressed shortcut owns a return target. Finishing an active stroke
// can delay E release, but neither a new preset nor a new work may inherit it.
export function temporaryTools(host:ShortcutHost){
  let eraser:Eraser|null=null;
  let retry:ReturnType<typeof setTimeout>|undefined;
  let sample:{tool:string;phase:'toggle'|'held'|'released'}|null=null;

  function previousTool(){
    return host.wetTool||(['smartFill','selection','smudge','rulers','shapes'].includes(host.activeTool)?host.activeTool:'');
  }
  function resetEraser(){
    clearTimeout(retry);
    retry=undefined;
    eraser=null;
  }
  function restoreEraser(){
    if(eraser?.phase!=='returning')return;
    const drawing=host.drawing;
    if(drawing?.inputActive){retry=setTimeout(restoreEraser,32);return;}
    const {brush,tool}=eraser;
    resetEraser();
    if(!host.activeTool&&drawing&&host.ready&&host.selected==='eraser'&&drawing.brushes.some(b=>b.id===brush))
      host.restoreBrush(brush,tool);
  }
  function takeSampleReturn(){
    const back=sample?.tool??'';
    sample=null;
    return back;
  }
  return {
    get originalBrush(){return eraser?.brush??null;},
    get holdingColor(){return sample?.phase==='held';},
    get releasedColor(){return sample?.phase==='released';},
    takeSampleReturn,
    rememberSample(){sample??={tool:previousTool(),phase:'toggle'};},
    holdColor(event:KeyboardEvent){
      if(!host.ready||!host.drawing||host.drawing.inputActive||host.selected==='eyedropper')return;
      event.preventDefault();
      sample={tool:previousTool(),phase:'held'};
      host.activateEyedropper();
    },
    releaseColor(){
      if(sample?.phase!=='held')return;
      sample.phase='released';
      if(!host.drawing?.samplingColor)host.restoreDrawingTool();
    },
    holdEraser(event:KeyboardEvent|PointerEvent,pointer?:number){
      const drawing=host.drawing;
      if(eraser||!host.ready||!drawing||drawing.inputActive)return;
      const tool=previousTool();
      if(host.activeTool?!tool:host.selected!=='brush')return;
      const brush=drawing.brushId;
      if(!drawing.brushes.some(b=>b.id===brush))return;
      event.preventDefault();
      eraser={brush,tool,phase:'held',pointer};
      try{host.startEraser(drawing.brushSize);}
      catch{resetEraser();}
    },
    releaseEraser(pointer?:number){
      if(eraser?.phase!=='held'||eraser.pointer!==pointer)return;
      eraser.phase='returning';
      restoreEraser();
    },
    reset(){resetEraser();sample=null;},
  };
}

// Installed once for the app shell. Key release must work after focus changes.
export function installCanvasShortcuts(app:HTMLElement,host:ShortcutHost,history:(direction:'undo'|'redo')=>boolean){
  const keys=temporaryTools(host);
  installHeldEraser(app,host,keys);
  document.addEventListener('keydown',event=>{
    if(isTextEditingTarget(event.target))return;
    const key=event.key.toLowerCase();
    if(event.ctrlKey||event.metaKey){
      if(event.altKey)return;
      const redo=(key==='z'&&event.shiftKey)||(key==='y'&&event.ctrlKey&&!event.metaKey);
      if((key==='z'||redo)&&history(redo?'redo':'undo'))event.preventDefault();
      return;
    }
    if(event.repeat||app.inert||document.querySelector('dialog[open]'))return;
    if(event.key==='Alt')keys.holdColor(event);
    else if(key==='e'&&!event.altKey)keys.holdEraser(event);
  });
  document.addEventListener('keyup',event=>{
    if(event.key==='Alt')keys.releaseColor();
    else if(event.key.toLowerCase()==='e')keys.releaseEraser();
  });
  window.addEventListener('blur',()=>{keys.releaseColor();keys.releaseEraser();});
  window.addEventListener('keydown',event=>{
    if(event.key.toLowerCase()!=='i'||event.altKey||event.ctrlKey||event.metaKey||event.repeat||
       app.inert||document.querySelector('dialog[open]')||isTextEditingTarget(event.target))return;
    event.preventDefault();
    if(host.selected==='eyedropper')host.restoreDrawingTool();
    else host.activateEyedropper();
  });
  return keys;
}

// A normal tap still switches tools. Only a completed hold consumes the
// release click, and only the pointer that started it may return the brush.
function installHeldEraser(app:HTMLElement,host:ShortcutHost,keys:ReturnType<typeof temporaryTools>){
  const selector='#erase,#switchDrawingTool,[data-link=switchDrawingTool],[data-corner-action=erase]';
  let hold:{id:number;button:HTMLElement;timer:number;held:boolean;events:AbortController}|undefined;
  let suppress:HTMLElement|undefined;
  function release(){
    if(!hold)return;
    const {id,button,held,timer,events}=hold;
    hold=undefined;
    clearTimeout(timer);events.abort();
    if(!held)return;
    button.removeAttribute('data-holding-eraser');
    suppress=button;
    keys.releaseEraser(id);
  }
  document.addEventListener('pointerdown',e=>{
    suppress=undefined;
    if(hold||!e.isTrusted||e.button!==0||app.inert||!(e.target instanceof Element))return;
    const button=e.target.closest<HTMLElement>(selector);
    if(!button||button.matches(':disabled')||host.selected!=='brush'||!host.ready)return;
    const events=new AbortController(),options={signal:events.signal,capture:true};
    const timer=window.setTimeout(()=>{
      if(!hold||app.inert||!button.checkVisibility()||button.matches(':disabled')||host.selected!=='brush'||
         keys.originalBrush||document.querySelector('dialog[open]'))return;
      keys.holdEraser(e,e.pointerId);
      if(!keys.originalBrush)return;
      hold.held=true;
      button.setAttribute('data-holding-eraser','');
      try{button.setPointerCapture(e.pointerId);}catch{release();}
    },280);
    hold={id:e.pointerId,button,timer,held:false,events};
    window.addEventListener('pointermove',move=>{
      if(move.pointerId===e.pointerId&&!hold?.held&&Math.hypot(move.clientX-e.clientX,move.clientY-e.clientY)>10)release();
    },options);
    for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)
      window.addEventListener(type,end=>{if(end.pointerId===e.pointerId&&(type!=='lostpointercapture'||end.target===button))release();},options);
    button.addEventListener('contextmenu',event=>event.preventDefault(),options);
    window.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&hold?.held){event.preventDefault();event.stopImmediatePropagation();release();}
    },options);
    window.addEventListener('blur',release,{signal:events.signal});
    window.addEventListener('pagehide',release,{signal:events.signal});
    document.addEventListener('visibilitychange',release,{signal:events.signal});
  },true);
  window.addEventListener('click',e=>{
    if(!suppress||!e.isTrusted||!e.detail||!e.composedPath().includes(suppress))return;
    suppress=undefined;e.preventDefault();e.stopImmediatePropagation();
  },true);
}

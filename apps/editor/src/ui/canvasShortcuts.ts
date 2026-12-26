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
    holdEraser(event:KeyboardEvent){
      const drawing=host.drawing;
      if(eraser||!host.ready||!drawing||drawing.inputActive)return;
      const tool=previousTool();
      if(host.activeTool?!tool:host.selected!=='brush')return;
      const brush=drawing.brushId;
      if(!drawing.brushes.some(b=>b.id===brush))return;
      event.preventDefault();
      eraser={brush,tool,phase:'held'};
      try{host.startEraser(drawing.brushSize);}
      catch{resetEraser();}
    },
    releaseEraser(){
      if(eraser?.phase!=='held')return;
      eraser.phase='returning';
      restoreEraser();
    },
    reset(){resetEraser();sample=null;},
  };
}

function isTextEditingTarget(target:EventTarget|null){
  if(!(target instanceof HTMLElement))return false;
  if(target.closest('[role=combobox]')||target.isContentEditable||
     target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement)return true;
  return target instanceof HTMLInputElement&&!['button','checkbox','radio','range','submit','reset'].includes(target.type);
}

// Installed once for the app shell. Key release must work after focus changes.
export function installCanvasShortcuts(app:HTMLElement,host:ShortcutHost,history:(direction:'undo'|'redo')=>boolean){
  const keys=temporaryTools(host);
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
       (event.target instanceof HTMLElement&&event.target.closest('input,textarea,select,[contenteditable],[role=combobox]')))return;
    event.preventDefault();
    if(host.selected==='eyedropper')host.restoreDrawingTool();
    else host.activateEyedropper();
  });
  return keys;
}

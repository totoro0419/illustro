import {cursorState,type FoundationPreset} from '@illustro/brush-rt';
import {nativeBrushSensors} from '../brushInput';
import {shouldShowPixelGrid} from '../pixelGridVisibility';
import {penEraserInput} from '../stylusButtons';
import {seamlessBounds} from '../canvasView';
import type {BrushSurface} from '../brushSurface';

type ViewportHost={
  readonly drawing:BrushSurface|null;
  readonly ready:boolean;
  readonly eyedropper:boolean;
  readonly cursorEnabled:boolean;
  readonly wetSize:number|undefined;
  readonly documentSize:{width:number;height:number};
  message(text:string):void;
  restoreDrawingTool():void;
  syncSelection():void;
};

// The DOM and mask cache live for one app. Never retain a drawing across a work switch.
export function installCanvasViewport(host:ViewportHost) {
  const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
  function updateViewControls(){
   const state=host.drawing?.viewState;if(!state)return;
    const zoom=byId<HTMLInputElement>('zoomPercent'),zoomValue=String(Math.round(state.zoom*1000)/10);if(zoom.value!==zoomValue)zoom.value=zoomValue;
    const badge=document.getElementById('studioZoom');
    if(badge&&badge.lastElementChild&&badge.lastElementChild.textContent!==zoomValue+'%'){
      badge.lastElementChild.textContent=zoomValue+'%';
      badge.ariaLabel='表示倍率と回転　'+zoomValue+'%';
    }
    const angle=byId<HTMLInputElement>('angleDegree'),angleValue=String(Math.round(state.rotation*180/Math.PI*10)/10);if(angle.value!==angleValue)angle.value=angleValue;
    for(const [id,on] of [['flipH',state.flipX],['flipV',state.flipY]] as const){const button=byId<HTMLButtonElement>(id),value=String(on);if(button.getAttribute('aria-pressed')!==value)button.setAttribute('aria-pressed',value);}
    const tile=byId<HTMLInputElement>('seamless');if(tile)tile.checked=state.seamless;
    const count=byId<HTMLSelectElement>('seamlessCount');count.disabled=!state.seamless;count.value=String(state.repeatRadius);
    updatePixelGrid();
    host.syncSelection();
  }
  const gridToggle=byId<HTMLInputElement>('pixelGridToggle');
  const gridThreshold=byId<HTMLInputElement>('pixelGridThreshold'),gridColor=byId<HTMLInputElement>('pixelGridColor');
  const gridOverlay=byId('pixelGrid'),pixelCoordinates=byId('pixelCoordinates'),gridPage=byId('pixelGridPage');
  try{
   const saved=JSON.parse(localStorage.getItem('illustro.pixel-grid.v1')??'null');
   gridToggle.checked=saved?.enabled===true;
   if(Number.isInteger(saved?.threshold)&&saved.threshold>=400&&saved.threshold<=6400)gridThreshold.value=String(saved.threshold);
   if(typeof saved?.color==='string'&&/^#[a-f0-9]{6}$/i.test(saved.color))gridColor.value=saved.color;
  }catch{}
  function updatePixelGrid(){
   const surface=host.drawing;
   const state=surface?.viewState;
   const visible=shouldShowPixelGrid(gridToggle.checked,state?.zoom??0,gridThreshold.valueAsNumber,!!state);
   gridOverlay.toggleAttribute('hidden',!visible);
   if(!visible||!state||!surface){pixelCoordinates.hidden=true;return;}
   const origin=surface.documentToScreen({x:0,y:0}),c=Math.cos(state.rotation),s=Math.sin(state.rotation);
   const scaleX=state.zoom*(state.flipX?-1:1),scaleY=state.zoom*(state.flipY?-1:1);
   gridPage.setAttribute('transform',`matrix(${c*scaleX} ${s*scaleX} ${-s*scaleY} ${c*scaleY} ${origin.x} ${origin.y})`);
   let x=0,y=0,width=state.documentWidth,height=state.documentHeight;
   if(state.seamless){
    const corners=[{x:0,y:0},{x:state.cssWidth,y:0},{x:0,y:state.cssHeight},{x:state.cssWidth,y:state.cssHeight}]
     .map(point=>surface!.screenToDocument(point));
    x=Math.floor(Math.min(...corners.map(point=>point.x)));
    y=Math.floor(Math.min(...corners.map(point=>point.y)));
    width=Math.ceil(Math.max(...corners.map(point=>point.x)))-x;
    height=Math.ceil(Math.max(...corners.map(point=>point.y)))-y;
    const bounds=seamlessBounds(state.documentWidth,state.documentHeight,state.repeatRadius);
    if(bounds){
     const right=Math.min(x+width,bounds.x+bounds.width),bottom=Math.min(y+height,bounds.y+bounds.height);
     x=Math.max(x,bounds.x);y=Math.max(y,bounds.y);
     width=Math.max(0,right-x);height=Math.max(0,bottom-y);
    }
   }
   for(const [name,value] of Object.entries({x,y,width,height}))gridPage.setAttribute(name,String(value));
  }
  for(const input of [gridToggle,gridThreshold,gridColor])input.onchange=()=>{
   if(!gridThreshold.checkValidity()||!gridThreshold.value)gridThreshold.value='800';
   byId('pixelGridLine').setAttribute('stroke',gridColor.value);
   try{localStorage.setItem('illustro.pixel-grid.v1',JSON.stringify({enabled:gridToggle.checked,threshold:gridThreshold.valueAsNumber,color:gridColor.value}));}catch{}
   updatePixelGrid();
  };
  byId('pixelGridLine').setAttribute('stroke',gridColor.value);
  const canvasViewport=byId('canvas').closest('.surface')!;
  canvasViewport.addEventListener('pointermove',event=>{
   if(gridOverlay.hasAttribute('hidden')||!(event instanceof PointerEvent))return;
   const surface=host.drawing;
   if(!surface)return;
   const rect=surface.viewportRect,point=surface.screenToDocument({x:event.clientX-rect.left,y:event.clientY-rect.top}),root=host.documentSize;
   const wrap=(value:number,span:number)=>((value%span)+span)%span;
   const state=surface.viewState,seamless=state?.seamless;
   const bounds=seamless?seamlessBounds(root.width,root.height,state.repeatRadius):null;
   if(bounds&&(point.x<bounds.x||point.y<bounds.y||point.x>=bounds.x+bounds.width||point.y>=bounds.y+bounds.height)){
    pixelCoordinates.hidden=true;return;
   }
   const x=seamless?wrap(Math.floor(point.x),root.width):Math.floor(point.x);
   const y=seamless?wrap(Math.floor(point.y),root.height):Math.floor(point.y);
   pixelCoordinates.hidden=x<0||y<0||x>=root.width||y>=root.height;
   if(!pixelCoordinates.hidden)pixelCoordinates.textContent='X '+x+' · Y '+y;
  },{passive:true});
  const brushCursor=byId('brushCursor');
  let brushCursorTimer:number|undefined;
  function hideBrushCursor(){
   clearTimeout(brushCursorTimer);
   if(hoverCursorFrame)cancelAnimationFrame(hoverCursorFrame);
   hoverCursorFrame=0;
   lastHoverEvent=null;
   brushCursor.hidden=true;
  }
  function resetViewport(){
   hideBrushCursor();
   brushCursor.style.removeProperty('--brush-cursor-mask');
   pixelCoordinates.hidden=true;
  }
  function displayBrushCursor(x:number,y:number,size:number,zoom:number){
   const diameter=Math.max(8,Math.min(4096,size*zoom));
   brushCursor.style.width=brushCursor.style.height=diameter+'px';
   brushCursor.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-50%)';
   brushCursor.style.borderRadius='';
   brushCursor.removeAttribute('data-tip-mask');
   brushCursor.hidden=false;
  }
  const brushCursorMasks=new WeakMap<FoundationPreset['resources'][string],string>();
  let hoverCursorFrame=0,lastHoverEvent:PointerEvent|null=null;
  function updateHoverBrushCursor(){
   hoverCursorFrame=0;
   const event=lastHoverEvent,drawing=host.drawing,view=drawing?.viewState;
   lastHoverEvent=null;
   if(!event||!drawing||!view||!host.cursorEnabled)return;
   if(drawing.panTool||event.buttons&1||host.eyedropper){hideBrushCursor();return;}
   const wet=host.wetSize;
   if(wet!==undefined){
     const bounds=drawing.viewportRect;
     displayBrushCursor(event.clientX-bounds.left,event.clientY-bounds.top,wet,view.zoom);
     return;
   }
   const preset=(penEraserInput(event,drawing.barrelErases)?drawing.eraserPreset():null)??drawing.preset;
   if(!preset)return;
   const bounds=drawing.viewportRect;
   const state=cursorState(preset,{x:0,y:0,t:event.timeStamp,...nativeBrushSensors(event),
     ...(event.pointerType==='pen'&&event.pressure<=0?{pressure:preset.pressure.fallback}:{})});
   displayBrushCursor(event.clientX-bounds.left,event.clientY-bounds.top,state.size,view.zoom);
   brushCursor.style.height=Math.max(4,Math.min(4096,state.size*state.aspect*view.zoom))+'px';
   brushCursor.style.transform+=' rotate('+view.rotation+'rad) scale('+(view.flipX?-1:1)+','+(view.flipY?-1:1)+') rotate('+state.rotation+'rad)';
   if(state.shape==='rect')brushCursor.style.borderRadius='2px';
   const resource=state.resource?preset.resources[state.resource]:null;
   if(state.shape==='mask'&&resource?.kind==='mask'){
     let image=brushCursorMasks.get(resource);
     if(!image){
       const canvas=document.createElement('canvas');canvas.width=resource.width;canvas.height=resource.height;
       const context=canvas.getContext('2d');
       if(context){
         const mask=new ImageData(resource.width,resource.height);
         for(let i=0;i<resource.alpha.length;i++)mask.data[i*4+3]=resource.alpha[i]!;
         context.putImageData(mask,0,0);
         image=canvas.toDataURL();brushCursorMasks.set(resource,image);
       }
     }
     if(image){
       brushCursor.dataset.tipMask='';
       brushCursor.style.setProperty('--brush-cursor-mask','url('+image+')');
     }
   }
  }
  canvasViewport.addEventListener('pointermove',event=>{
   if(!host.cursorEnabled||!(event instanceof PointerEvent)||event.pointerType==='touch')return;
   lastHoverEvent=event;
   if(!hoverCursorFrame)hoverCursorFrame=requestAnimationFrame(updateHoverBrushCursor);
  },{passive:true});
  canvasViewport.addEventListener('pointerleave',()=>{pixelCoordinates.hidden=true;hideBrushCursor();});
  canvasViewport.addEventListener('pointerdown',hideBrushCursor,{passive:true});
  byId('showBrushSize').onclick=()=>{
   const surface=host.drawing;
   const view=surface?.viewState;
   if(!view||!surface||!host.ready)return;
   hideBrushCursor();
   const size=host.wetSize??surface.brushSize;
   displayBrushCursor(view.cssWidth/2,view.cssHeight/2,size,view.zoom);
   host.message('基準の太さ '+Math.round(size*10)/10+' px。筆圧や先端形状で描画範囲が変わります。');
   brushCursorTimer=window.setTimeout(hideBrushCursor,1800);
  };
  byId('panView').onclick=()=>{
   const surface=host.drawing;
   if(!surface||!host.ready)return;
   if(host.eyedropper)host.restoreDrawingTool();
   surface.panTool=!surface.panTool;
   byId('panView').setAttribute('aria-pressed',String(surface.panTool));
   byId('status').textContent=surface.panTool?'キャンバスをドラッグして移動できます。':'描画に戻りました。';
  };
  const keyboardCanvas=byId('canvas').parentElement!;
  const keyboardCanvasHelp=document.createElement('span');keyboardCanvasHelp.id='keyboardCanvasHelp';
  keyboardCanvasHelp.className='visually-hidden';
  keyboardCanvasHelp.textContent='矢印キーで表示を移動、プラスとマイナスで拡大縮小、Homeで全体表示。';
  keyboardCanvas.prepend(keyboardCanvasHelp);
  keyboardCanvas.tabIndex=0;keyboardCanvas.setAttribute('role','region');
  keyboardCanvas.setAttribute('aria-label','作品キャンバス');keyboardCanvas.setAttribute('aria-describedby',keyboardCanvasHelp.id);
  keyboardCanvas.addEventListener('keydown',event=>{
    const surface=host.drawing;
    if(event.target!==keyboardCanvas||!surface||!host.ready||surface.inputActive||
       event.altKey||event.ctrlKey||event.metaKey)return;
    const step=event.shiftKey?100:24;
    switch(event.key){
      case 'ArrowLeft':surface.panViewBy(step,0);break;
      case 'ArrowRight':surface.panViewBy(-step,0);break;
      case 'ArrowUp':surface.panViewBy(0,step);break;
      case 'ArrowDown':surface.panViewBy(0,-step);break;
      case '+':case '=':surface.zoomView(1.2);break;
      case '-':surface.zoomView(1/1.2);break;
      case 'Home':surface.fitView();break;
      default:return;
    }
    event.preventDefault();event.stopPropagation();
  });
  for(const [id,handler] of Object.entries({fitView:()=>host.drawing?.fitView(),zoomOut:()=>host.drawing?.zoomView(1/1.25),zoomIn:()=>host.drawing?.zoomView(1.25),view100:()=>host.drawing?.viewAt100(),actualPixels:()=>host.drawing?.actualPixels(),resetRotation:()=>host.drawing?.resetRotation(),flipH:()=>host.drawing?.flipView('x'),flipV:()=>host.drawing?.flipView('y')}))byId<HTMLButtonElement>(id).onclick=handler;
  byId<HTMLInputElement>('zoomPercent').onchange=e=>{const n=Number((e.target as HTMLInputElement).value);host.drawing?.setViewZoom(n/100);};
  byId<HTMLInputElement>('angleDegree').onchange=e=>{const n=Number((e.target as HTMLInputElement).value);host.drawing?.setViewRotation(n*Math.PI/180);};
  function updateSeamlessSettings(){
   host.drawing?.setSeamless(byId<HTMLInputElement>('seamless').checked,Number(byId<HTMLSelectElement>('seamlessCount').value));
  }
  byId<HTMLInputElement>('seamless').onchange=updateSeamlessSettings;
  byId<HTMLSelectElement>('seamlessCount').onchange=updateSeamlessSettings;
  return {updateViewControls,updatePixelGrid,hideBrushCursor,resetViewport};
}

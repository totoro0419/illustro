import {cancelMotion,motion,motionAllowed,playMotion,pulseMark} from './motion';
import './controlMotion.css';

// Only for indirect changes and presses too short to show :active. Let
// an existing press, release or pulse finish instead of restarting it.
function pulse(mark:Element){
  if(mark.closest('button:active')||mark.getAnimations().some(a=>
    'transitionProperty' in a&&a.transitionProperty==='scale'))return;
  pulseMark(mark,'control-release',{scale:'1'},{scale:'.94'});
}

// A change of visibility or folder state can synchronously replace the row.
// Find the same layer within the originating list, never a row at the old index.
function layerMark(button:HTMLButtonElement,event:MouseEvent){
  const list=event.composedPath().find(e=>e instanceof Element&&e.matches('#layerList,#layerPageList'));
  const row=button.closest<HTMLElement>('[data-layer-drop],[data-group-drop]');
  if(!(list instanceof Element)||!row)return;
  const attr=row.hasAttribute('data-group-drop')?'data-group-drop':'data-layer-drop';
  const target=list.querySelector('['+attr+'="'+CSS.escape(row.getAttribute(attr)!)+'"]');
  if(button.matches('.layer-folder-toggle')){
    const toggle=target?.querySelector('.layer-folder-toggle');
    const chevron=toggle?.querySelector('.layer-folder-icons .ui-icon:last-child');
    if(chevron&&toggle)playMotion(chevron,'folder-turn',[
      {rotate:toggle.ariaExpanded==='true'?'-90deg':'90deg'},{rotate:'0deg'}
    ],{duration:motion.shift,easing:motion.settle});
  }else{
    const eye=target?.querySelector('.layer-visibility .ui-icon');
    if(eye)pulseMark(eye,'visibility',{scale:'1'},{scale:'1 .45'});
  }
}

// A step or a release acknowledges the final value without interpolating
// or moving the field. The native slider remains in charge during drags.
function indicateValue(control:Element,direction=0){
  const field=control.closest('.workspace-range')?.querySelector('input[type=number]');
  if(!field)return;
  playMotion(field,'range-value',[
    {boxShadow:'inset '+(direction*6)+'px -2px var(--a-focus)'},
    {boxShadow:'inset 0 0 transparent'}
  ],{duration:motion.shift,easing:motion.settle,composite:'add'});
}

function activate(event:MouseEvent){
  if(!event.isTrusted||event.defaultPrevented||!(event.target instanceof Element))return;
  const button=event.target.closest('button');
  if(!button||!motionAllowed()||button.matches('.presetStar,.layer-grip'))return;
  if(button.matches('.workspace-range-plus,.workspace-range-minus,.startValue')){
    indicateValue(button,button.matches('.workspace-range-plus')?1:button.matches('.workspace-range-minus')?-1:0);
    return;
  }
  if(button.matches('.layer-visibility,.layer-folder-toggle'))return layerMark(button,event);

  // React to discrete choices only. Never interpolate the working color, or
  // follow a live preview, pointer move, brush stroke or programmatic click.
  if(button.matches('#previousPaint,#handSwapColor,#paintReturn button,.quick-swatches button,.color-swatch,.c04-harmony-swatch')){
    if(button.matches('.color-swatch'))playMotion(button,'ink-ring',[
      {boxShadow:'inset 0 0 0 4px rgb(255 255 255 / .75)'},
      {boxShadow:'inset 0 0 0 0 rgb(255 255 255 / 0)'}
    ],{duration:motion.shift,easing:motion.settle,composite:'add'});
    const arrows=button.querySelector('.paint-swap svg,:scope > svg');
    if(arrows)playMotion(arrows,'swap-ink',[{rotate:'-180deg'},{rotate:'0deg'}],
      {duration:motion.travel,easing:motion.settle});
    const current=document.querySelector('#studioColor .current-color');
    if(current)pulse(current);
    return;
  }
  if(button.id==='studioBrush'){
    // The wide toolbar shows a stroke sample. Compact toolbars use an icon.
    for(const sample of button.querySelectorAll('.presetSample,.preset-mark:not([hidden])'))pulse(sample);
    return;
  }

  const mark=button.querySelector(':scope > .ui-icon,:scope > .tool-glyph > .ui-icon,:scope > .current-color');
  if(!mark)return;
  if(button.matches('#undo,#redo,#compactUndo,#compactRedo,[data-link=undo],[data-link=redo]')){
    const sign=button.matches('#undo,#compactUndo,[data-link=undo]')?-1:1;
    pulseMark(mark,'history',{translate:'0',rotate:'0deg'},{translate:sign*2+'px',rotate:sign*9+'deg'});
  }else if(button.matches('#flipH,#flipV')){
    pulseMark(mark,'mirror',{scale:'1'},{scale:button.id==='flipH'?'.28 1':'1 .28'});
  }else if(button.matches('#switchDrawingTool,[data-link=switchDrawingTool]')){
    pulseMark(mark,'switch-tool',{rotate:'0deg'},{rotate:'-18deg'});
  }else if(button.id==='layerQuickLock'){
    const shackle=mark.querySelector('path');
    if(shackle)pulseMark(shackle,'lock',{translate:'0 0'},{translate:'0 -3px'});
  }else pulse(mark);
}

function check(event:Event){
  const field=event.target;
  if(!motionAllowed())return;
  // The custom list commits its own change event after focus is restored.
  if(field instanceof HTMLSelectElement&&field.nextElementSibling===document.activeElement){
    const value=document.activeElement?.querySelector('.workspace-choice > span');
    if(value)playMotion(value,'choice-value',[
      {opacity:.4,translate:'0 4px'},{opacity:1,translate:'none'}
    ],{duration:motion.shift,easing:motion.settle});
    return;
  }
  if(field instanceof HTMLInputElement&&field.type==='range'&&event instanceof CustomEvent&&event.detail==='precision-range'){indicateValue(field);return;}
  if(!event.isTrusted||!(field instanceof HTMLInputElement))return;
  if(field.type==='range'){indicateValue(field);return;}
  if(field.type==='checkbox')cancelMotion(field,field.checked?'uncheck':'check');
  if(field.type==='checkbox'&&!field.checked){
    playMotion(field,'uncheck',[
      {boxShadow:'inset 0 0 0 3px var(--a-focus)'},{boxShadow:'inset 0 0 0 0 transparent'}
    ],{duration:motion.shift,easing:motion.settle,composite:'add'});
    return;
  }
  // Accent radios use their persistent selection ring, including keyboard changes.
  if(!field.checked||field.name==='uiAccent')return;
  if(field.type==='checkbox'){
    playMotion(field,'check',[
      {clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0 0% 0 0)'}
    ],{duration:motion.shift,easing:motion.settle,pseudoElement:'::after'});
  }else if(field.type==='radio'){
    playMotion(field,'radio',[{scale:'.4'},{scale:'1'}],
      {duration:motion.shift,easing:motion.spring,pseudoElement:'::after'});
  }
}

export function installControlMotion(){
  document.addEventListener('click',activate);
  document.addEventListener('change',check);
}

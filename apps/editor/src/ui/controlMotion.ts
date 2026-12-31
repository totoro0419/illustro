import {cancelMotion,motion,motionAllowed,playMotion} from './motion';
import './controlMotion.css';

function rebound(mark:Element,pressed='.87'){
  playMotion(mark,'control-release',[
    {scale:pressed,offset:0,easing:motion.settle},
    {scale:'1.035',offset:.58,easing:motion.settle},
    {scale:'1'}
  ],{duration:motion.shift});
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
    if(eye)playMotion(eye,'visibility',[
      {scale:'1 .22',easing:motion.settle},{scale:'1 1.1',offset:.62,easing:motion.settle},{scale:'1'}
    ],{duration:motion.shift});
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
    if(current)rebound(current,'.72');
    return;
  }
  if(button.id==='studioBrush'){
    // The wide toolbar shows a stroke sample. Compact toolbars use an icon.
    for(const sample of button.querySelectorAll('.presetSample,.preset-mark:not([hidden])'))rebound(sample);
    return;
  }

  const mark=button.querySelector(':scope > .ui-icon,:scope > .tool-glyph > .ui-icon,:scope > .current-color');
  if(!mark)return;
  if(button.matches('#undo,#redo,#compactUndo,#compactRedo,[data-link=undo],[data-link=redo]')){
    const sign=button.matches('#undo,#compactUndo,[data-link=undo]')?-1:1;
    playMotion(mark,'history',[
      {scale:'.87',translate:'0',rotate:'0deg',easing:motion.settle},
      {scale:'1',translate:sign*2+'px',rotate:sign*9+'deg',offset:.4,easing:motion.settle},
      {scale:'1',translate:'0',rotate:'0deg'}
    ],{duration:motion.shift});
  }else if(button.matches('#flipH,#flipV')){
    playMotion(mark,'mirror',[
      {scale:'.87',easing:motion.depart},
      {scale:button.id==='flipH'?'.28 1':'1 .28',offset:.32,easing:motion.spring},
      {scale:'1'}
    ],{duration:motion.shift});
  }else if(button.matches('#switchDrawingTool,[data-link=switchDrawingTool]')){
    playMotion(mark,'switch-tool',[{rotate:'-25deg',scale:'.7'},{rotate:'0deg',scale:'1'}],
      {duration:motion.shift,easing:motion.spring});
  }else if(button.id==='layerQuickLock'){
    const shackle=mark.querySelector('path');
    if(shackle)playMotion(shackle,'lock',button.ariaPressed==='true'
      ?[{translate:'0 -3px',easing:motion.spring},{translate:'0 0'}]
      :[{translate:'0 0',easing:motion.settle},{translate:'0 -3px',offset:.35,easing:motion.settle},{translate:'0 0'}],
      {duration:motion.shift});
  }else rebound(mark);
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
  if(!event.isTrusted||!(field instanceof HTMLInputElement))return;
  if(field.type==='range'){indicateValue(field);return;}
  if(field.type==='checkbox')cancelMotion(field,field.checked?'uncheck':'check');
  if(field.type==='checkbox'&&!field.checked){
    playMotion(field,'uncheck',[
      {boxShadow:'inset 0 0 0 3px var(--a-focus)'},{boxShadow:'inset 0 0 0 0 transparent'}
    ],{duration:motion.shift,easing:motion.settle,composite:'add'});
    return;
  }
  if(!field.checked)return;
  if(field.name==='uiAccent'&&field.nextElementSibling){
    rebound(field.nextElementSibling,'.8');
  }else if(field.type==='checkbox'){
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

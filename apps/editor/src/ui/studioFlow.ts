import {connectChoice,cue,measureRows,sequence,stopTrail} from './flowMotion';
import {motion,motionAllowed,playMotion} from './motion';

const choices='.selection-shortcuts,.selection-shapes,.combine-shortcuts,#selectionOperations,#transformQuick,#fillChoices,.fill-basis,.shape-choices,.ruler-presets,.history-compare-tabs';
const panels:Record<string,string>={
  referenceBox:'.c05-reference-editor',assetsBox:'.c05-asset-panel',automationBox:'.c04-simple-macros',
  historyBox:'.recent-history',effectsBox:'.raster-effects .effect-library',colorBox:'.color-workbench',
  workspaceBox:'#workspaceBoxBody',navigatorBox:'#navigatorBoxBody',inspectorBox:'#inspectorBoxBody'
};
const get=(id:string)=>document.getElementById(id)!;
let source:HTMLElement|undefined;
export function detailOrigin(fallback:HTMLElement){
  if(!motionAllowed())return;
  const origin=source?.closest('#rightDock,#studioContext,#studioSelection,#toolShelf')
    &&!source.closest('.workspace-details-pane')?source:fallback;
  if(!origin.checkVisibility())return;
  const box=origin.getBoundingClientRect();
  return {origin,x:box.left+box.width/2,y:box.top+box.height/2};
}

export function installStudioFlow(){
  const dock=get('rightDock'),tools=get('documentBoxBody');
  // The same documentBox hosts multiple independent tools. Route changes
  // there do not produce a new dock page or a new top-level screen.
  let last='',pending=0;
  const show=()=>{
    pending=0;
    const panel=dock.dataset.panel??'',tool=panel==='documentBox'?tools.dataset.activeToolPanel:'';
    const key=panel+'/'+(tool??'');
    if(!dock.classList.contains('open')||dock.inert){last='';return;}
    if(last===key)return;
    last=key;stopTrail();
    if(!motionAllowed()||get('app').inert)return;
    if(tool){
      const body=tools.querySelector<HTMLElement>('[data-tool-panel="'+CSS.escape(tool)+'"]')??
        Array.from(tools.children).find((e):e is HTMLElement=>e instanceof HTMLElement&&e.checkVisibility()&&e.clientHeight>0);
      if(body){
        sequence(body,':scope > :is(label,fieldset,summary,div,section,details,button)','y');
        const strip=body.querySelector<HTMLElement>('.shape-choices,.ruler-presets,.fill-basis,.selection-shapes');
        if(strip)sequence(strip,':scope > button','x',5);
      }
    }else if(panels[panel]){
      const group=dock.querySelector<HTMLElement>(panels[panel]!);
      const primary=panel==='historyBox'||panel==='effectsBox';
      sequence(group,primary?':scope > button':':scope > :is(h3,div,button,section,label,details)','y');
    }
  };
  const schedule=()=>{if(!pending)pending=requestAnimationFrame(show);};
  new MutationObserver(schedule).observe(tools,{attributes:true,attributeFilter:['data-active-tool-panel']});
  new MutationObserver(schedule).observe(dock,{attributes:true,attributeFilter:['data-panel','inert']});
  const index=get('pageIndex');
  new MutationObserver(()=>{
    if(index.hidden){
      if(!dock.inert&&dock.classList.contains('open')){last='';schedule();}
      return;
    }
    sequence(index,'button','x',8);
  }).observe(index,{attributes:true,attributeFilter:['hidden']});

  // Observe a press only for the life of this discrete action. No subtree
  // mutation observer, pointermove hook or sampling loop on the drawing area.
  document.addEventListener('click',e=>{
    if(!(e.target instanceof Element)||!motionAllowed())return;
    const button=e.target.closest<HTMLElement>('button,summary');
    if(!button)return;
    if(!source){
      source=button;
      window.setTimeout(()=>{source=undefined;},0);
    }
    const group=button.closest<HTMLElement>(choices);
    if(group){
      const from=group.querySelector<HTMLElement>('button[aria-pressed=true]');
      if(from&&from!==button){
        const confirm=()=>{
          if(!button.isConnected||!button.checkVisibility())return true;
          if(button.ariaPressed!=='true')return false;
          if(group.id==='transformQuick'){
            const path=button.querySelector('svg path:last-child');
            const start=from.querySelector('svg path:last-child')?.getAttribute('d');
            const end=path?.getAttribute('d');
            if(start&&end&&path&&CSS.supports('d','path("M0 0L1 1")')){
              playMotion(path,'transform-shape',[{d:'path("'+start+'")'},{d:'path("'+end+'")'}],
                {duration:motion.travel,easing:motion.settle});
            }
          }
          connectChoice(group,from,button);
          return true;
        };
        // A tool may update aria-pressed in its own frame callback.
        requestAnimationFrame(()=>{if(!confirm())requestAnimationFrame(confirm);});
      }
    }else if(button.closest('#toolShelf,#handBar,.workspace-tabs,#studioContext'))stopTrail();
    if(button.localName!=='summary'||!button.closest('#rightDock,dialog:not([id^=ih])'))return;
    const details=button.parentElement;
    if(!(details instanceof HTMLDetailsElement)||!details.parentElement||!details.isConnected)return;
    // Height interpolation already carries the children and following rows.
    if(getComputedStyle(details,'::details-content').transitionProperty.includes('height'))return;
    const wasOpen=details.open;
    const settle=measureRows(details.parentElement,()=>{
      const nodes:HTMLElement[]=[];
      for(let n=details.nextElementSibling;n instanceof HTMLElement&&nodes.length<8;n=n.nextElementSibling)nodes.push(n);
      return nodes;
    });
    requestAnimationFrame(()=>{
      if(!details.isConnected||wasOpen===details.open)return;
      settle?.();
      if(details.open)sequence(details,':scope > :is(label,button,div,section,fieldset)','y',4);
      else cue(button);
    });
  },true);
}

// The focus view hides all chrome synchronously. On return, restore the
// landmarks from their nearest edge without moving the drawing surface.
export function focusReturn(focused:boolean){
  if(!motionAllowed())return;
  const side=document.body.classList.contains('workspace-left-handed')?-1:1;
  if(focused){cue(get('c04FocusExit'));return;}
  for(const [selector,delta] of [['#toolShelf',-8*side+'px 0'],['#rightDock.open',8*side+'px 0'],['#handBar','0 8px'],['.drawing-controls','0 6px']] as const){
    const bar=document.querySelector<HTMLElement>(selector);
    if(!bar?.checkVisibility())continue;
    for(const child of bar.querySelectorAll<HTMLElement>(':scope > button > svg,:scope > button > .tool-glyph,:scope > .workspace-tabs button > svg')){
      playMotion(child,'focus-return',[{opacity:.36,translate:delta},{opacity:1,translate:'none'}],{duration:motion.enter,easing:motion.settle});
    }
  }
}

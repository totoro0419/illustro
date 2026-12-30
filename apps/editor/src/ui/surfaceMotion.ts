import './surfaceMotion.css';
import {motionAllowed} from './motion';

const shown='dialog[open],:popover-open';

/** Native close, focus restoration and return values happen immediately.
 * Only disposal of a one-shot surface waits for its top-layer exit. */
export function afterSurfaceExit(surface:HTMLElement,cleanup:()=>void){
  const exit=surface.getAnimations?.().find(a=>'transitionProperty' in a&&a.transitionProperty==='overlay');
  const dispose=()=>{if(!surface.matches(shown))cleanup();};
  if(!exit){dispose();return;}
  void exit.finished.then(dispose,dispose);
}

export function removeAfterExit(surface:HTMLElement){
  afterSurfaceExit(surface,()=>surface.remove());
}

export function installSurfaceMotion(){
  // beforetoggle fires for native invokers, Escape and imperative opens alike.
  // Dock pages move with their panel and must not acquire a second transition.
  document.addEventListener('beforetoggle',event=>{
    const surface=event.target;
    if(!(surface instanceof HTMLElement)||!surface.matches('dialog,[popover]')||
       (event as ToggleEvent).newState!=='open')return;
    const animated=!surface.classList.contains('illustro-dock-dialog')&&motionAllowed();
    surface.toggleAttribute('data-motion-surface',animated);
    if(!animated)return;
    const source=(event as ToggleEvent & {source?:Element}).source??document.activeElement;
    const anchor=source?.matches('button,input,select,[role=button]')?source.getBoundingClientRect():null;
    // Let the invoking control finish placing its popup. Keep the same pivot
    // when an open interrupts an exit, so the browser can reverse in place.
    if(surface.getAnimations?.().length)return;
    const position=()=>{
      if(!surface.isConnected||!surface.matches(shown))return;
      const box=surface.getBoundingClientRect();
      const clamp=(n:number)=>Math.max(0,Math.min(100,Math.round(n)));
      let pivot='center';
      if(innerWidth<=640&&surface.matches('.ih-new-dialog,.ih-export,.ih-work-menu')){
        pivot='center bottom';
      }else if(anchor?.width&&box.width&&box.height){
        const x=clamp(100*(anchor.x+anchor.width/2-box.x)/box.width);
        const y=clamp(100*(anchor.y+anchor.height/2-box.y)/box.height);
        pivot=x+'% '+y+'%';
      }
      surface.style.setProperty('--surface-origin',pivot);
    };
    // A native popovertarget may run microtasks between beforetoggle listeners,
    // before :popover-open matches. Its own placement must run first.
    queueMicrotask(()=>{
      if(surface.matches(shown))position();
      else if(!event.defaultPrevented)requestAnimationFrame(position);
    });
  },true);
}

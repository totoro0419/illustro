import {cancelMotion,enterGroup,glideMark,motionAllowed} from './motion';
import './studioMotion.css';

// Only observe the actual button strips. A brush preview or a canvas update
// must never force a style read. The mark travels inside the strip so it can
// follow a scrolling list, a transformed popover or a moving bottom sheet.
function followTabs(bar:HTMLElement,selector:string,content?:HTMLElement){
  const selected=()=>bar.querySelector<HTMLElement>(selector);
  const dock=bar.classList.contains('workspace-tabs');
  const inset=bar.matches('.color-mode-switch,.color-models');
  const line=document.createElement('div');
  line.className='studio-moving-mark';line.ariaHidden='true';
  let previous=selected(),flight:Animation|undefined;
  function clear(){
    if(!flight)return;
    flight=undefined;
    cancelMotion(line,'underline');
    line.remove();bar.removeAttribute('data-moving-mark');
    window.removeEventListener('resize',clear);
  }
  new MutationObserver(()=>{
    const from=previous,next=selected();
    if(from===next)return;
    previous=next;
    if(!from||!next||!motionAllowed()||!bar.checkVisibility()){clear();return;}
    const a=(flight?line:from).getBoundingClientRect(),b=next.getBoundingClientRect();
    const box=bar.getBoundingClientRect();
    const fraction=dock ? .62 : 1;
    const initial=a.width*(flight?1:fraction),width=b.width*fraction;
    const dx=a.left+(a.width-initial)/2-b.left-(b.width-width)/2;
    clear();
    // Wrapped rows, vertical layouts or a tab outside the visible strip.
    if(!initial||!width||!box.width||Math.abs(dx)<.5||Math.abs(a.bottom-b.bottom)>2||
        b.left<box.left-1||b.right>box.right+1||a.right<=box.left||a.left>=box.right)return;
    if(!inset&&getComputedStyle(next).backgroundSize!==(dock?'62% 2px':'100% 2px'))return;
    const sx=bar.offsetWidth/box.width,sy=bar.offsetHeight/box.height;
    line.style.left=(b.left-box.left+(b.width-width)/2)*sx+bar.scrollLeft-bar.clientLeft+'px';
    line.style.top=(b.bottom-box.top)*sy+bar.scrollTop-bar.clientTop-2+'px';
    line.style.width=width*sx+'px';
    bar.append(line);
    const animation=glideMark(line,dx*sx,initial*sx,width*sx);
    if(!animation){line.remove();return;}
    bar.dataset.movingMark='';
    flight=animation;
    const release=()=>{if(flight===animation)clear();};
    animation.finished.then(release,release);
    window.addEventListener('resize',clear);
    if(content)enterGroup(content,-Math.sign(dx));
  }).observe(bar,{subtree:true,attributes:true,attributeFilter:['aria-pressed','aria-expanded','aria-selected']});
  bar.querySelector('.workspace-tab-scroll')?.addEventListener('scroll',clear,{passive:true});
}

export function installStudioMotion(){
  const bind=(strip:string,selector:string,content?:string)=>{
    const bar=document.querySelector<HTMLElement>(strip);
    if(bar)followTabs(bar,selector,content?document.querySelector<HTMLElement>(content)??undefined:undefined);
  };
  bind('#rightDock .workspace-tabs','button:not(#close):is([aria-pressed=true],[aria-expanded=true])');
  bind('#brushBoxBody .presetFilters','button[data-group][aria-pressed=true]','#brushBoxBody .brush-catalog');
  bind('#quickBrush .quick-bar','button[data-section][aria-pressed=true]','#quickBrush .quick-brush-list');
  for(const id of ['.color-mode-switch','.color-models'])bind(id,'button[aria-selected=true]');
  for(const id of ['#exportKinds','#exportPurpose'])bind(id,'button[aria-pressed=true]');
}

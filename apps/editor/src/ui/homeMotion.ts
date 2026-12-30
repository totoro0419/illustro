import {glideMark,motion,motionAllowed,playMotion,cancelMotion} from './motion';

// Measure in the strip's own coordinates. A strip can scroll while its mark
// is in flight, and the selected label may change width or language.
export function moveUnderline(nav:HTMLElement){
  const vertical=nav.id==='ihTips'&&getComputedStyle(nav).flexDirection==='column';
  const marker=nav.querySelector<HTMLElement>('.ih-marker');
  const current=()=>nav.querySelector<HTMLElement>('button[aria-current=page],button[aria-pressed=true]');
  function read(element?:HTMLElement|null){
    if(!element||!motionAllowed())return;
    const rect=element.getBoundingClientRect();
    const inset=element===marker?0:parseFloat(getComputedStyle(nav).getPropertyValue('--ih-inset'))||0;
    if(vertical)return rect.height?{x:rect.top-nav.getBoundingClientRect().top+nav.scrollTop,width:rect.height}:undefined;
    if(rect.width<=2*inset)return;
    return {x:rect.left-nav.getBoundingClientRect().left+nav.scrollLeft+inset,width:rect.width-2*inset};
  }
  const from=read(marker??current());
  if(marker){cancelMotion(marker,'underline');marker.remove();}
  return ()=>{
    if(!from)return 0;
    const to=read(current());
    if(!to)return 0;
    const dx=from.x-to.x;
    if(Math.abs(dx)+Math.abs(from.width-to.width)<.5)return 0;
    const line=document.createElement('span');
    line.className='ih-marker';line.ariaHidden='true';
    if(vertical){
      line.classList.add('vertical');line.style.top=to.x+'px';line.style.height=to.width+'px';
    }else {line.style.left=to.x+'px';line.style.width=to.width+'px';}
    nav.append(line);
    const animation=glideMark(line,dx,from.width,to.width,vertical);
    const clear=()=>{line.remove();window.removeEventListener('resize',stop);};
    const stop=()=>{cancelMotion(line,'underline');clear();};
    if(animation){
      window.addEventListener('resize',stop);
      animation.finished.then(clear,clear);
    }else clear();
    return -Math.sign(dx);
  };
}

// Keep controls live throughout. Ordered groups overlap; the last starts
// within the first 50 ms, even on the settings screen.
export function revealHome(root:HTMLElement,selectors:readonly string[],direction=0){
  if(!motionAllowed())return;
  let order=0;
  for(const selector of selectors){
    const node=root.querySelector<HTMLElement>(selector);
    if(!node||node.hidden)continue;
    playMotion(node,'home-content',[
      {opacity:.35,translate:direction?direction*10+'px 0':'0 7px'},
      {opacity:1,translate:'0 0'}
    ],{duration:motion.enter,easing:motion.settle,delay:Math.min(48,order++*24),fill:'backwards'});
  }
}
const groups:Record<string,string[]>={
  home:['.ih-welcome','.ih-onboarding','#ihRecent'],
  feature:['.ih-page-top','.ih-tip-library','.ih-detail-copy'],
  settings:['.ih-page-top','.ih-settings-controls'],
  works:['.ih-page-top','#ihSearchTools','#ihFolderChoices'],
  recovery:['.ih-page-top','#ihRecoveryList']
};
export function enterHome(root:HTMLElement,screen:string,direction:number){
  const page=root.querySelector<HTMLElement>('[data-ih-screen="'+screen+'"]');
  if(!page||!motionAllowed())return;
  revealHome(page,groups[screen]??[],direction);
  if(screen==='works'&&!root.scrollTop)showCards(page.querySelector<HTMLElement>('#ihWorkGrid')!);
}

// Limit both layout work and wait time independently of the library size.
export function showCards(grid:HTMLElement,retained?:Map<string,HTMLElement>){
  if(!motionAllowed())return;
  let order=0;
  for(let i=0;i<Math.min(grid.childElementCount,16);i++){
    const card=grid.children[i] as HTMLElement;
    if(retained?.has(card.dataset.workId!))continue;
    playMotion(card,'card-entry',[
      {opacity:0,translate:'0 12px'},{opacity:1,translate:'0 0'}
    ],{duration:motion.enter,easing:motion.settle,delay:Math.min(4,order++)*50,fill:'backwards'});
  }
}

export function moveCards(visible:Set<HTMLElement>,cards:Map<string,HTMLElement>,animate=true){
  const before=new Map<string,DOMRect>();
  if(animate&&motionAllowed())for(const card of visible)before.set(card.dataset.workId!,card.getBoundingClientRect());
  for(const card of visible){
    cancelMotion(card,'card-entry');
    cancelMotion(card,'card-move');
  }
  return ()=>{
    if(!before.size||!motionAllowed())return;
    // Batch all reads before writing transforms. Only animate retained cards
    // that are still on screen, even when changing the grid column count.
    const shifts:Array<[HTMLElement,string]>=[];
    for(const [id,from] of before){
      const card=cards.get(id);if(!card)continue;
      const to=card.getBoundingClientRect();
      if(!to.width||!to.height||to.bottom<=0||to.top>=innerHeight)continue;
      const dx=from.left-to.left,dy=from.top-to.top;
      if(Math.abs(dx)+Math.abs(dy)+Math.abs(from.width-to.width)<1)continue;
      shifts.push([card,'translate('+dx+'px,'+dy+'px) scale('+from.width/to.width+','+from.height/to.height+')']);
    }
    for(const [card,transform] of shifts)playMotion(card,'card-move',[
      {transformOrigin:'top left',transform},{transformOrigin:'top left',transform:'none'}
    ],{duration:motion.shift,easing:motion.settle});
  };
}

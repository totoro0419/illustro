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

// The player reuses the original canvas. Connect its actual painted rectangle,
// excluding the letterbox, and never animate the surrounding play/seek targets.
export function carryTip(root:HTMLElement){
  if(!motionAllowed()||document.fullscreenElement)return;
  const canvas=root.querySelector<HTMLCanvasElement>('.tip-stage[aria-busy=false] canvas[data-tip]');
  if(!canvas||canvas.hidden)return;
  const tip=canvas.dataset.tip;
  const read=()=>{
    const r=canvas.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2,scale:Math.min(r.width/canvas.width,r.height/canvas.height)};
  };
  const start=read();
  return ()=>{
    if(!start.scale||start.y<0||start.y>innerHeight||!canvas.isConnected||canvas.dataset.tip!==tip||!motionAllowed())return;
    const parent=canvas.closest<HTMLElement>('.ih-detail-copy,.ih-onboarding');
    if(parent)cancelMotion(parent,'home-content');
    cancelMotion(canvas,'tip-transfer');
    const end=read();
    if(!end.scale||end.y<0||end.y>innerHeight)return;
    playMotion(canvas,'tip-transfer',[
      {transform:'translate('+(start.x-end.x)+'px,'+(start.y-end.y)+'px) scale('+start.scale/end.scale+')'},
      {transform:'none'}
    ],{duration:motion.travel,easing:motion.settle});
    const controls=canvas.parentElement!.querySelector('.tip-controls');
    if(controls)playMotion(controls,'tip-transport',[{opacity:.3},{opacity:1}],
      {duration:motion.shift,delay:45,fill:'backwards',easing:motion.settle});
  };
}

// Make room for the row of batch actions or sort controls. This moves entire
// rows without reading the coordinates of every document in a large library.
export function shiftLibrary(root:HTMLElement,onscreen:ReadonlySet<HTMLElement>){
  if(!motionAllowed())return;
  const targets=[...root.querySelectorAll<HTMLElement>('#ihWorkBatch,#ihWorkTrash,#ihWorkNoResults')];
  const grid=root.querySelector<HTMLElement>('#ihWorkGrid')!;
  // Avoid promoting an entire catalogue to a single oversized compositor layer.
  if(grid.childElementCount>16)targets.push(...onscreen);
  else targets.push(grid);
  const starts=targets.map(node=>node.getBoundingClientRect());
  return ()=>{
    for(const node of targets)cancelMotion(node,'gallery-row');
    const ends=targets.map(node=>node.getBoundingClientRect());
    targets.forEach((node,i)=>{
      const a=starts[i]!,b=ends[i]!,offset=a.top-b.top;
      if(!a.height||!b.height||Math.abs(offset)<1||b.top>innerHeight||b.bottom<0)return;
      playMotion(node,'gallery-row',[{translate:'0 '+offset+'px'},{translate:'none'}],
        {duration:motion.enter,easing:motion.settle});
    });
  };
}

// Use the same corner and size as the selection box which replaces this arc.
// The actual hold timer is independent so a frame stall cannot trigger selection.
export function holdMark(card:HTMLElement,duration:number){
  if(!motionAllowed())return;
  const glyph=document.createElementNS('http://www.w3.org/2000/svg','svg');
  glyph.classList.add('ih-hold-mark');glyph.setAttribute('aria-hidden','true');
  glyph.setAttribute('viewBox','0 0 28 28');
  const circle=document.createElementNS(glyph.namespaceURI,'circle');
  circle.setAttribute('cx','14');circle.setAttribute('cy','14');circle.setAttribute('r','11');
  circle.setAttribute('pathLength','1');circle.setAttribute('stroke-dasharray','1');
  glyph.append(circle);card.append(glyph);
  const progress=playMotion(circle,'selection-hold',[
    {strokeDashoffset:1,opacity:0},{strokeDashoffset:.78,opacity:1,offset:.22},{strokeDashoffset:0,opacity:1}
  ],{duration,fill:'both'});
  const clear=()=>{cancelMotion(circle,'selection-hold');glyph.remove();};
  if(progress)progress.finished.then(clear,clear);else clear();
  return clear;
}

// No drawing context is allocated for the live paper proof. Use ratios of
// the measured boxes so an in-progress change or a scaled dialog still fits.
export function resizeProof(sheet:HTMLElement,resize:()=>void){
  const start=motionAllowed()&&sheet.checkVisibility()?sheet.getBoundingClientRect():undefined;
  resize();
  if(!start?.width||!start.height)return;
  cancelMotion(sheet,'paper');
  const end=sheet.getBoundingClientRect();
  if(!end.width||!end.height)return;
  playMotion(sheet,'paper',[
    {scale:start.width/end.width+' '+start.height/end.height},
    {scale:'none'}
  ],{duration:motion.travel,easing:motion.settle});
}

export function revealThumb(image:HTMLImageElement){
  image.addEventListener('load',()=>{
    if(!image.isConnected||!motionAllowed())return;
    const frame=image.getBoundingClientRect();
    if(frame.width&&frame.bottom>0&&frame.top<innerHeight)
      playMotion(image,'thumbnail',[{opacity:.25},{opacity:1}],{duration:motion.enter,easing:motion.settle});
  },{once:true});
}

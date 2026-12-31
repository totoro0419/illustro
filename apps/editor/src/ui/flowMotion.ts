import {cancelMotion,motion,motionAllowed,playMotion} from './motion';
import {springPath} from './motionPath';

// Keyed, short-lived embellishments only. Do not hold an application state
// transition open for these. Avoid doing any work on the canvas input path.
const shown=(r:DOMRect,b:DOMRect)=>r.width>0&&r.height>0&&r.bottom>Math.max(0,b.top)&&
  r.right>Math.max(0,b.left)&&r.top<Math.min(innerHeight,b.bottom)&&r.left<Math.min(innerWidth,b.right);

export function cue(target:Element|null,delay=0){
  if(!target||!motionAllowed()||!target.checkVisibility())return;
  playMotion(target,'arrival',[
    {boxShadow:'inset 0 0 0 0 transparent'},
    {boxShadow:'inset 0 0 0 2px var(--a-focus)',offset:.26},
    {boxShadow:'inset 0 0 0 0 transparent'}
  ],{duration:motion.travel+motion.quick,delay,composite:'add',easing:'ease-out'});
}

// Reveal the group's labels and marks in reading order. The containing rows
// and their input/scroll regions remain stationary and usable from frame 1.
export function sequence(group:HTMLElement|null,query:string,axis:'x'|'y'='y',limit=6){
  if(!group||!motionAllowed()||!group.checkVisibility())return;
  const bounds=group.getBoundingClientRect();
  if(!bounds.width||!bounds.height)return;
  const targets:Element[]=[];
  let checked=0;
  for(const item of group.querySelectorAll<HTMLElement>(query)){
    if(++checked>40)break;
    const rect=item.getBoundingClientRect();
    if(shown(rect,bounds))targets.push(item);
    if(targets.length===limit)break;
    if(rect.height&&rect.top>bounds.bottom&&axis==='y')break;
  }
  targets.forEach((target,i)=>{
    const ink=target.querySelector(':scope > :is(svg,canvas,span,.tool-glyph,strong,legend)')??target;
    const shift=ink!==target||!target.matches('button,input,select,textarea,summary,a,label,details,[tabindex]')&&!target.querySelector('input,button,summary');
    const start:Keyframe={opacity:.32},end:Keyframe={opacity:1};
    if(shift){start.translate=axis==='x'?'-7px 0':'0 7px';end.translate='none';}
    playMotion(ink,'sequence',[start,end],{duration:motion.shift,delay:Math.min(i*24,96),fill:'backwards',easing:motion.settle});
  });
}

// FLIP the ink of surviving rows, never their hit boxes. The same key can
// survive replaceChildren(). Ignore offscreen entries and very large jumps.
export function measureRows(list:HTMLElement,children=()=>Array.from(list.children) as HTMLElement[]){
  if(!motionAllowed()||!list.checkVisibility())return;
  const view=list.getBoundingClientRect();
  if(!view.width||!view.height)return;
  const read=()=>{
    const items=new Map<string|HTMLElement,{ink:Element;rect:DOMRect}>();
    const bounds=list.getBoundingClientRect();
    const rows=children();
    // The children of a long vertical list are monotone in document order.
    let lo=0,hi=rows.length;
    if(rows.length>48&&list.scrollTop>0){
      while(lo<hi){
        const mid=(lo+hi)>>>1;
        if(rows[mid]!.getBoundingClientRect().bottom<bounds.top)lo=mid+1;else hi=mid;
      }
    }
    for(const node of rows.slice(lo,lo+48)){
      const rect=node.getBoundingClientRect();
      if(rect.top>Math.min(bounds.bottom,innerHeight))break;
      if(!shown(rect,bounds))continue;
      const ink=node.querySelector(':scope > :is(svg,span,canvas,summary,strong,legend),:scope > button > :is(span,svg),.c05-asset-title,.c04-command-run > :first-child')??node;
      items.set(node.dataset.flowId??node,{ink,rect:ink===node?rect:ink.getBoundingClientRect()});
      if(items.size===15)break;
    }
    return items;
  };
  const before=read();
  return ()=>{
    if(!motionAllowed()||!list.isConnected)return;
    let order=0;
    for(const [key,{rect,ink}] of read()){
      const from=before.get(key);
      cancelMotion(ink,'reflow');
      if(!from){
        playMotion(ink,'reflow',[{opacity:.28},{opacity:1}],
          {duration:motion.shift,delay:Math.min(64,order++*16),fill:'backwards',easing:motion.settle});
        continue;
      }
      const dx=from.rect.left-rect.left,dy=from.rect.top-rect.top;
      if(Math.abs(dx)+Math.abs(dy)<1)continue;
      const k=Math.min(1,64/Math.hypot(dx,dy));
      const frames:Keyframe[]=[{opacity:.48},{opacity:1}];
      if(ink.matches('span,strong,legend,svg,canvas')&&!ink.querySelector('button,input,a')){
        frames[0]!.translate=dx*k+'px '+dy*k+'px';frames[1]!.translate='none';
      }
      if(ink.matches('.color-swatch')){
        // Move only the paint on the swatch. The button and drop slot stay put.
        const color=(ink as HTMLElement).style.backgroundColor;
        frames[0]!.boxShadow='inset 0 0 0 1px var(--a-focus), '+dx*k+'px '+dy*k+'px 0 -3px '+color;
        frames[1]!.boxShadow='inset 0 0 0 0 transparent, 0 0 0 -3px transparent';
      }
      playMotion(ink,'reflow',frames,{duration:motion.enter,easing:motion.settle});
    }
  };
}

// A narrow Aurora stroke links two related selections. A second choice
// inherits the on-screen position. Dismiss on scroll, resizing or navigation.
let trail:{mark:HTMLElement;group:Element;stop:()=>void}|undefined;
export function stopTrail(){trail?.stop();}
export function connectChoice(group:Element,from:Element|null,to:Element){
  if(!motionAllowed()||!to.checkVisibility()||!from||from===to)return;
  const origin=trail?.group===group?trail.mark:from;
  const a=origin.getBoundingClientRect(),b=to.getBoundingClientRect(),box=group.getBoundingClientRect();
  const start=origin===from?{x:a.left+4,y:a.bottom-3,w:a.width-8}:{x:a.left,y:a.top,w:a.width};
  const end={x:b.left+4,y:b.bottom-3,w:b.width-8};
  stopTrail();
  if(!shown(a,box)||!shown(b,box)||start.w<=0||end.w<=0||b.bottom>box.bottom+1||b.bottom>innerHeight)return;
  const dx=start.x-end.x,dy=start.y-end.y;
  if(Math.hypot(dx,dy)<2)return;
  const mark=document.createElement('div');mark.ariaHidden='true';mark.className='studio-choice-trail';
  Object.assign(mark.style,{left:end.x+'px',top:end.y+'px',width:end.w+'px'});
  document.body.append(mark);
  const path=springPath(Math.hypot(dx,dy),0,true);
  const flight=playMotion(mark,'choice',path.samples.map((p,i)=>{
    const q=1-p,stretch=Math.sin(Math.PI*p)*Math.min(12,Math.abs(dx)*.18);
    return {opacity:i<12 ? .94 : Math.max(0,(18-i)/6*.94),
      transform:'translate('+(dx*q-stretch/2)+'px,'+dy*q+'px) scaleX('+((start.w*q+end.w*p+stretch)/end.w)+')'};
  }),{duration:path.duration});
  if(!flight){mark.remove();return;}
  const controller=new AbortController();
  const stop=()=>{
    if(trail?.mark!==mark)return;
    trail=undefined;controller.abort();cancelMotion(mark,'choice');mark.remove();
  };
  trail={mark,group,stop};
  for(const type of ['resize','scroll','wheel','pagehide'])
    window.addEventListener(type,stop,{capture:true,passive:true,signal:controller.signal});
  flight.finished.then(stop,stop);
}

// Two panes of the same popup can differ in height by several hundred px.
// Stretch a single empty backing plate, never the live controls or text.
export function menuSizeMotion(panel:HTMLElement){
  let plate:HTMLElement|undefined;
  const stop=()=>{
    if(!plate)return;
    cancelMotion(panel,'menu-content');
    cancelMotion(plate,'menu-frame');plate.remove();plate=undefined;
  };
  const capture=()=>{
    if(!motionAllowed()||panel.hidden)return;
    const before=(plate??panel).getBoundingClientRect();
    if(!before.height)return;
    return ()=>{
      stop();
      const after=panel.getBoundingClientRect();
      if(panel.hidden||!after.height||Math.abs(before.height-after.height)<2)return;
      const style=getComputedStyle(panel),back=document.createElement('div');
      back.ariaHidden='true';
      Object.assign(back.style,{position:'fixed',pointerEvents:'none',top:after.top+'px',left:after.left+'px',
        width:after.width+'px',height:after.height+'px',borderRadius:style.borderRadius,boxShadow:style.boxShadow,
        zIndex:style.zIndex,backgroundColor:style.backgroundColor,transformOrigin:'top left'});
      panel.before(back);plate=back;
      const start='translate('+(before.left-after.left)+'px,'+(before.top-after.top)+'px) scaleY('+before.height/after.height+')';
      const flight=playMotion(back,'menu-frame',[{transform:start},{transform:'none'}],{duration:motion.enter,easing:motion.settle});
      if(!flight){stop();return;}
      playMotion(panel,'menu-content',[{opacity:.25},{opacity:1}],{duration:motion.enter,easing:motion.settle});
      const done=()=>{if(plate===back)stop();};
      flight.finished.then(done,done);
    };
  };
  window.addEventListener('resize',stop);
  return {stop,capture};
}

import {releaseSpeed,springPath} from './motionPath';
import {motion,playMotion,cancelMotion,motionAllowed} from './motion';

// Retain the 56px dismissal rule. Speed controls the release, never whether
// a form is dismissed. Let scrolling inside a long menu win.
export function swipeDown(handle:HTMLElement,close:()=>void){
  const surface=handle.closest<HTMLElement>('dialog,[popover]')!;
  let drag:{x:number;y:number;offset:number;start:number;speed:ReturnType<typeof releaseSpeed>}|undefined;
  const clear=()=>{
    drag=undefined;
    surface.style.removeProperty('translate');
    cancelMotion(surface,'sheet-drag');
  };
  function release(commit:boolean,time=0){
    const current=drag;
    if(!current)return;
    drag=undefined;
    surface.style.removeProperty('translate');
    if(commit)close();
    if(!current.offset||!motionAllowed())return;
    const closing=!surface.matches('dialog[open],:popover-open');
    const speed=time?current.speed.read(time):0;
    const translate=(y:number)=>({translate:'0 '+Math.max(0,y)+'px'});
    if(closing){
      const departure=current.offset+40+Math.max(0,speed*32);
      playMotion(surface,'sheet-drag',[translate(current.offset),translate(departure)],
        {duration:motion.exit,easing:motion.depart});
    }else{
      const path=springPath(-current.offset,speed,true);
      playMotion(surface,'sheet-drag',path.samples.map(n=>translate(current.offset*(1-n))),{duration:path.duration});
    }
  }
  surface.addEventListener('beforetoggle',event=>{
    if((event as ToggleEvent).newState==='open'||drag)clear();
  });
  handle.addEventListener('touchstart',event=>{
    if(innerWidth>640||event.touches.length!==1||surface.scrollTop>0){release(false);return;}
    const point=event.touches[0]!;
    const start=Number.parseFloat(getComputedStyle(surface).translate.split(' ')[1]??'0')||0;
    clear();
    const speed=releaseSpeed();
    speed.begin(point.clientY,event.timeStamp);
    drag={x:point.clientX,y:point.clientY,offset:start,start,speed};
    if(start)surface.style.translate='0 '+start+'px';
  },{passive:true});
  handle.addEventListener('touchmove',event=>{
    if(!drag)return;
    if(event.touches.length!==1||innerWidth>640||surface.scrollTop>0){release(false);return;}
    const point=event.touches[0]!,dy=point.clientY-drag.y;
    if(Math.abs(point.clientX-drag.x)>Math.max(10,Math.abs(dy))){release(false);return;}
    if(dy<0&&handle===surface){release(false);return;}
    drag.speed.update(point.clientY,event.timeStamp);
    if(!motionAllowed()){surface.style.removeProperty('translate');return;}
    const delta=dy+drag.start;
    drag.offset=delta>80?80+100*(delta-80)/(delta+20):Math.max(0,delta);
    surface.style.translate='0 '+drag.offset+'px';
  },{passive:true});
  handle.addEventListener('touchend',event=>{
    if(!drag)return;
    const point=event.changedTouches[0]!,dy=point.clientY-drag.y;
    release(innerWidth<=640&&dy>56&&dy>Math.abs(point.clientX-drag.x),event.timeStamp);
  },{passive:true});
  handle.addEventListener('touchcancel',()=>release(false),{passive:true});
}

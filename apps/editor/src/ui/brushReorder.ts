import {onReorderInterrupted,placeLiftedRow} from './reorderGesture';
import './brushMotion.css';

type Move=(id:string,before:string|null)=>void;
type Slot={button:HTMLButtonElement;star:HTMLButtonElement;left:number;top:number;width:number;height:number};
const buttons=(list:HTMLElement)=>[...list.querySelectorAll<HTMLButtonElement>('[data-brush-id]')];

function measure(list:HTMLElement){
  const rect=list.getBoundingClientRect(),scroll=list.scrollTop;
  return buttons(list).map(button=>{
    const star=button.nextElementSibling as HTMLButtonElement;
    const a=button.getBoundingClientRect(),b=star.getBoundingClientRect();
    return {button,star,left:a.left-rect.left,top:a.top-rect.top+scroll,width:b.right-a.left,height:a.height};
  });
}

function slotAt(slots:Slot[],x:number,y:number){
  // Use the original positions, including for the two-column layout.
  let closest=0,best=Infinity;
  for(let i=0;i<slots.length;i++){
    const s=slots[i]!;
    const d=(x-s.left-s.width/2)**2+(y-s.top-s.height/2)**2;
    if(d<best){closest=i;best=d;}
  }
  return closest;
}

function lift(slot:Slot){
  const ghost=document.createElement('div');ghost.className='studio-brush-ghost';
  const {star,button,width,height}=slot;
  ghost.style.width=width+'px';ghost.style.height=height+'px';
  if(height>=70)ghost.classList.add('grid');
  const canvas=button.querySelector('canvas')!,sample=canvas.cloneNode(false) as HTMLCanvasElement;
  sample.getContext('2d')?.drawImage(canvas,0,0);
  ghost.append(sample,button.firstElementChild!.cloneNode(true),star.firstElementChild!.cloneNode(true));
  return ghost;
}

export function installBrushReorder(list:HTMLElement,move:Move){
  let dropping=false;
  function commit(rows:HTMLButtonElement[],from:number,to:number){
    if(from<0||from===to||!rows[to])return;
    const id=rows[from]!.dataset.brushId!;
    const before=rows[to+(to>from?1:0)]?.dataset.brushId??null;
    move(id,before);
  }
  function step(id:string,direction:-1|1){
    if(!list.classList.contains('favoriteList'))return;
    const rows=buttons(list),from=rows.findIndex(b=>b.dataset.brushId===id);
    commit(rows,from,from+direction);
    const star=rows[from]?.nextElementSibling as HTMLButtonElement|null;
    if(star?.isConnected){star.focus({preventScroll:true});star.scrollIntoView({block:'nearest'});}
  }

  let press:HTMLButtonElement|null=null,active=-1,x=0,y=0,frame=0;
  let drag:ReturnType<typeof begin>|null=null;
  const begin=(star:HTMLButtonElement)=>{
    const slots=measure(list),from=slots.findIndex(s=>s.star===star),source=slots[from];
    if(!source)return null;
    const rect=source.button.getBoundingClientRect(),dx=x-rect.left,dy=y-rect.top;
    const ghost=lift(source);
    placeLiftedRow(ghost,dx,dy);ghost.style.translate=rect.left+'px '+rect.top+'px';
    document.body.append(ghost);
    source.button.classList.add('brush-lifted');star.classList.add('brush-lifted');
    list.addEventListener('scroll',schedule,{passive:true});
    const stop=onReorderInterrupted(list,cancel);
    return {slots,from,to:from,ghost,dx,dy,stop};
  };
  function gap(to:number){
    if(!drag||to===drag.to)return;
    const {slots,from}=drag;
    for(let i=Math.min(drag.to,to);i<=Math.max(drag.to,to);i++){
      if(i===from)continue;
      const s=slots[i]!,destination=slots[i+(i>from&&i<=to?-1:i<from&&i>=to?1:0)]!;
      for(const element of [s.button,s.star]){
        element.classList.add('brush-shift');
        element.style.translate=(destination.left-s.left)+'px '+(destination.top-s.top)+'px';
      }
    }
    drag.to=to;
  }
  function hit(final:boolean){
    if(!drag)return;
    const {slots,from,ghost,dx,dy}=drag;
    const rect=list.getBoundingClientRect();
    if(!press?.isConnected||!rect.width||!rect.height){cancel();return;}
    const inside=x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom;
    ghost.style.translate=(x-dx)+'px '+(y-dy)+'px';
    if(!inside){gap(from);return;}
    let scroll=list.scrollTop;
    if(!final&&(y<rect.top+28||y>rect.bottom-28)){
      list.scrollTop=scroll+(y<rect.top+28?-8:8);
      if(scroll!==list.scrollTop)schedule();
      scroll=list.scrollTop;
    }
    gap(slotAt(slots,x-rect.left,y-rect.top+scroll));
  }
  function schedule(){
    if(!frame&&drag)frame=requestAnimationFrame(()=>{frame=0;hit(false);});
  }
  function cancel(){
    press=null;active=-1;
    if(!drag)return;
    drag.stop();drag.ghost.remove();
    list.removeEventListener('scroll',schedule);cancelAnimationFrame(frame);frame=0;
    for(const s of drag.slots){
      for(const el of [s.button,s.star]){
        el.classList.remove('brush-lifted','brush-shift');el.style.removeProperty('translate');
      }
    }
    drag=null;
  }
  function bind(star:HTMLButtonElement,id:string,toggle:()=>void){
    let dragged=false;
    star.onkeydown=event=>{
      if(!list.classList.contains('favoriteList')||!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();event.stopPropagation();
      if(!drag)step(id,event.key==='ArrowUp'?-1:1);
    };
    star.onpointerdown=event=>{
      if(event.button!==0||!event.isPrimary)return;
      dragged=false;
      if(!list.classList.contains('favoriteList')||press)return;
      press=star;active=event.pointerId;x=event.clientX;y=event.clientY;
      star.setPointerCapture(active);
    };
    star.onpointermove=event=>{
      if(active!==event.pointerId||press!==star)return;
      if(!drag){
        if(Math.hypot(event.clientX-x,event.clientY-y)<7)return;
        dragged=true;drag=begin(star);
      }
      x=event.clientX;y=event.clientY;
      event.preventDefault();schedule();
    };
    star.onpointerup=event=>{
      if(active!==event.pointerId||press!==star)return;
      x=event.clientX;y=event.clientY;hit(true);
      const completed=drag;
      cancel();
      if(completed){
        event.preventDefault();
        dropping=true;
        try{commit(completed.slots.map(s=>s.button),completed.from,completed.to);}
        finally{dropping=false;}
      }
    };
    star.onpointercancel=star.onlostpointercapture=event=>{if(active===event.pointerId&&press===star)cancel();};
    star.onclick=event=>{if(!dragged||!event.detail)toggle();dragged=false;};
  }
  return {bind,step,cancel,committing:()=>dropping};
}

import {cue,sequence} from '../ui/flowMotion';
import {motionAllowed} from '../ui/motion';
import {applyRasterEffects} from './rasterFilters';
import {newEffect,rasterEffects,type RasterEffect} from './rasterSettings';

const key='illustro.effect-recents.v1';
const w=64,h=40;
function sample(){
  const data=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const d=Math.hypot(x-23,y-20),light=Math.max(0,1-Math.hypot(x-18,y-14)/24);
    const c=d<14?[52+light*192,71+light*140,128+light*124]:d<16?[32,43,57]:[245-x*2,218-y*3,175+y];
    if(Math.hypot(x-48,y-11)<4)c.fill(255);
    data.set([...c,255],(y*w+x)*4);
  }
  return data;
}

// Show visible differences even for controls whose neutral value preserves the picture.
// These samples never touch the selected layer or a saved recipe.
const examples:Partial<Record<RasterEffect,number[]>>={
  brightness:[28,24,0],levels:[55,208,.86,0,255,0],curves:[0,64,24,128,130,192,230],
  exposure:[1.2,0,1],hue:[95,12,0,0],vibrance:[50,42],balance:[2,-45,24,40,1],temperature:[76,-10]
};
const cache=new Map<string,ImageData>();
export function observeSamples(list:HTMLElement){
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting||list.hidden||!list.contains(entry.target))continue;
      const canvas=entry.target as HTMLCanvasElement,id=canvas.dataset.kind as RasterEffect;
      observer.unobserve(canvas);
      try{
        let pixels=cache.get(id);
        if(!pixels){
          const original=newEffect(id),values=examples[id];
          const step=values?{...original,values}:original;
          const data=applyRasterEffects(sample(),w,h,[step],null);
          pixels=new ImageData(new Uint8ClampedArray(data),w,h);cache.set(id,pixels);
        }
        canvas.getContext('2d')?.putImageData(pixels,0,0);
      }catch{canvas.hidden=true;} // Some effects require a user-provided image or LUT.
    }
  });
  return observer;
}

export function effectLibrary(select:HTMLSelectElement,choose:(id:RasterEffect)=>void){
  let recent:RasterEffect[]=[];
  try{
    const ids:unknown=JSON.parse(localStorage.getItem(key)??'[]');
    if(Array.isArray(ids))recent=ids.filter(id=>typeof id==='string'&&Object.hasOwn(rasterEffects,id)).slice(0,3);
  }catch{/* Storage may be disabled. */}
  const list=document.createElement('div');
  list.className='effect-library';list.hidden=true;
  const observer=observeSamples(list);
  const jump=document.createElement('div');jump.className='effect-sections';jump.hidden=true;
  function close(){observer.disconnect();list.hidden=jump.hidden=true;}
  function open(current?:RasterEffect){
    close();list.replaceChildren();jump.replaceChildren();list.hidden=jump.hidden=false;
    function section(title:string,ids:RasterEffect[]){
      if(!ids.length)return;
      const label=document.createElement('h4');label.textContent=title;list.append(label);
      const anchor=document.createElement('button');
      anchor.type='button';anchor.textContent=title.split('・')[0]!.replace('最近使った効果','最近').replace('色','色・特殊');
      anchor.ariaLabel=title;
      anchor.onclick=()=>{
        list.scrollBy({top:label.getBoundingClientRect().top-list.getBoundingClientRect().top,
          behavior:motionAllowed()?'smooth':'instant'});
        (label.nextElementSibling as HTMLElement)?.focus({preventScroll:true});
        cue(label);
        sequence(list,'button','y',4);
      };
      jump.append(anchor);
      for(const id of ids){
        const b=document.createElement('button'),canvas=document.createElement('canvas');
        b.type='button';b.ariaPressed=String(current===id);b.onclick=()=>{close();choose(id);};
        canvas.width=w;canvas.height=h;canvas.dataset.kind=id;canvas.ariaHidden='true';
        b.append(canvas,id==='highPass'?'細部を抽出':rasterEffects[id].label);list.append(b);observer.observe(canvas);
      }
    }
    section('最近使った効果',recent);
    for(const group of select.querySelectorAll('optgroup'))
      section(group.label,[...group.children].map(opt=>(opt as HTMLOptionElement).value as RasterEffect));
    const active=list.querySelector<HTMLElement>('button[aria-pressed=true]');
    list.scrollTop=active?list.scrollTop+active.getBoundingClientRect().top-list.getBoundingClientRect().top-
      (list.clientHeight-active.clientHeight)/2:0;
  }
  function remember(ids:RasterEffect[]){
    recent=[...new Set([...ids.reverse(),...recent])].slice(0,3);
    try{localStorage.setItem(key,JSON.stringify(recent));}catch{/* Session only. */}
  }
  return {list,jump,open,close,remember};
}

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

export function effectLibrary(select:HTMLSelectElement,choose:(id:RasterEffect)=>void){
  let recent:RasterEffect[]=[];
  try{
    const ids:unknown=JSON.parse(localStorage.getItem(key)??'[]');
    if(Array.isArray(ids))recent=ids.filter(id=>typeof id==='string'&&Object.hasOwn(rasterEffects,id)).slice(0,3);
  }catch{/* Storage may be disabled. */}
  const list=document.createElement('div'),cache=new Map<string,ImageData>();
  list.className='effect-library';list.hidden=true;
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting||list.hidden||!list.contains(entry.target))continue;
      const canvas=entry.target as HTMLCanvasElement,id=canvas.dataset.kind as RasterEffect;
      observer.unobserve(canvas);
      try{
        let pixels=cache.get(id);
        if(!pixels){
          const step=newEffect(id);
          const data=applyRasterEffects(sample(),w,h,[step],null);
          pixels=new ImageData(new Uint8ClampedArray(data),w,h);cache.set(id,pixels);
        }
        canvas.getContext('2d')?.putImageData(pixels,0,0);
      }catch{canvas.hidden=true;} // Some effects require a user-provided image or LUT.
    }
  });
  function close(){observer.disconnect();list.hidden=true;}
  function open(current?:RasterEffect){
    close();list.replaceChildren();list.hidden=false;
    function section(title:string,ids:RasterEffect[]){
      if(!ids.length)return;
      const label=document.createElement('h4');label.textContent=title;list.append(label);
      for(const id of ids){
        const b=document.createElement('button'),canvas=document.createElement('canvas');
        b.type='button';b.ariaPressed=String(current===id);b.onclick=()=>{close();choose(id);};
        canvas.width=w;canvas.height=h;canvas.dataset.kind=id;canvas.ariaHidden='true';
        b.append(canvas,rasterEffects[id].label);list.append(b);observer.observe(canvas);
      }
    }
    section('最近使った効果',recent);
    for(const group of select.querySelectorAll('optgroup'))
      section(group.label,[...group.children].map(opt=>(opt as HTMLOptionElement).value as RasterEffect));
    list.scrollTop=0;
  }
  function remember(ids:RasterEffect[]){
    recent=[...new Set([...ids.reverse(),...recent])].slice(0,3);
    try{localStorage.setItem(key,JSON.stringify(recent));}catch{/* Session only. */}
  }
  return {list,open,close,remember};
}

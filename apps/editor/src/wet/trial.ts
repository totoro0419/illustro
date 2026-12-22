import {paintWet,needsSource,type WetSettings,type Point} from './paint';

// A local contact sheet. No document reads, undo entries or changes to the
// user's brush, even while replaying a stroke with two different settings.
export function wetTrial(read:()=>WetSettings){
  const root=document.createElement('div');
  root.style.cssText='grid-column:1 / -1;min-width:0';
  const canvas=document.createElement('canvas'),width=224,height=80;
  canvas.width=width;canvas.height=height;canvas.ariaLabel='混色の試し描き';
  canvas.style.cssText='display:block;width:100%;touch-action:none;border-radius:8px';
  const ctx=canvas.getContext('2d');
  const area={x:0,y:0,width,height},pixels=new Uint8ClampedArray(width*height*4);
  const demo=Array.from({length:50},(_,i)=>({x:16+4*i,y:40-14*Math.sin(i*.125),pressure:.5+.48*Math.sin(i*.063),t:6*i}));
  let points:Point[]=demo,frame=0,captured:number|null=null,base:WetSettings|undefined;
  const comparison=document.createElement('button');
  comparison.type='button';comparison.textContent='変更前';comparison.setAttribute('aria-pressed','false');
  const reset=document.createElement('button');
  reset.type='button';reset.textContent='見本に戻す';
  const controls=document.createElement('div');controls.className='box-actions';
  controls.append(comparison,reset);root.append(canvas,controls);
  function draw(){
    frame=0;if(!ctx||!canvas.offsetWidth)return;
    let settings:WetSettings;
    try{settings=read();}catch{return;}
    if(needsSource(settings.mode))return;
    base??=settings;
    if(comparison.getAttribute('aria-pressed')==='true')settings=base;
    pixels.fill(0);
    if(settings.mode==='blur'||settings.mode==='smudge'||!settings.pigment){
      for(let i=0;i<width*height;i++){
        const d=Math.hypot((i%width-68)/42,(Math.floor(i/width)-31)/14);
        if(d<1)pixels.set([42,48,60,Math.round(230*Math.min(1,6*(1-d)))],4*i);
      }
    }
    const out=paintWet({destination:{area,pixels},points,offset:{x:0,y:0},selection:null,reference:null,alphaLocked:false,
      settings:{...settings,size:Math.min(58,settings.size)}});
    const image=ctx.createImageData(width,height);image.data.set(out.pixels);ctx.putImageData(image,0,0);
  }
  const update=()=>{if(!frame)frame=requestAnimationFrame(draw);};
  const point=(e:PointerEvent)=>{
    const rect=canvas.getBoundingClientRect();
    return {x:(e.clientX-rect.left)*width/rect.width,y:(e.clientY-rect.top)*height/rect.height,
      pressure:e.pointerType==='pen'?e.pressure:.9,t:e.timeStamp};
  };
  canvas.onpointerdown=e=>{
    if(captured!==null)return;
    captured=e.pointerId;canvas.setPointerCapture(captured);points=[point(e)];update();
  };
  canvas.onpointermove=e=>{
    if(captured!==e.pointerId||points.length>250)return;
    const p=point(e),prev=points.at(-1)!;
    if(Math.hypot(p.x-prev.x,p.y-prev.y)>1){points.push(p);update();}
  };
  canvas.onlostpointercapture=e=>{if(captured===e.pointerId)captured=null;};
  comparison.onclick=()=>{
    const before=comparison.getAttribute('aria-pressed')!=='true';
    comparison.setAttribute('aria-pressed',String(before));
    comparison.textContent=before?'変更後':'変更前';update();
  };
  reset.onclick=()=>{points=demo;update();};
  new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))update();}).observe(canvas);
  return {root,update,baseline:()=>{
    base=undefined;comparison.textContent='変更前';comparison.setAttribute('aria-pressed','false');update();
  }};
}

import {nativeBrushSensors} from '../brushInput';
import {defaultPressureRange,readPressureRange} from './inputDiagnostics';

export type SamplePoint={x:number;y:number;t:number;pressure:number;pointerType:string;phase?:'release'};
export function strokeSample(label:string,render:(canvas:HTMLCanvasElement,path:SamplePoint[],compare:boolean)=>{changed:boolean;scale:number},ownResolution=false){
  const root=document.createElement('div');root.className='strokeSample';
  const fold=document.createElement('button'),restore=document.createElement('button'),compare=document.createElement('button');
  const canvas=document.createElement('canvas'),ratio=document.createElement('small');
  canvas.className='liveStroke';canvas.ariaLabel=label;
  for(const b of [fold,restore,compare])b.type='button';
  fold.textContent='見本';restore.textContent='自動に戻す';compare.textContent='開始時';
  restore.hidden=compare.hidden=true;
  const field=document.createElement('div');field.className='sampleField';
  field.append(canvas,ratio);root.append(fold,field,restore,compare);
  const short=matchMedia('(min-width:560px) and (max-height:500px)');
  let path:SamplePoint[]=[],old=path,active:number|null=null,frame=0,before=false,visible=false;
  let scale=1,origin=0,range=defaultPressureRange;
  const update=()=>{
    if(frame||!visible)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(!visible||!canvas.clientWidth||!canvas.clientHeight)return;
      const w=Math.round(canvas.clientWidth),h=Math.round(canvas.clientHeight);
      if(!ownResolution&&(canvas.width!==w||canvas.height!==h)){canvas.width=w;canvas.height=h;}
      const finger=document.querySelector<HTMLInputElement>('#finger');
      canvas.style.touchAction=finger?.checked?'none':'pan-y';
      try{
        const result=render(canvas,path.map(p=>({...p,x:(p.x-.5)*Math.min(w,scale*h)+w/2,y:(p.y-.5)*Math.min(h,w/scale)+h/2})),before);
        ratio.textContent=result.scale<1?Math.round(result.scale*100)+'%':'';
        if(active===null){
          restore.hidden=!path.length;compare.hidden=!result.changed;
          if(!result.changed)before=false;
          compare.textContent=before?'現在へ':'開始時';compare.ariaPressed=String(before);
        }
      }catch{ratio.textContent='見本を表示できません';}
    });
  };
  const layout=()=>{fold.hidden=!short.matches;root.classList.toggle('compact',short.matches);fold.ariaExpanded=String(!short.matches);update();};
  fold.onclick=()=>{root.classList.toggle('compact');fold.ariaExpanded=String(!root.classList.contains('compact'));update();};
  short.addEventListener('change',layout);layout();
  restore.onclick=()=>{path=[];update();};compare.onclick=()=>{before=!before;update();};
  function add(e:PointerEvent){
    const r=canvas.getBoundingClientRect();
    const sensors=nativeBrushSensors(e),raw=sensors.pressure;
    const pressure=raw!==undefined&&raw>0?range.fixed??Math.max(0,Math.min(1,(raw-range.minimum)/(range.maximum-range.minimum))):raw;
    const p:SamplePoint={...sensors,...(e.type==='pointerup'?{phase:'release' as const}:{}),x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height,t:e.timeStamp-origin,
      pressure:pressure??.76,pointerType:e.pointerType};
    const last=path.at(-1);
    if(last&&!p.phase&&last.x===p.x&&last.y===p.y&&last.pressure===p.pressure&&last.t===p.t)return;
    if(last)p.t=Math.max(p.t,last.t);
    if(e.pointerType==='pen'&&e.pressure<=0)p.pressure=e.type==='pointerup'?0:last?.pressure??.05;
    if(path.length>=720){
      // Keep both pressure extrema in each short interval and both ends.
      const reduced=[path[0]!];
      for(let i=1;i<path.length-1;i+=4){
        const part=path.slice(i,i+4),a=part.reduce((v,q)=>q.pressure<v.pressure?q:v),b=part.reduce((v,q)=>q.pressure>=v.pressure?q:v);
        reduced.push(...part.filter(q=>q===a||q===b));
      }
      path=reduced;
    }
    path.push(p);update();
  }
  canvas.onpointerdown=e=>{
    if(active!==null||e.button!==0||e.pointerType==='touch'&&!document.querySelector<HTMLInputElement>('#finger')?.checked)return;
    range=readPressureRange();active=e.pointerId;old=path;path=[];origin=e.timeStamp;scale=canvas.clientWidth/canvas.clientHeight;
    canvas.setPointerCapture(active);add(e);
  };
  canvas.onpointermove=e=>{
    if(active!==e.pointerId)return;
    const events=e.getCoalescedEvents?.();
    if(events?.length)for(const point of events)add(point);else add(e);
  };
  canvas.onpointerup=e=>{if(active===e.pointerId){add(e);active=null;update();}};
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{if(active===e.pointerId){active=null;path=old;update();}};
  new IntersectionObserver(entries=>{visible=!!entries.at(-1)?.isIntersecting;update();}).observe(canvas);
  new ResizeObserver(update).observe(canvas);
  return {root,update,reset(){path=[];old=path;before=false;active=null;restore.hidden=compare.hidden=true;update();}};
}

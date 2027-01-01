import {needsSource,type WetSettings} from './paint';
import {strokeSample} from '../ui/strokeSample';
import {trialRaster,type TrialJob,type TrialInput} from './sample';

export function wetTrial(read:()=>WetSettings,input:()=>TrialInput){
  let base:WetSettings|undefined;
  type Task={canvas:HTMLCanvasElement;job:TrialJob;version:number};
  let version=0,waiting:Task|undefined,busy=false,worker:Worker|undefined,local=false;
  const draw=()=>{
    const task=waiting;
    if(busy||!task)return;
    waiting=undefined;
    const {job,canvas}=task;
    if(!canvas.clientWidth)return;
    busy=true;
    const finish=(pixels:Uint8ClampedArray|null)=>{
      busy=false;
      if(version===task.version&&canvas.clientWidth){
        if(pixels){
          const c=canvas.getContext('2d')!;
          if(canvas.width!==job.width||canvas.height!==job.height){canvas.width=job.width;canvas.height=job.height;}
          const data=c.createImageData(job.width,job.height);data.data.set(pixels);c.putImageData(data,0,0);
        }else canvas.getContext('2d')?.clearRect(0,0,canvas.width,canvas.height);
      }
      draw();
    };
    const fallback=()=>{
      worker?.terminate();worker=undefined;local=true;
      if(version!==task.version){finish(null);return;}
      try{finish(trialRaster(job));}catch{finish(null);}
    };
    if(local){fallback();return;}
    try{
      worker??=new Worker(new URL('./sample.worker.ts',import.meta.url),{type:'module'});
      worker.onmessage=e=>finish(e.data);
      worker.onerror=fallback;
      worker.postMessage(job);
    }catch{fallback();}
  };
  const sample=strokeSample('混色の試し描き',(canvas,path,before)=>{
    const current=read();base??=structuredClone(current);
    const changed=JSON.stringify(current)!==JSON.stringify(base);
    const settings=before&&changed?base:current;
    if(needsSource(settings.mode))return {changed:false,scale:1};
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const scale=Math.min(1,h*.66/settings.size);
    // Keep the real brush diameter, grain and spacing. Shrink the finished
    // image uniformly instead of changing the brush's physical settings.
    const width=Math.round(w/scale),height=Math.round(h/scale);
    const points=path.length?path.map(p=>({...p,x:p.x/scale,y:p.y/scale})):
      Array.from({length:50},(_,i)=>({x:width*(.06+.88*i/49),y:height*(.5-.19*Math.sin(i*.125)),pressure:.5+.48*Math.sin(i*.063),t:6*i,pointerType:'pen'}));
    waiting={canvas,version:++version,job:{width,height,settings,path:points,input:input(),zoom:scale}};
    draw();
    return {changed,scale};
  },true);
  return {...sample,baseline(){version++;waiting=undefined;base=structuredClone(read());sample.reset();}};
}

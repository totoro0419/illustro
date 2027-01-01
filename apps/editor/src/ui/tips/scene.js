import {measure,introduction} from './workspace.js';
import {tipGestures} from './pointer.js';

const library={
  pilots:()=>import('./pilots.js'), early:()=>import('./early.js'),
  mid:()=>import('./mid.js'), fx:()=>import('./fx.js'), late:()=>import('./late.js'),
};
const routes={wide:()=>import('./wide.json'),phone:()=>import('./phone.json'),side:()=>import('./side.json')};
const ease=(t,start,duration)=>{
  const u=Math.min(1,Math.max(0,(t-start)/duration));
  return u*u*(3-2*u);
};
const stepTime=1.27;
export async function createScene(canvas,id,mode,signal){
  const {default:data}=await routes[mode]();
  const [group,indices]=data.routes[id];
  const steps=indices.map(i=>data.steps[i]);
  signal.throwIfAborted();
  const [model,scene]=await Promise.all([measure(mode,steps[0][0]),library[group]()]);
  signal.throwIfAborted();
  const paint=await scene.prepare(id,mode!=='wide');
  signal.throwIfAborted();
  const demo=(ctx,t,gesture)=>{
    ctx.save();
    ctx.fillStyle='#f7f7f5';ctx.fillRect(0,0,960,600);
    paint(ctx,t,gesture);
    ctx.restore();
  };
  // The demo includes explanations and comparisons. Only the original
  // artwork belongs on the miniature editor paper.
  const art=scene.artwork(id,paint);
  const intro=await introduction(model,steps,art,id);
  signal.throwIfAborted();
  const g=canvas.getContext('2d',{alpha:false}),gesture=tipGestures(g,ease);
  const start=steps.length*stepTime;
  let last=-1;
  return {
    poster:steps[0][0]==='@draw'?.98:0,
    duration:start+(scene.duration?.(id)??6),
    render(t){
      const index=Math.min(steps.length,Math.floor(t/stepTime));
      if(last!==index){
        last=index;
        canvas.dataset.step=steps[index]?.[0]??'demo';
        canvas.dataset.origin=index===steps.length?'scene':intro.source(index);
      }
      if(index===steps.length){demo(g,t-start,gesture);return}
      intro(g,index,t-index*stepTime,gesture,ease);
    }
  };
}

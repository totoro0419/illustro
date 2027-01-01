import type {Layout,Scene} from './scene.js';
import {cancelMotion,motionAllowed} from '../motion';

type Tip={id:string;title:string;summary:string};
const button=(name:string,path:string)=>{
  const node=document.createElement('button');
  node.type='button';node.ariaLabel=node.title=name;
  node.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="'+path+'"/></svg>';
  return node;
};

// Home and the guide share one clock, one output and at most one scene.
// This controller never imports an editor command or dispatches input.
export function tipPlayer(home:HTMLElement,detail:HTMLElement,compact:MediaQueryList){
  const stage=document.createElement('span');
  stage.className='tip-stage';
  const canvas=document.createElement('canvas');
  canvas.width=960;canvas.height=600;canvas.setAttribute('role','img');
  const controls=document.createElement('span');
  controls.className='tip-controls';
  const toggle=button('再生','M6 4v16l13-8z');
  const reset=button('最初から再生','M5 4h2v16H5zm14 0v16L8 12z');
  const zoom=button('全画面で見る','M3 3h7v2H5v5H3zm11 0h7v7h-2V5h-5zM3 14h2v5h5v2H3zm16 0h2v7h-7v-2h5z');
  const seek=document.createElement('input');
  seek.type='range';seek.dataset.workspaceNative='';seek.ariaLabel='再生位置';seek.min='0';seek.step='0.01';
  controls.append(reset,toggle,seek);
  if(document.fullscreenEnabled)controls.append(zoom);
  const retry=document.createElement('button');
  retry.className='tip-retry';retry.type='button';retry.textContent='もう一度読み込む';retry.hidden=true;
  stage.append(canvas);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let tip:Tip|undefined,scene:Scene|undefined,load:AbortController|undefined;
  let frame=0,previous=0,seconds=0,visible=false,playing=false,pausedByUser=false,resizeTimer=0;
  const layout=():Layout=>{
    const hand=document.getElementById('handBar')?.getBoundingClientRect();
    return compact.matches?(hand&&hand.height>hand.width?'side':'phone'):'wide';
  };
  const draw=()=>{
    scene?.render(seconds);
    if(controls.isConnected)seek.value=String(seconds);
  };
  const tick=(now:number)=>{
    frame=requestAnimationFrame(tick);
    if(!scene||now-previous<32)return;
    if(previous)seconds=(seconds+Math.min(100,now-previous)/1000)%scene.duration;
    previous=now;draw();
  };
  const sync=()=>{
    cancelAnimationFrame(frame);previous=0;
    if(playing&&visible&&scene&&!document.hidden)frame=requestAnimationFrame(tick);
    const label=playing?'一時停止':'再生';
    toggle.ariaLabel=toggle.title=label;
    toggle.querySelector('path')!.setAttribute('d',playing?'M6 4h4v16H6zm8 0h4v16h-4z':'M6 4v16l13-8z');
    stage.dataset.playing=String(playing);
  };
  const view=new IntersectionObserver(([entry])=>{visible=!!entry?.isIntersecting;sync();});
  const start=async()=>{
    if(!tip)return;
    load?.abort();load=new AbortController();
    const {signal}=load,mode=layout(),id=tip.id;
    stage.ariaBusy='true';retry.hidden=true;canvas.hidden=false;controls.inert=true;
    delete canvas.dataset.tip;scene=undefined;seconds=0;sync();
    try{
      const {createScene}=await import('./scene.js');
      if(signal.aborted)return;
      const next=await createScene(canvas,Number(id.slice(4)),mode,signal);
      if(signal.aborted)return;
      scene=next;seconds=playing?0:scene.poster;seek.max=String(next.duration);canvas.dataset.layout=mode;
      draw();canvas.dataset.tip=id;
      controls.inert=false;stage.ariaBusy='false';sync();
    }catch(error){
      if(signal.aborted)return;
      console.warn('Tips',id,error);
      stage.ariaBusy='false';scene=undefined;canvas.hidden=true;retry.hidden=false;sync();
    }
  };
  let viewport='';
  const resize=()=>{
    // Ignore mobile address bar changes. Do not restart while scrubbing.
    const next=layout()+'-'+innerWidth;
    if(next===viewport)return;
    viewport=next;
    schedule();
  };
  const schedule=()=>{
    clearTimeout(resizeTimer);
    resizeTimer=window.setTimeout(()=>void start(),110);
  };
  const observe=new MutationObserver(schedule);
  const motion=()=>{playing=motionAllowed()&&!pausedByUser;sync()};
  const preference=new MutationObserver(motion);
  const full=()=>{zoom.ariaLabel=zoom.title=document.fullscreenElement===stage?'全画面を閉じる':'全画面で見る'};
  const stop=()=>{
    clearTimeout(resizeTimer);load?.abort();scene=tip=undefined;
    playing=visible=false;sync();
    observe.disconnect();view.disconnect();preference.disconnect();
    window.removeEventListener('resize',resize);
    document.removeEventListener('visibilitychange',sync);
    document.removeEventListener('fullscreenchange',full);
    reduced.removeEventListener('change',motion);
    stage.remove();controls.remove();retry.remove();
  };
  retry.onclick=()=>void start();
  reset.onclick=()=>{seconds=0;playing=true;pausedByUser=false;draw();sync()};
  toggle.onclick=()=>{playing=!playing;pausedByUser=!playing;sync()};
  seek.oninput=()=>{seconds=seek.valueAsNumber;draw();previous=0};
  zoom.onclick=()=>void (document.fullscreenElement===stage?document.exitFullscreen():stage.requestFullscreen()).catch(()=>{});
  return (screen:string,card:Tip)=>{
    const host=screen==='feature'?detail:screen==='home'&&!home.closest('[hidden]')?home:null;
    if(!host){if(tip)stop();return}
    if(tip?.id===card.id){
      if(stage.parentElement===host)return;
      // Move the exact playing frame. Do not restart the scene, lose a pause
      // or re-request the illustration just to reveal its controls.
      if(host===detail)stage.append(retry,controls);
      else {retry.remove();controls.remove();}
      host.prepend(stage);
      if(scene)seek.value=String(seconds);
      return;
    }
    cancelMotion(canvas,'tip-transfer');
    stop();
    tip=card;pausedByUser=false;playing=motionAllowed();
    canvas.ariaLabel=card.title;canvas.setAttribute('aria-description',card.summary);

    if(host===detail)stage.append(retry,controls);
    host.prepend(stage);
    viewport=layout()+'-'+innerWidth;
    window.addEventListener('resize',resize);
    reduced.addEventListener('change',motion);
    preference.observe(document.documentElement,{attributes:true,attributeFilter:['data-illustro-reduced-motion']});
    document.addEventListener('visibilitychange',sync);
    document.addEventListener('fullscreenchange',full);
    const shelf=document.getElementById('toolShelf');
    if(shelf)observe.observe(shelf,{childList:true});
    view.observe(stage);
    void start();
  };
}

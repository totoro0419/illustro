import './drawingPreparation.css';
import {icon} from './icons';

// A blank work is already bound and may change tools. A saved work is
// different: until verified, never expose the outgoing work for edits.
export function drawingPreparation(app:HTMLElement){
  const area=app.querySelector<HTMLElement>('#canvasArea .surface')!;
  const notice=document.createElement('div');
  notice.id='drawingPreparation';
  notice.hidden=true;
  notice.innerHTML='<i aria-hidden="true"></i><span role="status"></span><div hidden><button type="button">再試行</button><button type="button">標準描画で開始</button></div>';
  const recovery=notice.querySelector('div')!;
  const [retry,fallback]=recovery.querySelectorAll('button');
  const message=notice.querySelector('span')!;
  const back=document.createElement('button');
  back.type='button';back.id='openingHome';back.hidden=true;
  back.innerHTML=icon('home');back.setAttribute('aria-label','ホームへ戻る');
  document.body.append(notice,back);
  let generation=0,show=0,slow=0;
  const position=()=>{
    if(notice.hidden&&back.hidden)return;
    const rect=area.getBoundingClientRect();
    notice.style.left=rect.left+rect.width/2+'px';
    notice.style.top=rect.top+rect.height/2+'px';
    if(!back.hidden){
      const home=app.querySelector<HTMLElement>('#home')!.getBoundingClientRect();
      back.style.left=Math.max(0,home.left+home.width/2-22)+'px';
      back.style.top=Math.max(0,home.top+home.height/2-22)+'px';
    }
  };
  const observer=new ResizeObserver(position);
  function clear(){
    ++generation;clearTimeout(show);clearTimeout(slow);observer.disconnect();
    recovery.hidden=notice.hidden=back.hidden=true;retry!.onclick=fallback!.onclick=null;message.textContent='';back.onclick=null;
    area.inert=false;area.removeAttribute('aria-busy');
    delete app.dataset.preparing;
  }
  function start(leave?:()=>void,restart?:(again:boolean)=>void){
    clear();
    const owner=generation;
    const finish=()=>{if(owner===generation)clear();};
    app.dataset.preparing=leave?'restore':'ink';
    area.inert=true;area.setAttribute('aria-busy','true');
    if(leave){
      back.hidden=false;
      back.onclick=()=>{finish();leave();};
    }
    observer.observe(area);position();
    show=window.setTimeout(()=>{
      notice.hidden=false;position();message.textContent='描画を準備中';
    },140);
    const delayed=()=>{
      message.textContent=leave?'読み込みに時間がかかっています。ホームから再度開けます。':'準備に時間がかかっています';
      if(!restart)return;
      recovery.hidden=false;
      retry!.onclick=()=>{
        recovery.hidden=true;message.textContent='描画を準備中';
        restart(true);slow=window.setTimeout(delayed,9000);
      };
      fallback!.onclick=()=>restart(false);
    };
    slow=window.setTimeout(delayed,9000);
    return finish;
  }
  return {start,clear};
}

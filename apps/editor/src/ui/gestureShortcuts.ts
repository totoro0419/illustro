type Action='undo'|'redo'|'none';
type GesturePreferences={two:Action;three:Action};
const KEY='illustro.c04.touch-gestures.v1';
function read():GesturePreferences{
  try{
    const item=JSON.parse(localStorage.getItem(KEY)||'null');
    if(item?.version===2&&[item.two,item.three].every(v=>['undo','redo','none'].includes(v)))return item;
    if(item?.version===1)return {two:item.twoFingerUndo?'undo':'none',three:item.threeFingerRedo?'redo':'none'};
  }catch{}
  return {two:'undo',three:'redo'};
}
type Contact=Readonly<{x:number;y:number;started:number}>;
export function installGestureShortcuts(){
  const workspace=document.getElementById('workspaceBoxBody');
  const viewport=document.querySelector<HTMLElement>('.surface');
  if(!workspace||!viewport)return;
  // Run before document-level selection and viewport-level drawing listeners.
  const pens=new Set<number>(),ignored=new Set<number>();
  const canvasInput=(e:PointerEvent)=>e.target instanceof Element&&viewport.contains(e.target)&&
    !e.target.closest('button,input,select,textarea,[contenteditable], [data-canvas-no-input]');
  window.addEventListener('pointerdown',e=>{
    if(!canvasInput(e))return;
    if(e.pointerType==='pen'){pens.add(e.pointerId);cancel();}
    if(e.pointerType==='touch'&&pens.size){
      ignored.add(e.pointerId);e.preventDefault();e.stopImmediatePropagation();
    }
  },true);
  for(const name of ['pointerup','pointercancel'] as const)window.addEventListener(name,e=>{
    pens.delete(e.pointerId);
    if(ignored.delete(e.pointerId))e.stopImmediatePropagation();
  },true);
  window.addEventListener('blur',()=>{pens.clear();ignored.clear();});
  let settings=read();
  const details=document.createElement('details');details.className='c04-gesture-settings';
  const title=document.createElement('summary');title.textContent='指で戻す・やり直す';
  const message=document.createElement('p');
  message.textContent='二本・三本の指で短く同時にタップします。指を動かすと画面操作になります。';
  const status=document.createElement('output');status.setAttribute('role','status');
  details.append(title,message);
  for(const key of ['two','three'] as const){
    const label=document.createElement('label'),choice=document.createElement('select');
    label.append(key==='two'?'二本指':'三本指',choice);
    choice.append(new Option('元に戻す','undo'),new Option('やり直す','redo'),new Option('割り当てなし','none'));
    choice.value=settings[key];
    choice.onchange=()=>{
      settings[key]=choice.value as Action;
      try{localStorage.setItem(KEY,JSON.stringify({...settings,version:2}));status.textContent='変更しました。';}
      catch{status.textContent='今回は変更しましたが、設定を保存できませんでした。';}
    };
    details.append(label);
  }
  details.append(status);workspace.append(details);
  let sequence:{
    started:number;lastDown:number;
    active:Map<number,Contact>;count:number;cancelled:boolean;finished:number;
  }|null=null;
  const cancel=()=>{sequence=null;};
  window.addEventListener('pointerdown',e=>{
    if(!canvasInput(e))return;
    if(e.pointerType!=='touch'||(settings.two==='none'&&settings.three==='none'))return;
    if(e.target instanceof Element&&e.target.closest('button,input,select,textarea,[contenteditable]'))return;
    const now=performance.now();
    if(!sequence||sequence.active.size===0){
      sequence={started:now,lastDown:now,active:new Map(),count:0,cancelled:false,finished:0};
    }
    const run=sequence;
    if(now-run.started>180||run.active.size>=3||Math.max(e.width,e.height)>=45)run.cancelled=true;
    run.active.set(e.pointerId,{x:e.clientX,y:e.clientY,started:now});
    run.count++;run.lastDown=now;
  },{capture:true,passive:true});
  window.addEventListener('pointermove',e=>{
    const run=sequence;if(!run||e.pointerType!=='touch'||run.cancelled)return;
    const first=run.active.get(e.pointerId);
    if(first&&Math.hypot(first.x-e.clientX,first.y-e.clientY)>10)run.cancelled=true;
  },{capture:true,passive:true});
  const finish=(e:PointerEvent,cancelled=false)=>{
    const run=sequence;
    if(!run||e.pointerType!=='touch'||!run.active.has(e.pointerId))return;
    const first=run.active.get(e.pointerId)!;
    if(cancelled||Math.hypot(first.x-e.clientX,first.y-e.clientY)>10)run.cancelled=true;
    run.active.delete(e.pointerId);run.finished=performance.now();
    if(run.active.size>0)return;
    sequence=null;
    if(run.cancelled||run.count<2||run.count>3||run.finished-run.started>260||run.lastDown-run.started>140)return;
    const action=run.count===2?settings.two:settings.three;if(action==='none')return;
    // Process after the canvas receives the last pointerup. Do not intercept or
    // delay native navigation pointer events and do not act during a stroke.
    window.setTimeout(()=>{
      if(document.querySelector('dialog[open]'))return;

      const button=document.getElementById(action) as HTMLButtonElement|null;
      if(button&&!button.disabled){button.click();status.textContent=action==='undo'?'元に戻しました。':'やり直しました。';}
    });
  };
  window.addEventListener('pointerup',e=>finish(e),{capture:true,passive:true});
  window.addEventListener('pointercancel',e=>finish(e,true),{capture:true,passive:true});
  window.addEventListener('blur',cancel);
}

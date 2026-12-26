// Start browser GPU acquisition before the rest of the editor builds its UI.
// No work, input listeners or storage are attached to this worker yet.
import url from '../../../packages/brush-rt/dist/rt/drawing.worker.mjs?worker&url';
let pending:Worker|null=null;
let timer:number;
let claimed=false;
const query=new URLSearchParams(globalThis.location?.search);
const requested=query.get('backend');
const backend=requested==='webgl2'||requested==='webgpu'?requested:'auto';
function discard(){
  pending?.terminate();
  pending=null;
  clearTimeout(timer);
}
export function primeDrawing(){
  if(typeof document==='undefined'||claimed||pending||document.hidden||query.has('qa')||location.pathname.includes('/qa/')||requested==='canvas2d')return;
  try{
    pending=new Worker(url,{type:'module'});
    const worker=pending;
    worker.onerror=()=>{if(pending===worker)discard();};
    pending.postMessage({method:'prime',backend});
  }catch{discard();}
}
// Retain one unattached device while the user chooses a size. Once claimed
// its lifetime belongs to DrawingHost, including after a return to Home.
if(typeof document!=='undefined'&&(!location.hash||location.hash==='#home')){
  const refresh=()=>{
    clearTimeout(timer);
    if(claimed)return;
    if(document.hidden){
      if(pending)timer=window.setTimeout(discard,30000);
    }else if(!location.hash||location.hash==='#home')primeDrawing();
  };
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('pagehide',discard);
  window.addEventListener('pageshow',refresh);
  refresh();
}
export function takePrimed(workerUrl:string,mode:string){
  claimed=true;
  if(workerUrl!==url||mode!==backend)discard();
  const worker=pending;
  pending=null;
  if(worker){clearTimeout(timer);worker.onerror=null;}
  return worker;
}

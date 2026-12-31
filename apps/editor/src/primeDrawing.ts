// Start browser GPU acquisition before the rest of the editor builds its UI.
// No work, input listeners or storage are attached to this worker yet.
import url from '../../../packages/brush-rt/dist/rt/drawing.worker.mjs?worker&url';
type PrimedWorker=Worker&{primedWebGL?:boolean};
let pending:PrimedWorker|null=null;
let draftTimer:number;
let timer:number;
let claimed=false;
const query=new URLSearchParams(globalThis.location?.search);
const requested=query.get('backend');
const backend=requested==='webgl2'||requested==='webgpu'?requested:'auto';
export function discardPrimed(){
  clearTimeout(draftTimer);
  pending?.terminate();
  pending=null;
  clearTimeout(timer);
}
export function primeDrawing(width?:number,height?:number){
  if(typeof document==='undefined'||claimed||document.hidden||query.has('qa')||location.pathname.includes('/qa/')||requested==='canvas2d')return;
  try{
    if(!pending){
      pending=new Worker(url,{type:'module'});
      const worker=pending;
      worker.onerror=()=>{if(pending===worker)discardPrimed();};
      worker.onmessage=event=>{
        if(pending===worker&&event.data?.type==='primedWebGL')worker.primedWebGL=true;
      };
      worker.postMessage({method:'prime',backend});
    }
    // Share the existing device, never start a document while typing. The
    // worker retains at most one transparent window, even for an 8K draft.
    if(width&&height&&query.get('engine')!=='split'&&query.get('engine')!=='direct'){
      clearTimeout(draftTimer);
      const worker=pending;
      draftTimer=window.setTimeout(()=>{
        if(pending===worker&&!document.hidden)worker.postMessage({method:'primeBlank',width,height});
      },80);
    }
  }catch{discardPrimed();}
}
// Retain one unattached device while the user chooses a size. Once claimed
// its lifetime belongs to DrawingHost, including after a return to Home.
if(typeof document!=='undefined'&&(!location.hash||location.hash==='#home')){
  const refresh=()=>{
    clearTimeout(timer);
    if(claimed)return;
    if(document.hidden){
      if(pending)timer=window.setTimeout(discardPrimed,30000);
    }else if(!location.hash||location.hash==='#home')primeDrawing();
  };
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('pagehide',discardPrimed);
  window.addEventListener('pageshow',refresh);
  refresh();
}
export function takePrimed(workerUrl:string,mode:string){
  claimed=true;
  if(workerUrl!==url||mode!==backend)discardPrimed();
  const worker=pending;
  pending=null;
  clearTimeout(draftTimer);
  if(worker){clearTimeout(timer);worker.onerror=null;worker.onmessage=null;}
  return worker;
}

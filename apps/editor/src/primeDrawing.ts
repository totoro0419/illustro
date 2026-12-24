// Start browser GPU acquisition before the rest of the editor builds its UI.
// No work, input listeners or storage are attached to this worker yet.
import url from '../../../packages/brush-rt/dist/rt/drawing.worker.mjs?worker&url';
let pending:Worker|null=null;
let timer:number;
const query=new URLSearchParams(location.search);
const requested=query.get('backend');
const backend=requested==='webgl2'||requested==='webgpu'?requested:'auto';
function discard(){
  pending?.terminate();
  pending=null;
  clearTimeout(timer);
}
export function primeDrawing(){
  if(pending||document.hidden||query.has('qa')||location.pathname.includes('/qa/')||requested==='canvas2d')return;
  try{
    pending=new Worker(url,{type:'module'});
    pending.onerror=discard;
    pending.postMessage({method:'prime',backend});
    timer=window.setTimeout(discard,15000);
  }catch{discard();}
}
if(!location.hash||location.hash==='#home')primeDrawing();
export function takePrimed(workerUrl:string,mode:string){
  if(workerUrl!==url||mode!==backend)discard();
  const worker=pending;
  pending=null;
  if(worker){clearTimeout(timer);worker.onerror=null;}
  return worker;
}

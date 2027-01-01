// Yield between batches of real data, never to await a display frame.
// A hidden tab still needs to finish saves and history restores.
export function yieldRasterTask():Promise<void>{
  const scheduler=(globalThis as {scheduler?:{yield?:()=>Promise<void>}}).scheduler;
  if(scheduler?.yield)return scheduler.yield();
  if(typeof MessageChannel==='undefined')return new Promise(resolve=>setTimeout(resolve,0));
  return new Promise(resolve=>{
    const {port1,port2}=new MessageChannel();
    port1.onmessage=()=>{port1.close();port2.close();resolve();};
    port2.postMessage(null);
  });
}

export async function finishRaster<T>(steps:Generator<void,T>,check?:()=>void){
  let start=performance.now();
  for(;;){
    const item=steps.next();
    if(item.done)return item.value;
    if(performance.now()-start>=3){
      await yieldRasterTask();
      check?.();
      start=performance.now();
    }
  }
}

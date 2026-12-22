import {paintChunks,type WetJob} from './paint';
self.onmessage=async (event:MessageEvent<WetJob>)=>{
  try{
    const chunks=paintChunks(event.data);
    let step=chunks.next();
    while(!step.done){await new Promise(resolve=>setTimeout(resolve,0));step=chunks.next();}
    const {pixels,changed}=step.value;
    self.postMessage({pixels,changed},{transfer:[pixels.buffer]});
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};

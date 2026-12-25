import {trialRaster,type TrialJob} from './sample';
self.onmessage=({data}:MessageEvent<TrialJob>)=>{
  try{
    const pixels=trialRaster(data);
    self.postMessage(pixels,{transfer:[pixels.buffer]});
  }catch{self.postMessage(null);}
};

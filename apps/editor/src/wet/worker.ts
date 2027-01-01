import {prepareBroad} from './broad';
import {WetEngine,type Request} from './engine';

const engine=new WetEngine();
self.onmessage=async(event:MessageEvent<Request>)=>{
  const request=event.data;
  try{
    const result=await engine.process(request);
    if(!result)return;
    const transfer:Transferable[]=[];
    if(result.kind==='repair')transfer.push(result.pixels.buffer);
    if(result.kind==='stroke'){
      for(const patch of result.patches)transfer.push(patch.pixels.buffer);
      for(const {resume} of result.evicted){
        transfer.push(resume.pixels.buffer);
        if(resume.pool)transfer.push(resume.pool.buffer);
      }
    }
    self.postMessage(result,{transfer});
  }catch(error){
    self.postMessage({kind:'error',id:request.id,message:error instanceof Error?error.message:String(error)});
  }
};
void prepareBroad();
self.postMessage({kind:'ready'});

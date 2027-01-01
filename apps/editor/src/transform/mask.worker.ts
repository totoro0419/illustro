import {digestLayerMask,transformLinkedMask} from './mask';

// Transform independently of the image worker. Only confirmed edits need
// a digest, and cancelling a preview can terminate its worker immediately.
self.onmessage=async({data})=>{
  try{
    const mask=transformLinkedMask(data.source,data.settings,data.width,data.height);
    self.postMessage(data.preview?{mask}:{mask,digest:await digestLayerMask(mask)});
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};

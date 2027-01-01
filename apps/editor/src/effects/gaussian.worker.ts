import {gaussianRows} from './gaussian';

self.onmessage=({data}:MessageEvent<{source:Uint8Array;width:number;radius:number}>)=>{
  const {source,width,radius}=data;
  const result=gaussianRows(source,width,source.length/(4*width),radius);
  self.postMessage(result,{transfer:[result.buffer]});
};

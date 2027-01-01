import {createStrokeInput} from '@illustro/brush-rt';
import type {SamplePoint} from '../ui/strokeSample';
import {paintWet,type WetSettings} from './paint';

export type TrialInput={stabilization:number;midpoint:number;speed:boolean};
export type TrialJob={width:number;height:number;path:SamplePoint[];settings:WetSettings;input:TrialInput;zoom:number};

// Contact coordinates are already in model pixels, with device range applied
// once by the pointer sampler. Non-pen pressure comes from the input filter.
export function trialPoints({path,input,zoom}:TrialJob){
  const filter=createStrokeInput(zoom,input.stabilization,input.midpoint,input.speed&&path[0]?.pointerType!=='pen');
  return path.flatMap(p=>{
    const {pressure,...other}=p;
    return filter(p.pointerType==='pen'?p:other);
  });
}

export function trialBase(width:number,height:number,settings:WetSettings){
  const pixels=new Uint8ClampedArray(width*height*4);
  const mixing=settings.mode==='blur'||settings.mode==='mix'||settings.mode==='smudge'||!settings.pigment;
  // Leave the right half clear to reveal pigment carried beyond the underpaint.
  for(let y=0;y<height;y++)for(let x=Math.floor(.18*width);x<width*.49;x++){
    const i=(y*width+x)*4;
    pixels[i]=mixing?221:63;pixels[i+1]=mixing?135:134;pixels[i+2]=mixing?65:191;
    pixels[i+3]=mixing?232:115;
  }
  return pixels;
}
export function trialRaster(job:TrialJob,pixels=trialBase(job.width,job.height,job.settings)){
  const {width,height,settings}=job;
  return paintWet({destination:{area:{x:0,y:0,width,height},pixels},points:trialPoints(job),
    offset:{x:0,y:0},selection:null,reference:null,alphaLocked:false,settings}).pixels;
}

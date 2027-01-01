export {RealtimeSession} from '@rt/session';
export {GpuRenderer,TileDocument} from '@rt/renderer';
export {CanonicalBuilder,Stabilizer,LatestMailbox,predict,validateRecord,validateRecordHeader,cpuReference,continuous,liveAccumulation,VERSION,TILE,STRIDE} from '@rt/model';

export {FOUNDATION,createPreset,validateFoundation,compilePreset,evaluateDynamics,referenceBrushes,captureInput,exportPresets,importPresets,PresetState,RendererRegistry,rendererRegistry,cursorState,geometryContext,correctGeometry,predictFoundation} from '@rt/foundation';

export {decodeMaskTile,layerMaskTile,layerMaskCoverage,samplePixelMask,traceMaskPath} from '@rt/layer-mask-coverage';

export {blendArtworkPixel,gradientMapTable,gradientMapIndex,mapGradientPixel,adjustmentCube,mapAdjustmentPixel} from '@rt/layer-blending';

// Use the same sensor, device response, and bounded correction as the
// canonical brush builder, without generating a second set of paint commands.
import {Stabilizer as InputFilter} from '@rt/model';
import {SplinePath} from '@rt/freehand';
export function createStrokeInput(zoom,strength,midpoint,speed){
 const path=new SplinePath(zoom,strength,0,'increase',true,true,speed?'speed':true,true);
 const filter=new InputFilter({pressureCurve:[[0,0],[1,1]],pressureSmoothing:.15,
  __foundation:{preset:{pressure:{deviceCurve:[[0,0],[.5,midpoint],[1,1]],fallback:1}}}},0,false,path);
 let last,previous,contact,before;
 return sample=>{
  const release=sample.phase==='release'&&last;
  const end=release&&path.endpoint(before,contact,sample);
  if(end&&Math.hypot(end.x-last.x,end.y-last.y)*zoom<=.01)return [];
  const q=end?{...last,x:end.x,y:end.y,t:end.t}:filter.accept(sample);
  const curve=last&&(end?path.finishSegment(previous,last,q):path.segment(previous,last,q));
  const result=[];
  if(curve?.via){
   result.push({...contact,...curve.via,pressure:last.p});
  }else if(curve){
   for(let i=1;i<curve.steps;i++){
    const f=i/curve.steps,u=1-f,bend=3*f*u*(u*curve.first+f*curve.last);
    result.push({x:last.x*u+q.x*f+curve.nx*bend,y:last.y*u+q.y*f+curve.ny*bend,
     t:last.t*u+q.t*f,pressure:last.p*u+q.p*f,tilt:last.tilt*u+q.tilt*f});
   }
  }
  result.push({...(end?contact:sample),x:q.x,y:q.y,t:q.t,pressure:q.p});
  if(!end){previous=last;last=q;before=contact;contact=sample;}
  return result;
 };
}

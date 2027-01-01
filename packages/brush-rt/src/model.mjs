import {normalize} from '@legacy/input';
import {makeDab,curve} from '@legacy/dynamics';
import {validatePreset} from '@legacy/record';
import {coverage} from '@legacy/coverage';
import {FreehandPath,SplinePath} from '@rt/freehand';
import {FOUNDATION,compilePreset,nativePreset,copyNativePreset,evaluateDynamics,foundationDabs,strandProfile,textureFactor,interpolateAngle} from '@rt/foundation';

export const VERSION='illustro-rt-2.5';
export const STRIDE=24;
export const TILE=128;

// Non-overlapping views of append-only storage. No command is reused
// across updates: renderer snapshots may still have references to it.
// Grow from a few dots to 24 KiB for long strokes or dense scatter.
class CommandBlocks {
 constructor(count=8){this.count=Math.max(1,count);this.slot=this.count;}
 next(){
  if(this.slot===this.count){
   if(this.buffer)this.count=Math.min(128,this.count*4);
   this.buffer=new ArrayBuffer(this.count*STRIDE*8);this.slot=0;
  }
  return new Float64Array(this.buffer,this.slot++*STRIDE*8,STRIDE);
 }
 copy(source){
  const command=this.next();command.set(source);return command;
 }
}
const LEGACY_SMOOTHING='local-regression-adaptive-48ms-bounded-2';
const FREEHAND_SMOOTHING='adaptive-freehand-1';
export const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
export function continuous(p){if(p.__foundation)return p.__foundation.solid;return p.tip==='round' && p.spacing<=.25 && p.aspect===1 && p.hardness===1 && p.flow===1 && !p.grain && !p.dual && !p.scatter && !p.sizeJitter && !p.opacityJitter && !p.flowJitter && !p.hueJitter && !p.exposureMs && p.mappings.every(m=>m.target==='size');}
// Weighted local linear regression evaluated at the latest real sample. Unlike a
// trailing position average it preserves constant-velocity lines without phase lag.
export class Stabilizer {
 constructor(p,fast=0,adaptive=false,path=null){this.p=p;this.fast=fast;this.adaptive=adaptive;this.path=path;this.window=[];this.last=null;this.direction=null;}
 accept(s){
  const q=normalize(s);
  if(this.path?.studio==='speed'&&(s.pointerType==='mouse'||s.pointerType==='touch')){
   // Express velocity in display pixels/ms; pressure is replayable solely
   // from stored raw events and the stroke context (no clock/storage reads).
   if(this.last){
    const dt=Math.max(1,q.t-this.last.t);
    const speed=Math.hypot(q.x-this.last.x,q.y-this.last.y)*this.path.scale/dt;
    this.virtualSpeed+=(Math.min(3,speed)-this.virtualSpeed)*(-Math.expm1(-dt/22));
   }else this.virtualSpeed=.28;
   q.p=.18+.78/(1+this.virtualSpeed*.97);
   q.valid|=1;
  }
  if(this.p.__foundation)q.p=q.valid&1?curve(this.p.__foundation.preset.pressure.deviceCurve,q.p):this.p.__foundation.preset.pressure.fallback;q.p=curve(this.p.pressureCurve,q.p);
  if(this.last&&q.t<this.last.t)throw Error('out-of-order input');
  // A change of pressure or tilt in place must not advance the position
  // smoother or make the next real motion lose its incoming direction.
  if(this.path?.refined&&this.last&&q.x===this.last.x&&q.y===this.last.y&&q.t-this.last.t<=100)
   return this.applyPressure(q,{...q,x:this.output.x,y:this.output.y});
  if(this.path)return this.applyPressure(q,this.path.position(q,this.last,s.pointerType));
  const dx=q.x-(this.last?.x??q.x),dy=q.y-(this.last?.y??q.y),len=Math.hypot(dx,dy);
  const dir=len>0?[dx/len,dy/len]:this.direction;
  const corner=!!(len>6&&dir&&this.direction&&dir[0]*this.direction[0]+dir[1]*this.direction[1]<.5);
  const period=this.last?Math.max(0,q.t-this.last.t):0;
  const speed=len/Math.max(1,period);
  const strength=clamp(this.p.stabilization+(this.p.__foundation?.preset.stabilization.speedMode==='reduce'?-1:1)*this.fast*clamp(speed/2));
  if(corner||this.adaptive&&period>90)this.window=[];
  this.window.push(q);
  // Extending the regression window as strength increases suppresses jitter
  // while still extrapolating to the current sample on a straight stroke.
  const horizon=this.adaptive?Math.max(period*2.1,24+64*strength):Math.max(24,Math.min(48,period*2.1));
  this.window=this.window.filter(a=>q.t-a.t<=horizon).slice(this.adaptive?-24:-8);
  let x=q.x,y=q.y;
  if(strength&&this.window.length>=3&&!corner){
   let w=0,wt=0,wtt=0,wx=0,wy=0,wtx=0,wty=0;
   for(const a of this.window){const t=a.t-q.t,k=Math.exp(t/(this.adaptive?14+32*strength:14));w+=k;wt+=k*t;wtt+=k*t*t;wx+=k*a.x;wy+=k*a.y;wtx+=k*t*a.x;wty+=k*t*a.y;}
   const det=w*wtt-wt*wt;
   if(det>1e-6){x=q.x+strength*((wx*wtt-wtx*wt)/det-q.x);y=q.y+strength*((wy*wtt-wty*wt)/det-q.y);}
   const d=Math.hypot(x-q.x,y-q.y),bound=this.adaptive?1+7*strength:2+4*strength;if(d>bound){x=q.x+(x-q.x)*bound/d;y=q.y+(y-q.y)*bound/d;}
  }
  if(len>.05)this.direction=dir;
  return this.applyPressure(q,{...q,x,y});
 }
 applyPressure(q,position){
  // Opt-in brush response is recorded in the stroke context for replay.
  const prev=this.output,dt=this.last?Math.max(0,q.t-this.last.t):0;
  let alpha=this.p.pressureSmoothing?1-Math.exp(-dt/(2+this.p.pressureSmoothing*10)):1;
  if(this.path?.studio&&prev&&this.p.pressureSmoothing&&(q.valid&1)){
    // Dampen small quantization changes. Follow larger changes immediately,
    // including samples coalesced under one timestamp on some digitizers.
    const delta=Math.abs(q.p-prev.p),response=clamp((delta-.025)/.28);
    const time=(2+this.p.pressureSmoothing*10)*(1.65-1.13*response);
    alpha=-Math.expm1(-Math.max(1,dt)/time);
  }
  const out={...position,p:prev?prev.p+(q.p-prev.p)*alpha:q.p};
  this.last=q;this.output=out;return out;
 }
}
export function predict(points,now,browser=[]){
 const b=points.at(-1),a=points.at(-2),c=points.at(-3);if(!a||!b||now-b.t>30)return null;
 const dt=b.t-a.t;if(dt<=0||dt>40)return null;
 const vx=(b.x-a.x)/dt,vy=(b.y-a.y)/dt,v=Math.hypot(vx,vy);if(v<.05)return null;
 if(c){const ux=a.x-c.x,uy=a.y-c.y;if(ux*vx+uy*vy<.7*Math.hypot(ux,uy)*v)return null;}
 let p=browser.find(p=>p.t>b.t&&p.t-b.t<=12);
 const h=clamp(now-b.t+6,0,12);if(!p)p={...b,x:b.x+vx*h,y:b.y+vy*h,t:b.t+h};
 const dx=p.x-b.x,dy=p.y-b.y,d=Math.hypot(dx,dy),limit=Math.min(16,v*12);
 if(dx*vx+dy*vy<=0)return null;
 return {...b,x:b.x+dx*Math.min(1,limit/Math.max(d,.001)),y:b.y+dy*Math.min(1,limit/Math.max(d,.001)),t:p.t,predicted:true};
}
export function taper(p,d,total,finished){let f=1;if(p.taperStart)f=Math.min(f,clamp(d/p.taperStart,p.taperMinimum));if(finished&&p.taperEnd)f=Math.min(f,clamp((total-d)/p.taperEnd,p.taperMinimum));return f;}
export function limitFoundationDiameter(p,desired,lastRadius,travel){const slope=p.__foundation?.preset.pressure.sizeSlope??0;if(!slope||!Number.isFinite(lastRadius))return desired;const previous=lastRadius*2,maxDelta=slope*Math.max(.25,travel);return clamp(desired,Math.max(.01,previous-maxDelta),previous+maxDelta);}
function forceFadeConfig(p){
 const f=p.__foundation?.preset.forceFade;
 if(!f?.enabled)return null;
 // A short lash should keep a visible body even at maximum taper lengths.
 return p.__foundation.context.studioInput?{...f,body:p.__foundation.preset.size}:f;
}
// Force Fade starts from the user's percentage-like intended distance and only
// soft-limits that distance when it becomes very large. This keeps short and
// medium strokes close to the requested reach while preventing extreme lines
// from tapering over an unbounded distance. Stronger settings are allowed a
// longer maximum reach than subtle settings.
const forceFadeReach=level=>500+700*clamp(level);
const softFadeDistance=(raw,level)=>{const cap=forceFadeReach(level);return cap*Math.tanh(raw/cap);};
export function forceFadeLengths(f,total){if(!(total>0))return {start:0,end:0};let start=softFadeDistance(total*f.start,f.start),end=softFadeDistance(total*f.end,f.end),sum=start+end;const span=f.body?total*(1-.36*clamp(1-total/(8*f.body))):total;if(sum>span&&sum>0){const k=span/sum;start*=k;end*=k;}return {start,end};}
export function forceFadePreviewCommands(commands,p){if(!forceFadeConfig(p))return null;if(p.__foundation?.strandSweep)return commands;const base=Math.max(.01,p.__foundation?.preset.size??p.size);return commands.map(source=>{const c=source.slice();c[2]=base;c[18]=base/2;c[23]=base/2;return c;});}
// A force-fade width depends only on distance and the final length. Its
// constant part may be less than full size with a custom pressure curve.
// Keep the same floating point operations at the ends and at curve knots.
function fadeScale(f,total,{start,end}=forceFadeLengths(f,total)){
 const map=t=>f.minimum+(1-f.minimum)*curve(f.curve,t),full=map(1);
 return d=>{
  let scale=1;
  if(start>0)scale=Math.min(scale,d>=start?full:map(Math.sqrt(clamp(d/start))));
  if(end>0)scale=Math.min(scale,total-d>=end?full:map(Math.pow(clamp((total-d)/end),.4)));
  return scale;
 };
}
function fadeWidth(base,f,total,lengths){
 const scale=fadeScale(f,total,lengths);
 return d=>Math.max(.01,base*scale(d));
}
function finalizeForceFade(commands,p,total,forRecord=false){
 const f=commands.length>1?forceFadeConfig(p):null;
 if(!f||!(total>.5))return commands.map(forRecord?recordCommand:c=>c.slice());
 const base=Math.max(.01,p.__foundation?.preset.size??p.size),out=[];
 const width=fadeWidth(base,f,total,forceFadeLengths(f,total));
 let previous=null;
 for(const source of commands){
  const c=forRecord?recordCommand(source):source.slice(),desired=width(c[21]);
  c[18]=(previous??desired)/2;c[2]=desired;c[23]=desired/2;previous=desired;out.push(c);
 }
 return out;
}
// Reconstruct only new, explicitly versioned forced solid strokes. Existing
// records keep the old command-for-sample evaluator through their context.
// Evaluate the same accepted length law/curve on geometry rather than relying
// on the device to have delivered samples at the taper's important positions.
export function adaptiveForceFade(commands,p,total,forRecord=false){
 const f=forceFadeConfig(p);
 if(!f||commands.length<2||!(total>.5)||commands.some(c=>c[19]!==1))return finalizeForceFade(commands,p,total,forRecord);
 return sampleForceFade(commands,p,total,f,forceFadeLengths(f,total),null,forRecord);
}
function sampleForceFade(commands,p,total,f,lengths,anchor,forRecord=false){
 const base=Math.max(.01,p.__foundation.preset.size),width=fadeWidth(base,f,total,lengths),knots=new Set([0,total,lengths.start,total-lengths.end]);
 for(const [x]of f.curve){if(lengths.start)knots.add(lengths.start*x*x);if(lengths.end)knots.add(total-lengths.end*Math.pow(x,2.5));}
 const breaks=[...knots].filter(d=>d>=0&&d<=total).sort((a,b)=>a-b),out=[],error=Math.min(.2,base*.002);
 const blocks=!forRecord&&commands[0] instanceof Float64Array?new CommandBlocks(Math.min(128,commands.length)):null;
 let source,distance,start;
 function append(d,diameter){
  if(out.length>=2000000)throw Error('force fade command limit');
  // A journal already needs a plain numeric array per command. Write
  // straight into that array instead of allocating one temporary buffer
  // per subdivision, followed by a second full-stroke conversion.
  const c=forRecord?recordCommand(source):blocks?blocks.copy(source):source.slice();
  const prev=out.at(-1)??anchor,at=distance>0?clamp((d-start)/distance):1;
  c[0]=source[16]+(source[0]-source[16])*at;c[1]=source[17]+(source[1]-source[17])*at;c[2]=diameter;c[13]=out.length;
  c[16]=prev?.[0]??c[0];c[17]=prev?.[1]??c[1];c[18]=(prev?.[2]??c[2])/2;c[21]=d;c[22]=prev?.[21]??d;c[23]=c[2]/2;out.push(c);
 }
 function split(a,b,wa,wb,depth=0){
  // Without overlap of the active ends all three error samples on the
  // plateau are identical. Keep the original distances for every split.
  if(b-a>.125&&depth<12&&(a<lengths.start||total-b<lengths.end)){
   for(let i=1;i<=3;i++){
    const t=i*.25;
    if(Math.abs(width(a+(b-a)*t)-(wa+(wb-wa)*t))>error){
     const mid=(a+b)/2,wm=width(mid);
     split(a,mid,wa,wm,depth+1);split(mid,b,wm,wb,depth+1);return;
    }
   }
  }
  append(b,wb);
 }
 // Walk the sorted knots once. A reconstructed start can differ by a
 // rounding unit from its predecessor, so retain strict open intervals.
 let next=0,previousEnd,previousWidth;
 for(source of commands){
  const end=source[21];
  distance=Math.hypot(source[0]-source[16],source[1]-source[17]);start=end-distance;
  if(!distance){append(end,width(end));continue;}
  while(next>0&&breaks[next-1]>start)next--;
  while(next<breaks.length&&breaks[next]<=start)next++;
  let a=start,wa=a===previousEnd?previousWidth:width(a);
  while(next<breaks.length&&breaks[next]<end){
   const b=breaks[next++],wb=width(b);split(a,b,wa,wb);
   a=b;wa=wb;
  }
  previousEnd=end;previousWidth=width(end);
  split(a,end,wa,previousWidth);
 }
 return out;
}
// A live forced line has no known final length. Evaluate it as if
// released here. Only a bounded tip can be redrawn on every sample.
// Long strokes move older segments into an append-only preview prefix;
// neither that approximation nor predictions enter the saved record.
export function liveForceFade(builder,preview){
 const {commands,p,distance:total}=builder,f=forceFadeConfig(p);
 const base=p.__foundation.preset.size,stable=preview.stable;
 const count=commands.length;
 if(!count)return [];
 let first=count,cost=0;
 while(first>preview.cursor&&count-first<72){
  const c=commands[first-1],pad=base+8;
  const area=(Math.abs(c[0]-c[16])+pad)*(Math.abs(c[1]-c[17])+pad);
  if(first<count&&cost+area>30000)break;
  cost+=area;first--;
 }
 if(!first||count<=2)return adaptiveForceFade(commands,p,total);
 const lengths=forceFadeLengths(f,total);
 // Scale the exit to fit the mutable section. Never freeze the narrow
 // end of the moving taper into the middle of the stroke.
 const edge=commands[first-1][21];
 lengths.end=Math.min(lengths.end,Math.max(0,total-edge));
 const width=fadeWidth(base,f,total,lengths);
 const segment=(source,prev,blocks)=>{
  const c=blocks.copy(source);
  c[2]=width(c[21]);c[18]=(prev?.[2]??c[2])/2;c[23]=c[2]/2;
  return c;
 };
 for(;preview.cursor<first;preview.cursor++)
  stable.push(segment(commands[preview.cursor],stable.at(-1),preview.blocks??=new CommandBlocks()));
 // A sparse input can cross the whole exit taper in one move.
 // Use the curve knots in that case and keep dense updates linear.
 if((total-edge)>8*(count-first))
  return sampleForceFade(commands.slice(first),p,total,f,lengths,stable.at(-1));
 const tail=[],blocks=new CommandBlocks(count-first);
 for(let i=first;i<count;i++)tail.push(segment(commands[i],tail.at(-1)??stable.at(-1),blocks));
 return tail;
}
// Every group contains one cross section of the brush. A release narrows
// the entire bundle and each strand. Link to the same strand of the prior
// group, including across the published/live cut, never to its neighbour.
function finishStrands(commands,start,p,total,totalTime,forRecord=false){
 const n=p.__foundation.preset.studio.strands??7,force=forceFadeConfig(p);
 const scaleAt=force&&fadeScale(force,total);
 const e=releaseEnvelope(p),out=[];
 const blocks=forRecord?null:new CommandBlocks(Math.min(128,commands.length-start));
 const span=e?.unit==='distance'?total:totalTime-(commands[0]?.[20]??0);
 const end=e&&span>0?{...e,length:Math.min(e.length,span*.56)}:null;
 for(let i=start;i<commands.length;i+=n){
  const a=commands[i],b=commands[i+n-1],x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
  const scale=scaleAt?scaleAt(a[21]):end?releaseScale(end,a,total,totalTime):1;
  const opacityScale=Math.sqrt(scale);
  for(let k=0;k<n;k++){
   const c=forRecord?recordCommand(commands[i+k]):blocks.copy(commands[i+k]),previous=i===start?commands[i+k-n]:out[out.length-n];
   if(scale!==1){c[0]=x+(c[0]-x)*scale;c[1]=y+(c[1]-y)*scale;}
   c[2]*=scale;c[5]*=opacityScale;c[23]=c[2]/2;
   c[16]=previous?.[0]??c[0];c[17]=previous?.[1]??c[1];c[18]=(previous?.[2]??c[2])/2;
   out.push(c);
  }
 }
 return out;
}
// Journal entries must be independent plain arrays. A direct indexed copy
// avoids a typed-array clone followed by an iterator for every command.
function recordCommand(c){
 // A literal also keeps the array densely packed when the worker passes
 // the record to the editor by structured clone.
 if(c.length!==24)return Array.from(c);
 return [c[0],c[1],c[2],c[3],c[4],c[5],c[6],c[7],
         c[8],c[9],c[10],c[11],c[12],c[13],c[14],c[15],
         c[16],c[17],c[18],c[19],c[20],c[21],c[22],c[23]];
}
function finalizeFoundationRecord(commands,p,totalDistance,totalTime,context={}){
 if(forceFadeConfig(p)){
  return context.forceFadeGeometry==='adaptive-v1'?adaptiveForceFade(commands,p,totalDistance,true):finalizeForceFade(commands,p,totalDistance,true);
 }
 if(releaseEnvelope(p))return finalizeFoundationCommands(commands,0,p,totalDistance,totalTime,true);
 // compilePreset uses foundation envelopes. Legacy taper distances are
 // normally zero but provider presets may still set them.
 if(!p.taperStart&&!p.taperEnd)return commands.map(recordCommand);
 return commands.map(c=>{const a=recordCommand(c);a[2]*=taper(p,a[21],totalDistance,true);a[18]*=taper(p,a[22],totalDistance,true);return a;});
}
function releaseEnvelope(p){const e=p.__foundation?.preset.taper.size.end;return e?.mode==='release'?e:null;}
function releasePosition(e,c,totalDistance,totalTime){return e.unit==='time'?Math.max(0,totalTime-c[20]):Math.max(0,totalDistance-c[21]);}
function releaseScale(e,c,totalDistance,totalTime){const v=e.length?releasePosition(e,c,totalDistance,totalTime)/e.length:1;return e.minimum+(1-e.minimum)*curve(e.curve,clamp(v));}
function releaseReady(e,c,totalDistance,totalTime){if(!e)return true;return releasePosition(e,c,totalDistance,totalTime)>=e.length;}
function finalizeFoundationCommands(commands,start,p,totalDistance,totalTime,forRecord=false){
 const refined=['freehand-v2','freehand-v3','freehand-v4'].includes(p.__foundation.context.stabilizationGeometry);
 const dot=totalDistance===0&&refined&&p.__foundation.solid;
 const release=!dot&&commands.length>1?releaseEnvelope(p):null,out=[];
 const blocks=forRecord?null:new CommandBlocks(Math.min(128,commands.length-start));
 const e=release?.sampling==='adaptive'?{...release,length:Math.min(release.length,totalDistance*.56)}:release;
 let previous=start>0?commands[start-1][2]:null;
 for(let i=start;i<commands.length;i++){
  const c=forRecord?recordCommand(commands[i]):blocks.copy(commands[i]);
  // Preserve published radii exactly. Reapplying the size slope with
  // cumulative distances can round differently from the original chords.
  if(e&&!(refined&&releaseReady(release,c,totalDistance,totalTime))){
   let desired=c[2]*releaseScale(e,c,totalDistance,totalTime);
   if(previous!==null){
    const travel=Math.max(0,c[21]-commands[i-1][21]);
    desired=limitFoundationDiameter(p,desired,previous/2,travel);c[18]=previous/2;
   }else c[18]=desired/2;
   c[2]=desired;
  }else if(!e){
   c[2]*=taper(p,c[21],totalDistance,true);c[18]*=taper(p,c[22],totalDistance,true);
  }
  previous=c[2];out.push(c);
 }
 return out;
}
export class CanonicalBuilder {
 constructor(p,seed=[0x12345678,0x9abcdef0],fast=0,context={}){
  const preset=p.format==='illustro-brush-preset'?p:null;
  this.context=structuredClone(context);
  if(preset&&context.studioInput!==undefined&&typeof context.studioInput!=='boolean'&&context.studioInput!=='speed')throw Error('invalid studio input');
  if(preset){p=compilePreset(preset,context);fast=p.__foundation.preset.stabilization.fast;}else validatePreset(p);
  this.foundation=preset?copyNativePreset(preset):null;
  if(!Number.isFinite(fast)||fast<0||fast>1)throw Error('invalid fast stabilization');
  if(!Array.isArray(seed)||seed.length!==2||seed.some(x=>!Number.isInteger(x)||x<0||x>0xffffffff))throw Error('invalid seed');
  // Native compilation has already detached the settings, resources and
  // generated mask atlas. Keep an independent snapshot for the journal's
  // original preset, and preserve isolation for external render providers.
  this.p=this.foundation&&nativePreset(this.foundation)?p:structuredClone(p);this.seed=[...seed];this.fast=fast;
  const Path=['freehand-v3','freehand-v4'].includes(context.stabilizationGeometry)?SplinePath:FreehandPath;
  this.path=this.foundation&&context.freehandStabilizationScale!==undefined
    ?new Path(context.freehandStabilizationScale,p.stabilization,fast,p.__foundation.preset.stabilization.speedMode,context.strongFreehand,context.distanceCorrection,context.studioInput,Path===SplinePath||context.stabilizationGeometry==='freehand-v2'):null;
  if(this.path && context.stabilizationGeometry==='freehand-v3')this.path.smoothDense=false;
  this.filter=new Stabilizer(p,fast,!!this.foundation&&context.stabilizationGeometry==='adaptive-v2',this.path);
  this.raw=[];this.geometry=[];this.commands=[];this.distance=0;this.index=0;this.carry=0;this.finished=false;this.published=0;
  this.strands=p.__foundation?.strandSweep?strandProfile(p,this.seed):null;
  this.adaptiveRelease=releaseEnvelope(p)?.sampling==='adaptive'&&!forceFadeConfig(p);
  this.solid=continuous(p);this.sweep=!!p.__foundation?.coverageUnion&&!this.strands;
  // Sweeps may discard up to 63 consecutive commands during merging.
  // A surviving command should not retain a whole block of discarded ones.
  if(this.foundation&&!this.sweep&&!this.strands)this.blocks=new CommandBlocks();
 }
 accept(s){
  if(this.finished)throw Error('closed');
  if(s.predicted||s.origin==='predicted')throw Error('prediction cannot be canonical');
  if(this.raw.length>=500000)throw Error('input limit');
  const q=this.filter.accept(s),a=this.geometry.at(-1);
  const length=a?Math.hypot(q.x-a.x,q.y-a.y):0;
  if(this.foundation){
   q.pointerType=s.pointerType??'unknown';q.origin=s.origin??'raw';
   q.velocity=a?length/Math.max(.001,(q.t-a.t)/1000):0;
   q.direction=length>0?Math.atan2(q.y-a.y,q.x-a.x):(a?.direction??0);
   q.distance=this.distance+length;q.elapsed=q.t-(this.start??q.t);
  }
  this.raw.push({...s});
  const earlier=this.geometry.at(-2);
  this.geometry.push(q);
  if(!a){this.start=q.t;this.nextExposure=q.t+this.p.exposureMs;this.emit(q,null,0,0);return;}
  const curve=this.path?.segment(earlier,a,q,length);
  this.emitPath(a,q,length,curve);
 }

 emitPath(a,q,length,curve){
  if(curve?.via){
   // Finish the incoming arm at the vertex before turning. The pressure
   // belongs to the previous contact, even when its position was delayed.
   const vertex={...a,...curve.via};
   this.emitSegment(a,vertex);
   this.emitSegment(vertex,q);
   q.distance=this.distance;
  }else if(curve){
   let previous=a;
   for(let step=1;step<curve.steps;step++){
    const f=step/curve.steps,remaining=1-f;
    const lateral=3*f*remaining*(remaining*curve.first+f*curve.last);
    const point=this.interpolate(a,q,f);
    point.x+=curve.nx*lateral;point.y+=curve.ny*lateral;
    this.emitSegment(previous,point);
    previous=point;
   }
   this.emitSegment(previous,q);
   q.distance=this.distance;
  }else this.emitSegment(a,q,length);
 }

 interpolate(a,q,f){
  return {...q,x:a.x+(q.x-a.x)*f,y:a.y+(q.y-a.y)*f,p:a.p+(q.p-a.p)*f,t:a.t+(q.t-a.t)*f,tilt:a.tilt+(q.tilt-a.tilt)*f,azimuth:this.foundation?interpolateAngle(a.azimuth,q.azimuth,f):a.azimuth+(q.azimuth-a.azimuth)*f,twist:this.foundation?interpolateAngle(a.twist,q.twist,f):a.twist+(q.twist-a.twist)*f};
 }

 emitSegment(a,q,len=Math.hypot(q.x-a.x,q.y-a.y)){
 const speed=len/Math.max(.001,(q.t-a.t)/1000),dir=Math.atan2(q.y-a.y,q.x-a.x);
 if(this.strands){
  // Long coalesced moves need intermediate controls for taper and weave,
  // but never a stamp at each subpixel of travel.
  const steps=Math.max(1,Math.ceil(len/8)),start=this.distance;
  if(!len&&a.p===q.p)return;
  for(let i=1;i<=steps;i++){
   this.distance=start+len*(i/steps);
   this.emitStrands(i===steps?q:this.interpolate(a,q,i/steps),speed,dir);
  }
  return;
 }
 if(this.solid||this.sweep){
  const segmentOrigin=a;
  const shortStart=this.path?.refined&&this.solid&&!this.distance&&len>.5&&this.adaptiveRelease;
  if(this.adaptiveRelease&&(len>3||shortStart)){
   // A sparse move can span both tapers. Keep the body full-width by
   // evaluating only a handful of controls near the two affected ends.
   const {start,end}=this.p.__foundation.preset.taper.size;
   const segmentStart=a,origin=this.distance,entry=start.mode==='ramp'?start.length-origin:0;
   const cuts=[];
   if(entry>0&&entry<len)cuts.push(entry);
   if(shortStart&&end.length&&len<=end.length*.5)cuts.push(len*.44);
   if(end.length>0&&len>end.length*.5){
    if(end.length<len)cuts.push(len-end.length);
    cuts.push(len-Math.min(len,end.length)*.5);
   }
   let previous=0;
   for(const step of cuts.sort((x,y)=>x-y)){
    if(step-previous<.1||len-step<.1)continue;
    const point=this.interpolate(segmentStart,q,step/len);
    this.distance=origin+step;this.emit(point,a,speed,dir);a=point;previous=step;
   }
   this.distance=origin+len;
  }else this.distance+=len;
  this.emit(q,a,speed,dir,a===segmentOrigin?len:undefined);return;
 }
 const startDistance=this.geometryDistance??0,dt=q.t-a.t;let traveled=0;
 // Distance and elapsed-time deposits are ordered by two actual input timestamps.
 // Derived time deposits are deterministic commands, never predicted input.
 while(true){const step=Math.max(.25,this.spacing??this.p.size*this.p.spacing),needed=Math.max(0,step-this.carry),spatial=len>0?(traveled+needed)/len:Infinity,temporal=this.p.exposureMs>0&&dt>0?(this.nextExposure-a.t)/dt:Infinity,f=Math.min(spatial,temporal);if(!Number.isFinite(f)||f>1)break;this.distance=startDistance+len*f;const sample=this.interpolate(a,q,f);if(temporal<spatial&&len===0){sample.p=a.p;sample.tilt=a.tilt;sample.azimuth=a.azimuth;sample.twist=a.twist;}this.emit(sample,null,speed,dir);if(spatial<=temporal){traveled+=needed;this.carry=0;}else this.nextExposure+=this.p.exposureMs;}
 this.carry+=len-traveled;this.distance=this.geometryDistance=startDistance+len;
 if(len===0&&q.p!==a.p&&this.commands.at(-1)?.[20]!==q.t)this.emit(q,null,0,dir);
 }

 emitStrands(q,speed,dir){
  const n=this.strands.length,count=this.commands.length;
  if(count+n>2000000)throw Error('command limit');
  const travel=this.distance-(this.lastDistance??0);
  if(travel>0){
   if(this.strandAngle===undefined){
    // Until the first movement the dot has no direction. Reorient that
    // provisional contact before letting it enter the immutable prefix.
    this.strandAngle=dir;
    const first=this.geometry[0],nx=-Math.sin(dir),ny=Math.cos(dir);
    for(const c of this.commands){
     const d=c[1]-first.y;
     c[0]=c[16]=first.x+nx*d;c[1]=c[17]=first.y+ny*d;
     c[22]=dir;
    }
   }else{
    // The brush axis is unoriented: a reversal should not swap all hairs.
    const turn=dir-this.strandAngle;
    const delta=Math.atan2(Math.sin(2*turn),Math.cos(2*turn))/2;
    this.strandAngle+=delta*(-Math.expm1(-travel/Math.max(1,this.p.size*.16)));
   }
  }
  const angle=this.strandAngle??0;
  const {dabs}=foundationDabs(q,this.p,this.index,this.seed,this.distance,speed,angle,q.t-this.start,this.strands,STRIDE);
  for(let k=0;k<n;k++){
   const c=dabs[k],prev=this.commands[count+k-n];
   c[16]=prev?.[0]??c[0];c[17]=prev?.[1]??c[1];c[18]=(prev?.[2]??c[2])/2;
   c[19]=2;c[20]=q.t;c[21]=this.distance;c[22]=angle;c[23]=c[2]/2;
   this.commands.push(c);
  }
  this.index+=n;this.lastDistance=this.distance;
 }
 // CPU previews consume the same stable prefix and revisable tip as
 // RealtimeSession. The canonical journal remains owned by this builder.
 previewTiles(width,height,finalized){
  const cache=this.previewCache??=new CpuPreviewTiles(this.p,width,height);
  const stable=finalized??this.ready();
  const tail=finalized?[]:wrapCommands(this.pendingTail()??this.commands.slice(this.published),this.context.wrapDimensions);
  return cache.update(forceFadePreviewCommands(stable,this.p)??stable,forceFadePreviewCommands(tail,this.p)??tail);
 }
 pendingTail(){
  const endTime=this.commands.at(-1)?.[20]??0;
  if(this.strands)return finishStrands(this.commands,this.published,this.p,this.distance,endTime);
  if(this.adaptiveRelease)return finalizeFoundationCommands(this.commands,this.published,this.p,this.distance,endTime);
  return null;
 }
 emit(q,a,speed,dir,travel){
  if(this.strands)return this.emitStrands(q,speed,dir);
  if(this.commands.length>=2000000)throw Error('command limit');
  const generated=this.foundation
   ?foundationDabs(q,this.p,this.index,this.seed,this.distance,speed,dir,q.t-this.start,undefined,STRIDE,this.blocks)
   :{dabs:[makeDab(q,this.p,this.index,this.seed,this.distance,speed,dir,q.t-this.start)]};
  for(const dab of generated.dabs){
   if(this.foundation&&this.solid&&a)
    dab[2]=limitFoundationDiameter(this.p,dab[2],this.lastRadius,travel??Math.hypot(q.x-a.x,q.y-a.y));
   this.index++;
   const c=this.foundation?dab:new Float64Array(STRIDE);
   if(!this.foundation)c.set(dab);
   c[16]=a?.x??q.x;c[17]=a?.y??q.y;
   c[18]=a?(q.x===a.x&&q.y===a.y&&!this.compatLegacyRadius?Math.max(this.lastRadius,dab[2]/2):this.lastRadius):dab[2]/2;
   c[19]=this.solid?1:this.sweep?2:0;c[20]=q.t;c[21]=this.distance;
   c[22]=a?this.lastDistance:this.distance;c[23]=dab[2]/2;
   this.lastRadius=dab[2]/2;this.lastDistance=this.distance;this.spacing=generated.spacing??dab[2]*dab[14];
   if(this.foundation&&!this.solid)c[22]=dir;
   if(this.sweep)this.appendSweep(c,q);else this.commands.push(c);
  }
 }
 appendSweep(c,q){
  // Only the centreline is needed for the merge test. Keep the last 64
  // positions in one reusable window, separate from published commands.
  const xy=this.sweepWindow??=new Float64Array(128),used=this.sweepUsed??0;
  const old=this.commands.at(-1),t=this.p.__foundation.texture;
  let merge=old&&(this.filter.adaptive||this.commands.length-1>=this.published)&&used<xy.length&&
   t.space==='paper'&&t.sizeMode==='absolute'&&!t.followDirection&&c[2]===old[2]&&
   c[3]===old[3]&&c[5]===old[5]&&c[6]===old[6]&&c[7]===old[7]&&c[8]===old[8]&&
   c[9]===old[9]&&c[10]===old[10]&&c[18]===old[18]&&old[18]===old[2]/2;
  if(merge){
   const dx=q.x-old[16],dy=q.y-old[17],den=Math.max(1e-9,dx*dx+dy*dy);
   for(let i=0;i<used;i+=2){
    const x=xy[i]-old[16],y=xy[i+1]-old[17],f=clamp((x*dx+y*dy)/den);
    if(Math.hypot(x-dx*f,y-dy*f)>.05){merge=false;break;}
   }
  }
  if(merge){
   c[16]=old[16];c[17]=old[17];c[18]=old[18];this.commands[this.commands.length-1]=c;
   xy[used]=q.x;xy[used+1]=q.y;this.sweepUsed=used+2;
  }else{
   this.commands.push(c);xy[0]=c[16];xy[1]=c[17];xy[2]=q.x;xy[3]=q.y;this.sweepUsed=4;
  }
 }
 ready(finish=false,cursorOnly=false,borrow=false){
  if(this.strands){
   if(finish){const final=this.pendingTail();this.published=this.commands.length;return wrapCommands(final,this.context.wrapDimensions);}
   if(!this.distance)return [];
  }
  let n=this.published,limit=this.commands.length-(this.sweep&&!finish?1:0),endTime=this.commands.at(-1)?.[20]??0,e=this.foundation?releaseEnvelope(this.p):null;while(n<limit&&(finish||(e?releaseReady(e,this.commands[n],this.distance,endTime):this.commands[n][21]<=this.distance-this.p.taperEnd)))n++;
  // liveForceFade owns its own stable geometry. Keep sweep publication
  // boundaries identical without cloning commands that would be ignored.
  if(cursorOnly&&!finish){this.published=n;return [];}
  // The session only reads published geometry. Hand it references to the
  // immutable prefix, keeping separate copies for public callers and any
  // command that still needs tapering or release processing.
  if(borrow&&!finish&&!this.p.taperStart&&!this.p.taperEnd){
   const start=this.published;this.published=n;
   return wrapCommands(this.commands.slice(start,n),this.context.wrapDimensions);
  }
  if(this.foundation&&finish&&e){const out=finalizeFoundationCommands(this.commands,this.published,this.p,this.distance,endTime);this.published=n;return wrapCommands(out,this.context.wrapDimensions);}const out=[];for(;this.published<n;this.published++){const c=this.commands[this.published].slice();c[2]*=taper(this.p,c[21],this.distance,finish);c[18]*=taper(this.p,c[22],this.distance,finish);out.push(c);}return wrapCommands(out,this.context.wrapDimensions);}
 release(s){normalize(s);if(s.predicted||s.origin==='predicted')throw Error('prediction cannot be canonical');if(s.t<(this.raw.at(-1)?.t??0))throw Error('out-of-order release');this.releaseInput={...s,phase:'release'};}
 finishFreehand(){
  const previous=this.geometry.at(-1);
  if(!previous)return;
  const end=this.path.endpoint(this.raw.at(-2),this.raw.at(-1),this.releaseInput);
  const dx=end.x-previous.x,dy=end.y-previous.y,travel=Math.hypot(dx,dy);
  if(travel*this.path.scale>.01){
   // Only the terminal segment is new. Do not modify published samples,
   // or let pressure=0 on pointerup collapse the tip a second time.
   const q={...previous,x:end.x,y:end.y,t:end.t,distance:this.distance+travel,elapsed:end.t-this.start,
    velocity:travel*1000/Math.max(1,end.t-previous.t),direction:Math.atan2(dy,dx)};
   const curve=this.path.finishSegment?.(this.geometry.at(-2),previous,q,travel);
   this.geometry.push(q);
   this.emitPath(previous,q,travel,curve);
  }
  const taper=this.p.__foundation.preset.taper.size;
  const tapSpan=Math.min(1.5,taper.start.length,taper.end.length);
  if(this.distance<tapSpan&&this.solid&&this.adaptiveRelease&&!this.published&&taper.start.mode==='ramp'){
   // An isolated tap has no length for either ramp. Use the actual calibrated
   // pressure, including pressure-only samples, as on the brush cursor.
   for(let i=0;i<this.commands.length&&this.commands[i][21]===0;i++){
    const c=this.commands[i],q=this.geometry[i];
    const width=evaluateDynamics(q,this.p,i,this.seed,0,0,0,q.elapsed,false).size;
    c[2]+=(width-c[2])*(1-this.distance/tapSpan);
    c[18]=c[23]=c[2]/2;
   }
  }
 }
 finish(){
  if(this.finished)throw Error('closed');
  if(this.path?.refined)this.finishFreehand();
  else if(this.filter.adaptive&&(this.solid||this.sweep||this.strands)&&this.p.stabilization>0&&this.geometry.length>1){
   const previous=this.geometry.at(-1),raw=this.raw.at(-1),release=this.releaseInput;
   const end=release&&Math.hypot(release.x-raw.x,release.y-raw.y)<=16?release:raw;
   const travel=Math.hypot(end.x-previous.x,end.y-previous.y);
   if(travel>.05){
    const q={...previous,x:end.x,y:end.y,t:end.t,distance:this.distance+travel,elapsed:end.t-this.start};
    this.geometry.push(q);
    if(this.strands||this.adaptiveRelease)this.emitSegment(previous,q);
    else {this.distance+=travel;this.emit(q,previous,Math.min(20000,travel*1000/Math.max(1,end.t-previous.t)),Math.atan2(q.y-previous.y,q.x-previous.x));}
   }
  }
  this.finished=true;return this.ready(true);
 }
 record(finishedBundle){if(!this.finished)throw Error('not finalized');const endTime=this.commands.at(-1)?.[20]??0,finalCommands=finishedBundle?finishedBundle.map(recordCommand):this.strands?finishStrands(this.commands,0,this.p,this.distance,endTime,true):this.foundation?finalizeFoundationRecord(this.commands,this.p,this.distance,endTime,this.context):this.commands.map(c=>{const a=recordCommand(c);a[2]*=taper(this.p,a[21],this.distance,true);a[18]*=taper(this.p,a[22],this.distance,true);return a;});return {...(this.foundation?{foundation:this.foundation,context:this.context,...(this.releaseInput?{releaseInput:this.releaseInput}:{})}:{}),version:this.foundation?3:2,engine:this.replayEngine??(this.foundation?FOUNDATION:VERSION),smoothing:this.path?FREEHAND_SMOOTHING:LEGACY_SMOOTHING,fast:this.fast,random:'philox4x32-10',seed:this.seed,preset:this.p,raw:this.raw,geometry:this.geometry,commands:finishedBundle?finalCommands:wrapCommands(finalCommands,this.context.wrapDimensions)};}
}
export function commandBounds(c){const solid=c[19]>0,r=Math.max(c[2]/2,c[18])*(solid?1:Math.SQRT2)+2,ax=solid?c[16]:c[0],ay=solid?c[17]:c[1];return {x0:Math.min(c[0],ax)-r,y0:Math.min(c[1],ay)-r,x1:Math.max(c[0],ax)+r,y1:Math.max(c[1],ay)+r};}
// Fold each finalized command into the base tile. The copies remain part of
// the same stroke, so saturated paint and erasing share one coverage buffer.
export function wrapCommands(commands,dimensions){
 if(!dimensions)return commands;
 const [width,height]=dimensions,result=[];
 for(const command of commands){
  const {x0,y0,x1,y1}=commandBounds(command);
  const left=Math.floor(-x1/width)+1,right=Math.ceil((width-x0)/width)-1;
  const top=Math.floor(-y1/height)+1,bottom=Math.ceil((height-y0)/height)-1;
  if((right-left+1)*(bottom-top+1)>65536)throw Error('繰り返し範囲が広すぎます。筆を小さくするか、短い線に分けてください。');
  for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
   if(!x&&!y){result.push(command);continue;}
   const cell=command.slice(),dx=x*width,dy=y*height;
   cell[0]+=dx;cell[1]+=dy;cell[16]+=dx;cell[17]+=dy;
   result.push(cell);
  }
 }
 return result;
}
export function keysFor(c,width,height){const b=commandBounds(c),out=[];for(let y=Math.max(0,Math.floor(b.y0/TILE));y<=Math.min(Math.ceil(height/TILE)-1,Math.floor(b.y1/TILE));y++)for(let x=Math.max(0,Math.floor(b.x0/TILE));x<=Math.min(Math.ceil(width/TILE)-1,Math.floor(b.x1/TILE));x++)out.push(x+','+y);return out;}
export function capsuleCoverage(c,x,y){const ax=c[16],ay=c[17],dx=c[0]-ax,dy=c[1]-ay;const t=clamp(((x-ax)*dx+(y-ay)*dy)/Math.max(.000001,dx*dx+dy*dy));const r=c[18]+(c[2]/2-c[18])*t;return clamp(r+.5-Math.hypot(x-ax-dx*t,y-ay-dy*t));}
export function referenceCoverage(c,x,y,p,engine=VERSION){if(p.__foundation?.material){const q=Array.from(c);q[7]=0;return referenceCoverage(q,x,y,{...p,__foundation:undefined},engine)*textureFactor(c,x,y,p);}const ellipse=p.tip==='ellipse'&&p.hardness===1&&!p.dual,star=p.tip==='star'&&p.hardness===1&&!p.dual&&engine!=='illustro-rt-2.4';if(!ellipse&&!star)return coverage(c,0,x,y,p);const cs=Math.cos(c[4]),sn=Math.sin(c[4]),dx=x-c[0],dy=y-c[1],rx=c[2]/2,ry=rx*c[3],lx=dx*cs+dy*sn,ly=-dx*sn+dy*cs;let v;if(star){if(rx*ry<.08)v=Math.max(0,1-Math.abs(dx))*Math.max(0,1-Math.abs(dy))*Math.min(1,Math.PI*rx*ry*.48375);else{const u=lx/rx,w=ly/ry,r=Math.hypot(u,w),theta=Math.atan2(w,u),a=1.75*Math.sin(theta*5)/Math.max(r,1e-12),gradient=Math.hypot((Math.cos(theta)-a*Math.sin(theta))/rx,(Math.sin(theta)+a*Math.cos(theta))/ry);v=r>1e-12?clamp(.5-(r-.65-.35*Math.cos(theta*5))/Math.max(gradient,1e-12)):clamp(.5+.3*Math.min(rx,ry));}}else{const k0=Math.hypot(lx/rx,ly/ry),k1=Math.hypot(lx/(rx*rx),ly/(ry*ry));v=k1>1e-12?clamp(.5-k0*(k0-1)/k1):clamp(.5+Math.min(rx,ry));}if(c[7]&&v){const q=Array.from(c);q[0]=x;q[1]=y;q[2]=2;q[3]=1;q[4]=0;v*=coverage(q,0,x,y,{...p,tip:'round',hardness:1});}return v;}

export function cpuReference(record,width,height,base=new Uint8ClampedArray(width*height*4),selection=null,originX=0,originY=0){
 const accum=new Float64Array(width*height*4);
 depositReference(record,width,height,selection,originX,originY,accum);
 return composeReference(record.preset,accum,base,selection);
}
function depositReference(record,width,height,selection,originX,originY,accum){
 const p=record.preset,material=p.__foundation?.material,coveragePreset=material?{...p,__foundation:undefined}:p;
 for(const c of record.commands){const plain=material?Array.from(c):c;if(material)plain[7]=0;const b=commandBounds(c);for(let y=Math.max(0,Math.floor(b.y0)-originY);y<Math.min(height,Math.ceil(b.y1)-originY);y++)for(let x=Math.max(0,Math.floor(b.x0)-originX);x<Math.min(width,Math.ceil(b.x1)-originX);x++){const index=y*width+x;if(selection&&!selection[index])continue;const i=index*4,px=x+originX+.5,py=y+originY+.5,k=(c[19]===1?capsuleCoverage(c,px,py):c[19]===2?sweptCoverage(c,px,py,p):referenceCoverage(plain,px,py,coveragePreset,record.engine)*(material?textureFactor(c,px,py,p):1))*c[6];if(p.__foundation?.coverageUnion){const delta=Math.max(0,k*c[5]-accum[i+3]);for(let j=0;j<3;j++)accum[i+j]+=c[8+j]*delta;accum[i+3]+=delta;continue;}if(p.__foundation?.material){const a=k*c[5];for(let j=0;j<3;j++)accum[i+j]=accum[i+j]*(1-a)+c[8+j]*a;accum[i+3]+=a*(1-accum[i+3]);continue;}const d=c[19]===1?Math.max(0,c[5]*k-accum[i+3]):Math.max(0,c[5]-accum[i+3])*k;for(let j=0;j<3;j++)accum[i+j]+=d*c[8+j];accum[i+3]+=d;}}
}
function composeReference(p,accum,base,selection){
 if(p.__foundation?.material)for(let i=0;i<accum.length;i++)accum[i]*=p.__foundation.opacity;
 const out=base.slice();for(let i=0;i<out.length;i+=4){const density=selection?selection[i/4]/255:1,sa=accum[i+3]*density,da=base[i+3]/255;if(!sa)continue;
 if(p.__foundation?.context?.paintBehind&&p.blend!=='erase'){
  if(p.__alphaLocked||da>=1)continue;
  const a=da+sa*(1-da),quantized=Math.round(a*255);
  for(let j=0;j<3;j++)out[i+j]=quantized?Math.round(clamp((base[i+j]/255*da+accum[i+j]*density*(1-da))/a)*255):0;
  out[i+3]=quantized;continue;
 }
 if(p.__alphaLocked){
  if(!da||p.blend==='erase')continue;
  for(let j=0;j<3;j++){
    const source=accum[i+j]*density/sa,destination=base[i+j]/255;
    const mixed=p.blend==='multiply'?source*destination:p.blend==='screen'?1-(1-source)*(1-destination):source;
    out[i+j]=Math.round(clamp(destination*(1-sa)+mixed*sa)*255);
  }
  continue;
 }if(p.blend==='erase'){out[i+3]=Math.round(da*(1-sa)*255);continue;}const a=sa+da*(1-sa);for(let j=0;j<3;j++){const s=accum[i+j]*density/sa,d=base[i+j]/255,b=p.blend==='multiply'?s*d:p.blend==='screen'?1-(1-s)*(1-d):s;out[i+j]=Math.round(clamp(((1-sa)*da*d+(1-da)*sa*s+sa*da*b)/a)*255);}out[i+3]=Math.round(a*255);if(!out[i+3])out[i]=out[i+1]=out[i+2]=0;}return out;
}
// Cache the uncomposited prefix, so repeated visits to the same tile do
// not darken semitransparent paint. Retain 12 hot tiles (6 MiB); cold
// tiles can be regenerated from the commands only if revisited.
class CpuPreviewTiles{
 constructor(preset,width,height){
  this.preset=preset;this.width=width;this.height=height;
  this.groups=new Map;this.hot=new Map;this.tips=new Set;
 }
 update(stable,tail){
  const dirty=this.tips;
  for(const key of dirty)this.groups.get(key).tip.length=0;
  this.tips=new Set;
  for(const [commands,isTip] of [[stable,false],[tail,true]]){
   for(const c of commands)for(const key of keysFor(c,this.width,this.height)){
    let g=this.groups.get(key);
    if(!g){
     const [x,y]=key.split(',').map(v=>Number(v)*TILE);
     g={x,y,body:[],tip:[]};this.groups.set(key,g);
    }
    dirty.add(key);
    if(isTip){this.tips.add(key);g.tip.push(c);}else g.body.push(c);
   }
  }
  const changed=new Map;
  for(const key of dirty){
   const g=this.groups.get(key);
   if(!g.body.length&&!g.tip.length){
    this.groups.delete(key);this.hot.delete(key);changed.set(key,null);
   }else changed.set(key,(base,mask)=>this.render(key,g,base,mask));
  }
  return changed;
 }
 render(key,g,base,mask){
  const state=this.hot.get(key)??{prefix:new Float64Array(TILE*TILE*4),offset:0};
  this.hot.delete(key);this.hot.set(key,state);
  if(this.hot.size>12)this.hot.delete(this.hot.keys().next().value);
  const deposit=(commands,accum)=>depositReference({preset:this.preset,commands},TILE,TILE,mask,g.x,g.y,accum);
  if(state.offset<g.body.length){
   deposit(g.body.slice(state.offset),state.prefix);state.offset=g.body.length;
  }
  const accum=state.prefix.slice();
  if(g.tip.length)deposit(g.tip,accum);
  return composeReference(this.preset,accum,base,mask);
 }
}
export class LatestMailbox{constructor(){this.value=null;this.revision=0;this.obsolete=0;}set(v){if(this.value)this.obsolete++;this.value={...v,revision:++this.revision};}take(){const v=this.value;this.value=null;return v;}}
// Compare numeric rows in place. A single long or multi-strand stroke can
// contain hundreds of thousands of rows. Constructing two full JSON strings
// to compare them can exceed memory even when the replay itself fits.
function sameCommands(expected,actual){
 if(!Array.isArray(actual)||actual.length!==expected.length)return false;
 for(let i=0;i<expected.length;i++){
  const row=actual[i],generated=expected[i];
  if(!Array.isArray(row)||row.length!==generated.length)return false;
  for(let j=0;j<generated.length;j++)if(row[j]!==generated[j])return false;
 }
 return true;
}
// Only a verified local checkpoint can stand in for these pixels. Check
// the format and the seed (used by the next stroke) immediately, and still
// regenerate the entire stroke with validateRecord before any replay.
export function validateRecordHeader(r){
 if(r?.version===3){
  if(r.engine!==FOUNDATION||r.random!=='philox4x32-10'||r.smoothing!==(r.context?.freehandStabilizationScale===undefined?LEGACY_SMOOTHING:FREEHAND_SMOOTHING)||!Array.isArray(r.raw)||r.raw.length>500000)throw Error('unsupported foundation record');
 }else if(!r||r.version!==2||![VERSION,'illustro-rt-2.4'].includes(r.engine)||r.random!=='philox4x32-10'||r.smoothing!==LEGACY_SMOOTHING||!Array.isArray(r.raw)||r.raw.length>500000)throw Error('unsupported record');
 if(!Array.isArray(r.seed)||r.seed.length!==2||r.seed.some(x=>!Number.isInteger(x)||x<0||x>0xffffffff))throw Error('invalid seed');
 if(!r.preset||r.version===3&&!r.foundation||!Array.isArray(r.geometry)||!Array.isArray(r.commands))throw Error('record replay mismatch');
}
export function validateRecord(r){
 validateRecordHeader(r);
 if(r.version===3){
  const b=new CanonicalBuilder(r.foundation,r.seed,0,r.context);
  for(const s of r.raw)b.accept(s);
  if(r.releaseInput)b.release(r.releaseInput);
  b.finish();
  const regenerated=b.record();
  for(const key of ['fast','preset','geometry'])if(JSON.stringify(regenerated[key])!==JSON.stringify(r[key]))throw Error('foundation replay mismatch: '+key);
  if(!sameCommands(regenerated.commands,r.commands))throw Error('foundation replay mismatch: commands');
  return regenerated;
 }
 validatePreset(r.preset);
 const b=new CanonicalBuilder(r.preset,r.seed,r.fast);
 b.compatLegacyRadius=r.engine==='illustro-rt-2.4';
 b.replayEngine=r.engine;
 for(const s of r.raw)b.accept(s);
 b.finish();
 const regenerated=b.record();
 if(JSON.stringify(regenerated.geometry)!==JSON.stringify(r.geometry)||!sameCommands(regenerated.commands,r.commands))throw Error('record replay mismatch');
 return regenerated;
}

export function solidTileCovered(c,key){
 if(c[19]!==1||c[18]!==c[2]/2||c[18]<1)return false;
 const [tx,ty]=key.split(',').map(n=>Number(n)*TILE),dx=c[0]-c[16],dy=c[1]-c[17],den=dx*dx+dy*dy,r=c[18]-1;
 for(const x of [tx+.5,tx+TILE-.5])for(const y of [ty+.5,ty+TILE-.5]){const t=clamp(((x-c[16])*dx+(y-c[17])*dy)/Math.max(1e-12,den));if((x-c[16]-dx*t)**2+(y-c[17]-dy*t)**2>r*r)return false;}
 return true;
}

// A constant stroke opacity/pigment allows exact normalized source-over density
// accumulation for complex stamps; varying flow/grain/shape remain supported.
export function liveAccumulation(p){if(p.__foundation)return p.__foundation.material&&!p.__foundation.coverageUnion;return Array.isArray(p.mappings)&&!continuous(p)&&!p.opacityJitter&&!p.hueJitter&&p.mappings.every(m=>!['opacity','hue','saturation','value'].includes(m.target));}

export function sweptCoverage(c,x,y,p){const dx=c[0]-c[16],dy=c[1]-c[17],f=clamp(((x-c[16])*dx+(y-c[17])*dy)/Math.max(1e-6,dx*dx+dy*dy)),r=c[18]+(c[2]/2-c[18])*f,d=Math.hypot(x-c[16]-dx*f,y-c[17]-dy*f),h=r*p.hardness;if(d>=r+.5)return 0;return (d<=h?1:clamp((r+.5-d)/Math.max(.5,r-h)))*textureFactor(c,x,y,p);}

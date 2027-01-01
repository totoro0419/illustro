import {layerBlendIndex,layerToneChannel,makeLayerBlendShader,gradientMapTable,adjustmentCube} from '@rt/layer-blending';
import {layerMaskTile} from '@rt/layer-mask-coverage';
import {TileHistory,strokeLayers,publicationLayer} from '@rt/tile-history';
import {historyYield,releaseHistoryImage} from '@rt/history-io';
import * as B from '@rt/baseline-shaders';
import {referenceFeedbackGl,referenceFeedbackGpu} from '@rt/reference-feedback';
import {StrokeOverlay,viewAffine} from '@rt/stroke-overlay';
import {fitComposite,writeCompositeRows} from '@rt/presentation-tiles';
import {PresentationPyramid,ViewportCache} from '@rt/minification';
import {TILE,STRIDE,keysFor,commandBounds,LatestMailbox,continuous,solidTileCovered,liveAccumulation} from '@rt/model';
import * as S from '@rt/shaders';
// Solid ink and swept material share exact single-stroke MAX coverage.
// Restrict scheduling changes to the new Foundation, retaining legacy behavior.
const foundationUnion=p=>!!p?.__foundation&&(continuous(p)||!!p.__foundation.coverageUnion);
/** View-only duplicates of live preview near the seamless image edges. */
function previewShifts(bounds,width,height){
 const xs=[0],ys=[0];if(bounds.x0<0)xs.push(width);if(bounds.x1>width)xs.push(-width);
 if(bounds.y0<0)ys.push(height);if(bounds.y1>height)ys.push(-height);
 const shifts=[];for(const dx of xs)for(const dy of ys)if(dx||dy)shifts.push([dx,dy]);
 return shifts;
}
function extendPreviewBounds(bounds,commands){
 for(const c of commands){const b=commandBounds(c);
  bounds.x0=Math.min(bounds.x0,b.x0);bounds.y0=Math.min(bounds.y0,b.y0);
  bounds.x1=Math.max(bounds.x1,b.x1);bounds.y1=Math.max(bounds.y1,b.y1);
 }
}
function translatedCommand(c,dx,dy){const out=Float64Array.from(c);out[0]+=dx;out[1]+=dy;out[16]+=dx;out[17]+=dy;return out;}
function previewTranslated(state,id,dx,dy,stable){
 const translate=c=>translatedCommand(c,dx,dy);
 const point=p=>p?{...p,x:p.x+dx,y:p.y+dy}:p;
 return {...state,id,stableSource:stable,commands:(state.commands??[]).map(translate),
  tip:point(state.tip),inputTip:point(state.inputTip),previewTip:point(state.previewTip),rawTip:point(state.rawTip)};
}
const emptyPreset={hardness:1,bristles:7,aspect:1,grainScale:1,grainRotation:0,tip:'round',grainKind:'paper',blend:'normal'};
const HISTORY_GPU_BUDGET=16*1024*1024,HISTORY_TILE_RESERVATION=TILE*TILE*4*2;
const surfaceTileKey=(surfaceKey,key)=>surfaceKey+'\u0000'+key;
function canApplyHistory(backend,steps){
 const states=new Map,after=new Set;
 for(const step of steps){const patch=backend.historyPatches.get(step.id),state=states.get(step.id)??patch?.state;if(!patch||state!==(step.direction==='undo'?'applied':'undone'))return false;
  for(const [key,p]of patch.tiles){if(!backend.tiles.has(surfaceTileKey(p.surfaceKey,p.key)))return false;if(step.direction==='redo'&&!p.after&&!after.has(step.id+'\u0000'+key))return false;if(step.direction==='undo')after.add(step.id+'\u0000'+key);}
  states.set(step.id,step.direction==='undo'?'undone':'applied');
 }return true;
}
// Final feedback already shows this ended stroke. Its private intermediate
// coverage is not a new picture; publish the strict tile when its commit lands.
// Unfinished/missing feedback and every authoritative tile commit stay dirty.
export function needsFormalFeedback(backend,job){
 if(!job.commit&&backend.independentPreviewIds?.has(job.id))return false;
 const feedback=backend.sparsePreview&&backend.previews.get(job.id);
 return job.commit||!feedback?.lastState?.finished||feedback.surfaceKey!==job.surfaceKey||!feedback.tiles?.has(job.key);
}
function noteFormalPublication(b,job,diagnostics){
 if(b.overlayHoldIds?.has(job.id)){if(job.commit){let keys=b.overlayDirty.get(job.id);if(!keys)b.overlayDirty.set(job.id,keys=new Set);keys.add(job.key);}diagnostics.formalFeedbackElisions=(diagnostics.formalFeedbackElisions??0)+1;return;}
 if(needsFormalFeedback(b,job))b.dirtyConfirmed.add(job.key);else diagnostics.formalFeedbackElisions=(diagnostics.formalFeedbackElisions??0)+1;
}
function releaseOverlayPublication(b,id){b.overlayHoldIds?.delete(id);for(const key of b.overlayDirty?.get(id)??[])b.dirtyConfirmed.add(key);b.overlayDirty?.delete(id);}
/** Apply ordered exact snapshots in the same submission as their presentation. */
function applyQueuedHistory(backend,encoder,dirty){
 const steps=backend.pendingHistory;if(!steps?.length)return;backend.pendingHistory=null;if(!canApplyHistory(backend,steps))throw Error('History snapshots changed before submission');
 const copy=(a,b)=>encoder?encoder.copyTextureToTexture({texture:a},{texture:b},[TILE,TILE]):backend.copySurface(a,b);
 for(const {id,direction}of steps){const patch=backend.historyPatches.get(id);
  for(const p of patch.tiles.values()){const t=backend.tiles.get(surfaceTileKey(p.surfaceKey,p.key));
   t.contentVersion={};t.opaque=false;
   if(direction==='undo'){
    if(!p.after){p.after=encoder?backend.texture(TILE,TILE,'rgba8unorm'):backend.surface(TILE,TILE,backend.gl.RGBA8,backend.gl.UNSIGNED_BYTE);copy(t.layer[t.l],p.after);p.afterArchiveId=backend.layered?undefined:backend.archiveIds.get(p.key);}
    copy(p.before,t.layer[t.l]);t.committedId=p.beforeCommittedId;t.preset=p.beforePreset;
   }else{copy(p.after,t.layer[t.l]);t.committedId=id;t.preset=p.afterPreset;}
   if(!backend.layered){const archiveId=direction==='undo'?p.beforeArchiveId:p.afterArchiveId;if(archiveId===undefined)backend.archiveIds.delete(p.key);else backend.archiveIds.set(p.key,archiveId);}dirty.add(p.key);
  }patch.state=direction==='undo'?'undone':'applied';backend.historyTouch(id);
 }
}
// Cold history reconstruction owns presentation until every affected tile is
// complete. Keep its dirty union, rather than compositing each private prefix.
function deferHistoryComposition(backend,states,dirty){
 if(!backend.deferredHistoryDirty||states.length)return false;
 for(const key of dirty)backend.deferredHistoryDirty.add(key);return true;
}
/** M08 QA-only source pixels, uploaded once. Never written to Document or exports. */
function makeReferencePattern(){
 const n=512,a=new Uint8Array(n*n*4);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const cx=x>>7,cy=y>>7,xx=x&127,yy=y&127;let red=255,green=255,blue=255,alpha=255;
  if(cy===0&&cx===0){const v=(xx^yy)&1?20:245;red=green=blue=v;}
  else if(cy===0&&cx===1){const v=Math.abs(xx-yy)<=0?0:255;red=green=blue=v;}
  else if(cy===0&&cx===2){const v=(xx%4<2)?0:255;red=green=blue=v;}
  else if(cy===0&&cx===3){red=xx*2;green=255-xx*2;blue=128;}
  else if(cy===1&&cx===0){const v=((xx+yy)%6<2)?20:245;red=green=blue=v;}
  else if(cy===1&&cx===1){const d=Math.hypot(xx-64,yy-64);const v=(Math.floor(d/2)%2===0)?30:240;red=green=blue=v;}
  else if(cy===1&&cx===2){red=255;green=xx<64?32:244;blue=yy<64?28:244;}
  else if(cy===1&&cx===3){alpha=xx<64?128:255;red=alpha;green=0;blue=alpha/2;}
  else if(cy===2){const v=((xx+2*yy)%7<2)?0:255;red=green=blue=v;}
  else {const v=Math.min(255,Math.max(0,Math.round(xx*2)));red=v;green=(yy*2)&255;blue=255-v;}
  const i=(y*n+x)*4;a[i]=red;a[i+1]=green;a[i+2]=blue;a[i+3]=alpha;
 }
 return a;
}
const PRESENT_GL_VERTEX=`#version 300 es
precision highp float;
uniform vec4 viewScreen,viewDocument,viewMotion;
out vec2 documentPosition;
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0.0,1.0);
 vec2 screen=vec2(p.x,1.-p.y)*viewScreen.zw;
 vec2 pos=(screen-viewScreen.zw*.5-viewMotion.xy)/viewDocument.z;
 float c=cos(viewDocument.w),s=sin(viewDocument.w);
 documentPosition=vec2(pos.x*c+pos.y*s,-pos.x*s+pos.y*c)*viewMotion.zw+viewDocument.xy*.5;
}`;
const presentGlFragment=paper=>`#version 300 es
precision highp float;
uniform sampler2D source;uniform vec4 viewScreen,viewDocument,viewMotion,viewOptions;
in vec2 documentPosition;out vec4 outColor;
vec4 takePixel(ivec2 p){
 ivec2 size=textureSize(source,0);
 if(viewOptions.x>0.5||viewOptions.z>0.5)p=ivec2((p.x%size.x+size.x)%size.x,(p.y%size.y+size.y)%size.y);
 else p=clamp(p,ivec2(0),size-1);
 return texelFetch(source,p,0);
}
void main(){
 vec2 doc=documentPosition;
 vec2 margin=max(0.,viewOptions.x-1.)*viewDocument.xy;
 if(viewOptions.x!=1.&&(any(lessThan(doc,-margin))||any(greaterThanEqual(doc,viewDocument.xy+margin)))){
  // The space around the paper never changes color as the document moves.
  outColor=vec4(.839216,.839216,.839216,1.);return;
 }
 ${paper}
 vec2 clamped=clamp(doc,vec2(0.),viewDocument.xy);
 float edge=all(equal(doc,clamped))?min(min(doc.x,doc.y),min(viewDocument.x-doc.x,viewDocument.y-doc.y)):distance(doc,clamped);
 float distanceToEdge=edge*viewDocument.z;
 float outline=(1.-smoothstep(0.,1.25,distanceToEdge))*.6;
 outColor=vec4(mix(paperColor,vec3(.60,.68,.81),outline),1.);
}`;
// The initial viewport still draws the exact paper, boundary and surround.
// With no composited image there are no texture samples to filter.
const PRESENT_GL_BLANK=presentGlFragment('vec3 paperColor=vec3(1.);');
const PRESENT_GL_FRAGMENT=presentGlFragment(` float scale=max(1.,viewOptions.w);vec2 pixel=vec2(doc.x,viewOptions.z>.5?doc.y:viewDocument.y-doc.y)/scale-.5;
 ivec2 at=ivec2(floor(pixel));vec2 w=fract(pixel);
 vec4 color;float footprint=max(viewScreen.z/viewScreen.x,viewScreen.w/viewScreen.y)/viewDocument.z/scale;
 if(viewOptions.y<.5&&footprint>1.5){
 int taps=int(clamp(ceil(footprint),2.,8.));vec4 accum=vec4(0.);
 for(int yy=0;yy<8;yy++){if(yy>=taps)break;for(int xx=0;xx<8;xx++){if(xx>=taps)break;
 vec2 location=pixel+(vec2(float(xx)+.5,float(yy)+.5)/float(taps)-.5)*footprint;accum+=takePixel(ivec2(floor(location+.5)));}}
 color=accum/float(taps*taps);
 }else color=viewOptions.y>.5?takePixel(ivec2(floor(pixel+.5))):mix(mix(takePixel(at),takePixel(at+ivec2(1,0)),w.x),mix(takePixel(at+ivec2(0,1)),takePixel(at+ivec2(1,1)),w.x),w.y);
 vec3 paperColor=color.rgb+vec3(1.-color.a);
`);
const PRESENT_WGSL=`struct VertexOut{@builtin(position) position:vec4f,@location(0) doc:vec2f}
struct PresentView{screen:vec4f,document:vec4f,motion:vec4f,options:vec4f}
@vertex fn vertex(@builtin(vertex_index) i:u32)->VertexOut{
 var p=array<vec2f,3>(vec2f(-1.,-1.),vec2f(3.,-1.),vec2f(-1.,3.));
 var o:VertexOut;o.position=vec4f(p[i],0.,1.);
 let screen=(p[i]*vec2f(.5,-.5)+vec2f(.5))*view.screen.zw;
 let pos=(screen-view.screen.zw*.5-view.motion.xy)/view.document.z;
 let c=cos(view.document.w);let s=sin(view.document.w);
 o.doc=vec2f(pos.x*c+pos.y*s,-pos.x*s+pos.y*c)*view.motion.zw+view.document.xy*.5;return o;
}
@group(0) @binding(0) var source:texture_2d<f32>;
@group(0) @binding(1) var<uniform> view:PresentView;
fn takePixel(p:vec2i)->vec4f{
 let size=vec2i(textureDimensions(source));var q=p;
 if(view.options.x>0.5||view.options.z>0.5){q=((p%size)+size)%size;}
 else {q=clamp(p,vec2i(0),size-vec2i(1));}
 return textureLoad(source,q,0);
}
@fragment fn fragment(in:VertexOut)->@location(0) vec4f{
 let doc=in.doc;
 let margin=max(0.,view.options.x-1.)*view.document.xy;
 if(view.options.x!=1.&&(any(doc < -margin)||any(doc >= view.document.xy+margin))){
  // Same fixed surround as CSS and the WebGL2 shader.
  return vec4f(.839216,.839216,.839216,1.);
 }
 let scale=max(1.,view.options.w);let pixel=doc/scale-vec2f(.5);let at=vec2i(floor(pixel));let w=fract(pixel);
 var color:vec4f;
 let footprint=max(view.screen.z/view.screen.x,view.screen.w/view.screen.y)/view.document.z/scale;
 if(view.options.y<.5&&footprint>1.5){
 let taps=i32(clamp(ceil(footprint),2.,8.));var accum=vec4f(0.);
 for(var yy:i32=0;yy<8;yy=yy+1){if(yy>=taps){break;}
 for(var xx:i32=0;xx<8;xx=xx+1){if(xx>=taps){break;}
 let location=pixel+(vec2f(f32(xx)+.5,f32(yy)+.5)/f32(taps)-.5)*footprint;accum+=takePixel(vec2i(floor(location+.5)));}}
 color=accum/f32(taps*taps);
 }else if(view.options.y>.5){color=takePixel(vec2i(floor(pixel+.5)));}
 else{color=mix(mix(takePixel(at),takePixel(at+vec2i(1,0)),w.x),mix(takePixel(at+vec2i(0,1)),takePixel(at+vec2i(1,1)),w.x),w.y);}
 let paperColor=color.rgb+vec3f(1.-color.a);
 let clamped=clamp(doc,vec2f(0.),view.document.xy);
 let innerEdge=min(min(doc.x,doc.y),min(view.document.x-doc.x,view.document.y-doc.y));
 let edge=select(distance(doc,clamped),innerEdge,all(doc==clamped));
 let distanceToEdge=edge*view.document.z;
 let outline=(1.-smoothstep(0.,1.25,distanceToEdge))*.6;
 return vec4f(mix(paperColor,vec3f(.60,.68,.81),outline),1.);
}`;
// Only active navigation uses the device's bilinear sampler. Area averaging,
// nearest mode and the complete idle/drawing presentation stay unchanged.
const PRESENT_GL_LINEAR=PRESENT_GL_FRAGMENT.replace(
 'mix(mix(takePixel(at),takePixel(at+ivec2(1,0)),w.x),mix(takePixel(at+ivec2(0,1)),takePixel(at+ivec2(1,1)),w.x),w.y)',
 'textureLod(source,(pixel+.5)/vec2(textureSize(source,0)),0.)');
const PRESENT_WGSL_LINEAR=PRESENT_WGSL.replace(
 '@group(0) @binding(1) var<uniform> view:PresentView;',
 '@group(0) @binding(1) var<uniform> view:PresentView;\n@group(0) @binding(2) var linearSampler:sampler;').replace(
 'mix(mix(takePixel(at),takePixel(at+vec2i(1,0)),w.x),mix(takePixel(at+vec2i(0,1)),takePixel(at+vec2i(1,1)),w.x),w.y)',
 'textureSampleLevel(source,linearSampler,(pixel+vec2f(.5))/vec2f(textureDimensions(source)),0.)');
export function parameters(p=emptyPreset,x=0,y=0,n=0,mode=0,w=2048,h=1536,cw=1024,ch=768,same=false,liveBlend=0,bandSectors=64){const out=new Float32Array([x,y,n,mode,p.hardness,p.bristles,p.dualAspect??p.aspect,p.grainScale,Math.cos(p.grainRotation),Math.sin(p.grainRotation),S.kinds[p.tip],p.dual?S.kinds[p.dual]:-1,S.grainKinds[p.grainKind],S.brushBlendIndex(p),p.__foundation?.coverageUnion?2:p.__foundation?.material?1:0,p.__foundation?.opacity??1,w,h,0,0,cw,ch,0,0,same?1:0,liveBlend,0,liveAccumulation(p)?1:0,0,bandSectors,p.__legacyStarAa?1:0,0,...new Array(32).fill(0)]);const t=p.__foundation?.texture;if(t){out[32]=t.sizeMode==='relative'?1:0;out[33]=t.space==='tip'?1:0;out[34]=t.followDirection?1:0;out[35]=t.invert?1:0;out[36]=t.minimum;out[37]=t.aa?1:0;}return out;}

// GPU-only slots 12/15 carry rotation coefficients; canonical commands are untouched.
function packInto(a,cs,offset=0){cs.forEach((c,i)=>{const at=offset+i*STRIDE;a.set(c,at);a[at+12]=Math.cos(c[4]);a[at+15]=Math.sin(c[4]);if(c[15]<0)a[at+13]=c[15];a[at+14]=c[22];});return a;}
export const pack=cs=>packInto(new Float32Array(cs.length*STRIDE),cs);
// One aligned parameter/command slab replaces per-job buffer creation and
// redundant zero-command uploads. Dispatches, order and shader inputs match.
export function packFormalBatch(jobs){const offsets=new Uint32Array(jobs.length),sizes=new Uint32Array(jobs.length),params=new Float32Array(jobs.length*64);let bytes=256;
 for(let i=0;i<jobs.length;i++){const j=jobs[i];if(j.skip)continue;sizes[i]=Math.max(96,j.commands.length*STRIDE*4);if(j.commands.length){offsets[i]=bytes;bytes+=Math.ceil(sizes[i]/256)*256;}const [x,y]=j.key.split(',').map(v=>Number(v)*TILE),solid=continuous(j.preset)||j.strandPass==='instances',values=solid&&!j.commit?parameters(j.preset,x,y,j.commands.length,2,TILE,TILE,TILE,TILE):parameters(j.preset,x,y,j.commands.length,j.commit?1:0);if(j.strandPass==='bounded'){
   // Outside the union the previous accumulation is copied unchanged.
   // This also covers devices without full precision float blending.
   let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
   for(const c of j.commands){
    const b=commandBounds(c);
    x0=Math.min(x0,b.x0);y0=Math.min(y0,b.y0);x1=Math.max(x1,b.x1);y1=Math.max(y1,b.y1);
   }
   values.set([x0,y0,x1,y1],40);
  }
  params.set(values,i*64);}
 const commands=new Float32Array(bytes/4);for(let i=0;i<jobs.length;i++)if(!jobs[i].skip)packInto(commands,jobs[i].commands,offsets[i]/4);return {commands,params,offsets,sizes};
}
// Snapshot end is frozen even though its append-only source may grow before rendering.
// Only unseen geometry is visited; superseding notifications never remove geometry.
export function publishedCommands(snapshot,v){
 if(snapshot.stableSource){const end=snapshot.stableEnd,start=v.stableCursor??0;if(!Number.isInteger(end)||end<start||end>snapshot.stableSource.length)throw Error('invalid stable snapshot cursor');const cs=snapshot.stableSource.slice(start,end);v.stableCursor=end;if(cs.length)v.index=cs.at(-1)[13];return cs;}
 const cs=(snapshot.stableCommands??[]).filter(c=>c[13]>v.index);if(cs.length)v.index=cs.at(-1)[13];return cs;
}
export function previewDirty(v,stable,live,width,height,dirty,tipTime=Infinity){v.fullTiles??=new Set;v.realKeys??=new Set;for(const c of stable)for(const key of keysFor(c,width,height)){v.keys.add(key);v.realKeys.add(key);if(!v.fullTiles.has(key))dirty.add(key);if(continuous(v.preset)&&solidTileCovered(c,key))v.fullTiles.add(key);}for(const key of v.tailKeys??[])if(!v.fullTiles.has(key))dirty.add(key);v.tailKeys=new Set;for(const c of live)for(const key of keysFor(c,width,height)){v.keys.add(key);v.tailKeys.add(key);if(c[20]<=tipTime)v.realKeys.add(key);if(!v.fullTiles.has(key))dirty.add(key);}}
export function sweepPrefixCommands(v,p,published,live=[]){
 const texture=p.__foundation.texture,stable=[],worldFixed=texture.space==='paper'&&texture.sizeMode==='absolute'&&!texture.followDirection;
 const same=(a,b)=>a&&b&&a[19]===2&&b[19]===2&&a[2]>=128&&a[18]===a[2]/2&&b[18]===a[18]&&a[0]===b[16]&&a[1]===b[17]&&[2,3,5,6,7,8,9,10].every(i=>a[i]===b[i]);
 let previous=v.sweepPrevious,r=0,required=1;
 for(let i=0;i<published.length;i++){const c=published[i],next=published[i+1]??live[0],length=next?Math.hypot(next[0]-next[16],next[1]-next[17]):0;
  if(worldFixed&&same(previous,c)&&same(c,next)&&length>.2&&Math.hypot(c[0]-c[16],c[1]-c[17])>.2){const q=c.slice();q[23]=-2;q[11]=Math.atan2(next[1]-next[17],next[0]-next[16]);q[20]=Math.asin(Math.min(1,.05/length))+.001;stable.push(q);r=Math.max(r,c[2]/2);const incoming=Math.atan2(c[1]-c[17],c[0]-c[16]),turn=((q[11]-incoming+Math.PI)%(Math.PI*2)+Math.PI*2)%(Math.PI*2)-Math.PI,extent=Math.abs(turn)+q[20]*2;required=Math.max(required,Math.ceil(extent/(2*Math.acos((c[2]/2+.5)/(c[2]/2+2)))));}else stable.push(c);
  previous=c;
 }
 v.sweepPrevious=previous;
 const sectors=2**Math.ceil(Math.log2(required));
 return {stable,prefixKeys:new Set,sectors,vertexCount:r?6+sectors*3:6};
}
export function livePrefixCommands(v,p,published,width,height,live=[]){const prefixKeys=new Set,stable=[];if(p.__foundation?.coverageUnion)return sweepPrefixCommands(v,p,published,live);if(!continuous(p))return {stable:published,prefixKeys,vertexCount:6};let old=v.circle;for(const c of published){let changed=false;for(const key of keysFor(c,width,height))if(!v.fullTiles?.has(key)){prefixKeys.add(key);changed=true;}if(changed){const incremental=c[2]>=256&&c[18]===c[2]/2&&old?.guaranteed&&old.x===c[16]&&old.y===c[17]&&old.r===c[18];if(incremental){const q=c.slice();q[23]=-1;stable.push(q);}else stable.push(c);}old={x:c[0],y:c[1],r:c[2]/2,guaranteed:!changed||c[18]===c[2]/2};}v.circle=old;const radii=stable.filter(c=>c[23]===-1).map(c=>c[2]/2),r=Math.max(0,...radii),required=r?Math.ceil(Math.PI/(2*Math.acos((r+.5)/(r+2)))):0,sectors=Math.max(16,2**Math.ceil(Math.log2(Math.max(1,required))));return {stable,prefixKeys,sectors,vertexCount:radii.length?sectors*12:6};}
function tileViewport(key,width,height,cw,ch){const [x,y]=key.split(',').map(Number),x0=Math.max(0,Math.floor(x*TILE*cw/width)),y0=Math.max(0,Math.floor(y*TILE*ch/height)),x1=Math.min(cw,Math.ceil((x+1)*TILE*cw/width)),y1=Math.min(ch,Math.ceil((y+1)*TILE*ch/height));return [x0,y0,Math.max(0,x1-x0),Math.max(0,y1-y0)];}
export function previewBatches(backend,states){
 const pending=states.filter(s=>s.id>backend.archivedThrough),batches=[];
 // Rebuild/undo/load can have committed tiles with no live feedback.
 // Still run the viewport compositor once so restored artwork becomes visible.
 if(!pending.length)return [{states:[],archive:false}];
 // Completed artwork is necessary scene geometry, not an obsolete display notification.
 // Keep every stroke; fold chronological groups into the archive in this submission.
 for(let i=0;i<pending.length;i+=4){const group=pending.slice(i,i+4),archive=i+4<pending.length;if(archive&&group.some(s=>!s.finished))throw Error('only ended feedback can be archived');batches.push({states:group,archive});}
 return batches;
}

// Keep an exact fully covering MAX primitive instead of replaying dominated
// commands in the same unsubmitted tile job. The record itself is unchanged.
function appendSolidCommand(document,job,c){
 const signature=[5,6,8,9,10].map(i=>Math.fround(c[i]));
 if(!job.maxSignature){job.maxSignature=signature;job.uniformMax=true;}else if(job.uniformMax&&signature.some((v,i)=>v!==job.maxSignature[i]))job.uniformMax=false;
 if(job.uniformMax){
  if(job.fullMax){document.formalCommandsPruned++;return;}
  if(job.offset===0&&solidTileCovered(c,job.key)){document.count-=job.commands.length;document.formalCommandsPruned+=job.commands.length;job.commands.length=0;job.fullMax=true;}
 }
 job.commands.push(c);document.count++;
}

// The drawing worker needs only iterable commands for fallback replay.
// Keep constant columns once, without converting any number to float32.
// Only disposable renderer copies are ever packed or transferred.
class ReplayCommands {
 constructor(commands){
  this.length=commands.length;
  const first=commands[0];
  this.columns=[];
  for(let k=0;k<STRIDE;k++){
   for(let i=1;i<this.length;i++)if(!Object.is(first[k],commands[i][k])){
    this.columns.push(k);break;
   }
  }
  const storage=new Float64Array(STRIDE+this.length*this.columns.length);
  this.seed=storage.subarray(0,STRIDE);this.seed.set(first);
  const data=this.data=storage.subarray(STRIDE);
  let at=0;
  for(const command of commands)for(const column of this.columns)data[at++]=command[column];
 }
 *[Symbol.iterator](){
  let at=0;
  for(let i=0;i<this.length;i++){
   const command=this.seed.slice();
   for(const column of this.columns)command[column]=this.data[at++];
   yield command;
  }
 }
}
function packCommands(cs,minimum){
 if(!Array.isArray(cs)||cs.length<minimum||cs.length>65536||
    !cs.every(c=>c.length===STRIDE))return null;
 try{return new ReplayCommands(cs);}
 catch(error){if(!(error instanceof RangeError))throw error;return null;}
}
// A structured clone of a book of nested command arrays used to coexist
// with both the journal and the packed worker index during a long restore.
// Ship the worker index itself. Rebuild it on every retry from the journal.
export function transferReplayCommands(commands,buffers){
 const packed=packCommands(commands,32);
 if(!packed)return {commands};
 buffers.push(packed.seed.buffer);
 return {packed};
}
export function compactWorkerReplay(record){
 // Drawing workers never export a document. Only Core needs the input
 // samples and geometry after acknowledging the complete stroke.
 if(record.raw)record.raw=undefined;
 if(record.geometry)record.geometry=undefined;
 if(record.packed){
  record.commands=Object.assign(Object.create(ReplayCommands.prototype),record.packed);
  delete record.packed;
  return;
 }
 const packed=packCommands(record.commands,128);
 if(packed)record.commands=packed;
}

export class TileDocument {
 constructor(width,height){if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>8192||height>8192)throw Error('invalid dimensions');this.width=width;this.height=height;this.pruneSolid=false;this.formalCommandsPruned=0;this.jobs=[];this.open=new Map;this.touched=new Map;this.count=0;this.knownTime=0;this.full=new Set;this.solidSeen=new Map;}
 append(id,preset,commands,keyFilter=null,surfaceKey='default'){const solid=continuous(preset),prune=this.pruneSolid&&solid&&!preset.__alphaLocked&&preset.size>=512;let seen=this.solidSeen.get(id);if(solid&&!seen)this.solidSeen.set(id,seen=new Set);let touched=this.touched.get(id);if(!touched){touched={surfaceKey,keys:new Set};this.touched.set(id,touched);}else if(touched.surfaceKey!==surfaceKey)throw Error('stroke surface changed');for(const c of commands){this.knownTime=Math.max(this.knownTime,c[20]);if(solid&&c[19]===1){const tag=[0,1,2,16,17,18].map(i=>Math.fround(c[i])).join(',');if(seen.has(tag))continue;seen.add(tag);}for(const key of keysFor(c,this.width,this.height)){if(keyFilter&&!keyFilter.has(key))continue;touched.keys.add(key);const tag=surfaceKey+'\u0000'+id+':'+key;if(solid&&this.full.has(tag))continue;let j=this.open.get(tag);if(!j){j={id,key,surfaceKey,preset,commands:[],offset:0,commit:false};this.jobs.push(j);this.open.set(tag,j);}if(prune)appendSolidCommand(this,j,c);else{j.commands.push(c);this.count++;}}}}
 end(id,preset,surfaceKey='default'){const touched=this.touched.get(id),keys=[...(touched?.keys??[])];if(touched&&touched.surfaceKey!==surfaceKey)throw Error('stroke surface changed');for(const key of keys){const tag=surfaceKey+'\u0000'+id+':'+key;this.open.delete(tag);this.jobs.push({id,key,surfaceKey,preset,commands:[],offset:0,commit:true});}this.touched.delete(id);this.solidSeen.delete(id);return keys;}
 peek(){const j=this.jobs[0];if(!j)return null;return {...j,commands:j.commands.slice(j.offset,j.offset+16),t:j.commands[j.offset]?.[20]??null};}
 complete(job){const j=this.jobs[0];if(!j||j.id!==job.id||j.key!==job.key||j.surfaceKey!==job.surfaceKey)throw Error('job ordering');const tag=j.surfaceKey+'\u0000'+j.id+':'+j.key;if(!j.commit){if(continuous(j.preset)&&job.commands.some(c=>solidTileCovered(c,j.key)))this.full.add(tag);j.offset+=job.commands.length;this.count-=job.commands.length;}if(j.commit)this.full.delete(tag);if(j.commit||j.offset===j.commands.length){this.jobs.shift();if(this.open.get(tag)===j)this.open.delete(tag);}}
 peekMany(limit=1){
  const out=[];let used=0;
  for(const j of this.jobs){if(used>=limit||out.length>=limit+32)break;const tag=j.surfaceKey+'\u0000'+j.id+':'+j.key;if(this.open.get(tag)===j)this.open.delete(tag);
   if(!j.commit&&continuous(j.preset)&&this.full.has(tag)){out.push({...j,commands:j.commands.slice(j.offset),t:j.commands[j.offset]?.[20]??null,skip:true});continue;}
   if(j.commit){out.push({...j,commands:[],t:null});used++;}else{
    const strandPass=j.preset.__foundation?.strandSweep?this.strandPass:undefined;
    const batch=strandPass==='instances'?256:strandPass==='bounded'?this.strandBatch:16;
    for(let offset=j.offset;offset<j.commands.length&&used<limit;offset+=batch){
     out.push({...j,strandPass,commands:j.commands.slice(offset,offset+batch),t:j.commands[offset][20]});used++;
    }
   }
  }return out;
 }
 get oldestTime(){let t=Infinity;for(const j of this.jobs)if(!j.commit&&!this.full.has(j.surfaceKey+'\u0000'+j.id+':'+j.key))t=Math.min(t,j.commands[j.offset]?.[20]??Infinity);return t;}
 cancel(id){
  if(this.jobs.some(j=>j.id===id&&j.commit))throw Error('cannot cancel an ended stroke');
  const touched=this.touched.get(id),surfaceKey=touched?.surfaceKey??'default',keys=[...(touched?.keys??[])];
  this.jobs=this.jobs.filter(j=>{if(j.id!==id)return true;this.count-=j.commands.length-j.offset;return false;});
  for(const [tag,j]of this.open)if(j.id===id)this.open.delete(tag);
  for(const key of keys)this.full.delete(surfaceKey+'\u0000'+id+':'+key);
  this.touched.delete(id);this.solidSeen.delete(id);return {surfaceKey,keys};
 }
 discardHistory(ids){
  const wanted=new Set(ids);let jobs=0,commands=0;
  this.jobs=this.jobs.filter(j=>{if(!wanted.has(j.id))return true;jobs++;commands+=j.commands.length-j.offset;this.full.delete(j.surfaceKey+'\u0000'+j.id+':'+j.key);return false;});this.count-=commands;
  for(const [tag,j]of this.open)if(wanted.has(j.id))this.open.delete(tag);
  for(const id of wanted){this.touched.delete(id);this.solidSeen.delete(id);}
  return {jobs,commands};
 }
 reset(){this.jobs=[];this.open.clear();this.touched.clear();this.count=0;this.knownTime=0;this.full.clear();this.solidSeen.clear();}
}
export class GpuRenderer {
 retiredStrokeId=-1;
 static async create(canvas,width,height,backend='auto',options={}){
  const device=await this.prepareBackend(canvas,width,height,backend,options);
  return new GpuRenderer(device,width,height,options);
 }
 static async prepareBackend(canvas,width,height,backend,options){
  const requested=backend,selection={requested,selected:null,fallbackUsed:false,webgpu:{apiAvailable:!!navigator.gpu,attempted:false,usable:false,stage:'not-attempted',error:null}};
  if(backend!=='webgl2'){
   if(!navigator.gpu){
    selection.webgpu.stage='api-unavailable';selection.webgpu.error='navigator.gpu unavailable';
    if(backend==='webgpu')throw Error('WebGPU unavailable at api stage: navigator.gpu unavailable');
   }else{
    selection.webgpu.attempted=true;let stage='request-adapter';
    try{
     selection.webgpu.stage=stage;const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
     if(!adapter)throw Error('requestAdapter returned null');
     stage='request-device';selection.webgpu.stage=stage;const device=await adapter.requestDevice();
     stage='initialize-renderer';selection.webgpu.stage=stage;const r=new WebGpuBackend(canvas,width,height,device,adapter,!!options.strokeHandoff,!!options.tiledPresentation);await r.initialize();
     stage='ready';selection.webgpu.stage=stage;selection.webgpu.usable=true;selection.selected='webgpu';r.info.selection=selection;if(options.strokeHandoff){await initializeSparseBackend(r);r.info.preparationPaths=0;r.info.preparationWallMs=0;}return r;
    }catch(e){
     const message=e instanceof Error?e.message:String(e);selection.webgpu.stage=stage;selection.webgpu.error=message;
     if(backend==='webgpu')throw Error('WebGPU unavailable at '+stage+': '+message,{cause:e});
    }
   }
  }
  selection.fallbackUsed=backend==='auto';selection.selected='webgl2';
  try{const r=new WebGlBackend(canvas,width,height,options.webglDesynchronized??true,!!options.strokeHandoff,!!options.tiledPresentation);r.info.selection=selection;if(options.strokeHandoff){await initializeSparseBackend(r);r.info.preparationPaths=0;r.info.preparationWallMs=0;}return r;}
  catch(e){const message=e instanceof Error?e.message:String(e);throw Error((selection.fallbackUsed?'WebGPU unavailable ('+selection.webgpu.stage+': '+selection.webgpu.error+'); ':'')+'WebGL2 initialization failed: '+message,{cause:e});}
 }
 constructor(backend,width,height,options={}){this.tiledPresentation=!!options.tiledPresentation;backend.tiledPresentation=this.tiledPresentation;backend.historyBudget=Number.isSafeInteger(options.historyGpuBudgetBytes)?Math.max(HISTORY_TILE_RESERVATION,Math.min(64*1024*1024,options.historyGpuBudgetBytes)):HISTORY_GPU_BUDGET;if(typeof Worker==='function'&&options.tileHistory!==false&&options.strokeHandoff&&(backend.gl||backend.device))backend.imageHistory=new TileHistory(backend,{gpuBudget:backend.historyBudget,memoryBudget:options.historyMemoryBudgetBytes,diskBudget:options.historyDiskBudgetBytes,storageDisabled:options.historyStorageDisabled});this.hiddenStrokeIds=new Set;this.hiddenPreviewStates=new Map;this.previewCleanup=new Set;this.historyPreparing=false;this.navigationActive=false;this.navigationEpoch=0;this.historySupersededGpuJobs=0;this.historySupersededGpuCommands=0;this.historyBaseReuses=0;this.strokeHandoff=!!options.strokeHandoff;this.handoffJobLimit=32;this.inputStarts=new Map;this.inputPreviewSamples=[];this.strokeFrames=new Map;this.presentedStrokes=new Set;this.submissionNumber=0;this.backend=backend;this.document=new TileDocument(width,height);this.document.pruneSolid=this.strokeHandoff;
 // One MAX pass over local hair segments replaces pairs of full-tile
 // read/write passes. Retain 32-bit accumulation on every backend.
 this.document.strandPass=backend.gl?.getExtension?.('EXT_float_blend')?'instances':'bounded';
 this.document.strandBatch=backend.device?64:backend.strandBatch??16;
 this.mailbox=new LatestMailbox;this.snapshot=null;this.inflight=false;this.completions=[];this.confirmedTime=0;this.errors=[];this.disposed=false;this.ended=new Set;this.formalQuantum=4;this.lastGpuWork=0;this.previewStates=new Map;this.seamlessPreview=false;this.wrapPreviews=new Map;this.wrapCaches=new Map;this.confirmDelay=0;this.lastConfirmed=0;this.onComplete=null;this.needsFrame=true;this.viewPending=false;this.finishSubmission=null;this.onPresentation=null;this.proxy=null;if(options.strokeOverlay&&this.strokeHandoff){try{this.proxy=new StrokeOverlay(backend,{...options.strokeOverlay,liveStates:this.previewStates,onFallback:state=>{if(state.selectionMask)return;releaseOverlayPublication(backend,state.id);this.mailbox.set(state);this.requestWork();}});}catch(error){backend.info.proxyUnavailable=String(error);}}this.instantJobLimit=16;this.workTimer=null;this.guardPreparing=false;backend.overlayHoldIds=new Set;backend.overlayDirty=new Map;this.performance={presentations:0,viewPresentations:0,renders:0,compositedTiles:0,compositedLayerPasses:0,supersededViews:0,samples:[]};}
 // Rebuild all mutable per-work objects. Keep the device, compiled
 // programs and dimension-independent scratch targets on this Worker.
 restartDocument(width,height,options){
  const b=this.backend,g=b.gl;
  if(this.disposed||this.inflight||this.historyPreparing||this.guardPreparing||this.document.count||
     this.document.jobs.length||this.strokeFrames.size||this.errors.length||b.pending||b.error||b.lost||
     b.viewSubmission||b.presentationHeld||!b.sparsePreview||g?.isContextLost())throw Error('Renderer cannot be handed off: '+JSON.stringify({
      disposed:this.disposed,inflight:this.inflight,history:this.historyPreparing,guard:this.guardPreparing,
      count:this.document.count,jobs:this.document.jobs.length,frames:this.strokeFrames.size,errors:this.errors.length,
      pending:!!b.pending,error:!!b.error,lost:!!b.lost,view:b.viewSubmission,held:b.presentationHeld,sparse:b.sparsePreview}));
  clearTimeout(this.workTimer);this.disposed=true;this.proxy?.destroy();
  b.imageHistory?.destroy();b.imageHistory=null;
  if(g){g.disable(g.SCISSOR_TEST);g.colorMask(true,true,true,true);if(b.viewFence)g.deleteSync(b.viewFence);b.viewFence=null;}
  b.clear();b.viewportCache.release();b.presentationPyramid.destroy();clearPreviewPool(b);
  for(const mask of b.layerMaskTextures?.keys()??[])releaseLayerMaskTextures(b,mask);
  for(const key of b.gradientMapTextures?.keys()??[])releaseGradientMapTexture(b,key);
  for(const [key,image] of b.images)if(key!=='default'){g?b.release(image):image.destroy();b.images.delete(key);}
  b.maskKeys=new WeakMap();b.surfaceStyles=new Map();b.setSurfaceStack(['default']);
  b.hasIsolation=false;b.paperOpacity=0;b.previewPressure=false;b.previewBytes=b.peakPreviewBytes=0;
  b.viewTransform=b.presentationView=b.lastSubmission=null;b.navigationPresentation=false;
  b.historyRejectedId=-1;b.historyOrder=[];b.historyReservedBytes=0;
  return GpuRenderer.attachBlank(b,width,height,options);
 }
 // Exercise the real layer program once, before any artwork exists.
 // All inputs are empty and the only output is the reusable scratch tile.
 static warmLayer(b){
  const g=b.gl;
  if(!g)return; // WebGPU pipeline creation is already awaited.
  g.bindVertexArray(b.vao);
  g.bindFramebuffer(g.FRAMEBUFFER,b.feedbackScratch[0].f);
  g.viewport(0,0,TILE,TILE);
  g.disable(g.SCISSOR_TEST);g.disable(g.DEPTH_TEST);
  g.enable(g.BLEND);g.blendEquation(g.FUNC_ADD);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
  b.use(b.committedLayer,compositionParams(b,'0,0',null,[]),{layer:b.zeroLayer});
  g.drawArrays(g.TRIANGLES,0,6);
  g.disable(g.BLEND);g.bindFramebuffer(g.FRAMEBUFFER,null);
 }
 static attachBlank(b,width,height,options){
  const g=b.gl;
  if(width!==b.width||height!==b.height){
   if(g){
    if(b.liveTarget)b.release(b.liveTarget);
    // A tiled worker can present empty paper straight from zeroLayer.
    // Never allocate and clear a document-sized target for a discarded draft.
    b.liveTarget=options.deferBlankTarget?null:b.surface(width,height,g.RGBA8,g.UNSIGNED_BYTE);
   }else{
    b.liveTarget.destroy();
    b.liveTarget=b.device.createTexture({size:[width,height],format:b.format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});
   }
   b.width=width;b.height=height;
  }
  return new GpuRenderer(b,width,height,options);
 }
 setSurfaceStack(surfaceKeys){if(!Array.isArray(surfaceKeys)||!surfaceKeys.length||new Set(surfaceKeys).size!==surfaceKeys.length||surfaceKeys.some(x=>typeof x!=='string'||!x))throw Error('invalid surface stack');if(this.backend.surfaceStack?.length===surfaceKeys.length&&surfaceKeys.every((key,i)=>key===this.backend.surfaceStack[i]))return;this.backend.setSurfaceStack(surfaceKeys);if(this.proxy?.footprints.size)this.proxy.fallback=true;else this.proxy?.invalidate();this.needsFrame=true;}
 setSurfaceStyles(styles){
  const b=this.backend;
  if(!b.sparsePreview)throw Error('Surface styles require the layered renderer');
  const previous=b.surfaceStyles??new Map(),partial=!Array.isArray(styles);
  if(partial&&(!Array.isArray(styles.patches)||styles.length!==previous.size))throw Error('Missing surface style snapshot');
  // Keep old maps immutable. History and retained display edges compare
  // the exact composite's map by identity, including during a live drag.
  const next=new Map(),seen=partial?new Set():next;
  if(partial){
   // Reorders can arrive before the first subsequent edit. Preserve map
   // iteration order too (paper lookup and retained composite keys).
   for(const id of styles.order??b.surfaceStack??previous.keys()){
    if(!previous.has(id)||next.has(id))throw Error('Invalid surface style order');
    next.set(id,previous.get(id));
   }
   if(next.size!==previous.size)throw Error('Incomplete surface style order');
  }
  const dirtySurfaces=new Set();
  let changed=previous.size!==styles.length,globalChange=false;
  for(const style of partial?styles.patches:styles){
   const {surfaceKey,visible,opacity,clipKey,white,isolation}=style;
   if(typeof surfaceKey!=='string'||seen.has(surfaceKey)||typeof visible!=='boolean'||!Number.isFinite(opacity)||opacity<0||opacity>1)throw Error('Invalid surface style');
   if(clipKey!==undefined&&typeof clipKey!=='string')throw Error('Invalid clipping source');
   const before=previous.get(surfaceKey);
   if(partial){
    if(!before)throw Error('Unknown surface style patch');
    seen.add(surfaceKey);
   }
   const keepMask=partial&&!Object.hasOwn(style,'mask'),keepBlend=partial&&!Object.hasOwn(style,'blend');
   const mask=keepMask?before.mask:style.mask;
   let blend=keepBlend?before.blend:style.blend;
   if(partial&&style.reuseEffectMask){
    if(!blend?.effect||!before.blend?.effect?.mask)throw Error('Missing effect mask');
    blend={...blend,effect:{...blend.effect,mask:before.blend.effect.mask}};
   }
   // Separate potentially megabyte-sized mask data from small slider
   // settings. Unchanged masks retain the worker's validated signature.
   const maskSignature=keepMask?before.maskSignature:mask?.enabled?JSON.stringify(mask):null;
   const effectMaskSignature=keepBlend||partial&&style.reuseEffectMask?before.effectMaskSignature:
    blend?.effect?.mask?JSON.stringify(blend.effect.mask):null;
   const blendTone=keepBlend?before.blendTone:blend?.tone||blend?.effect||blend?.gradientMap||blend?.adjustment?
    JSON.stringify([blend.tone,!!blend.tonePreview,blend.effect&&{...blend.effect,mask:null},blend.gradientMap,blend.adjustment]):null;
   const activeMask=maskSignature===before?.maskSignature?before.mask:maskSignature?mask:null;
   const isolationKey=isolation?.join(',')??'';
   const modified=!before||before.visible!==visible||before.opacity!==opacity||before.clipKey!==clipKey||before.mask!==activeMask||
    before.blend?.mode!==blend?.mode||before.blend?.space!==blend?.space||before.blend?.seed!==blend?.seed||before.blendTone!==blendTone||
    before.effectMaskSignature!==effectMaskSignature||before.white!==white||before.isolationKey!==isolationKey;
   if(modified){
    changed=true;dirtySurfaces.add(surfaceKey);
    if(white||before?.white||blend?.gradientMap||blend?.adjustment||before?.blend?.gradientMap||before?.blend?.adjustment||
       (before?.isolationKey??'')!==isolationKey)globalChange=true;
   }
   next.set(surfaceKey,{visible,opacity,clipKey,mask:activeMask,maskSignature,blend,blendTone,effectMaskSignature,white,isolation,isolationKey});
  }
  if(!changed)return;
  if(!partial)for(const [id,s] of previous)if(!next.has(id)){
   dirtySurfaces.add(id);
   if(s.white||s.isolationKey||s.blend?.gradientMap||s.blend?.adjustment)globalChange=true;
  }
  b.surfaceStyles=next;
  b.hasIsolation=[...next.values()].some(style=>style.isolation?.length);
  b.paperOpacity=[...next.values()].find(style=>style.white&&style.visible)?.opacity??0;
  const active=new Set([...next.values()].flatMap(style=>[style.mask,style.blend?.effect?.mask]));
  for(const mask of b.layerMaskTextures?.keys()??[])if(!active.has(mask))releaseLayerMaskTextures(b,mask);
  const maps=new Set([...next.values()].flatMap(style=>style.blend?.adjustment?[adjustmentKey(style.blend.adjustment)]:style.blend?.gradientMap?[gradientMapKey(style.blend.gradientMap)]:[]));
  for(const key of b.gradientMapTextures?.keys()??[])if(!maps.has(key))releaseGradientMapTexture(b,key);
  const previousStyles=[...previous.values()];
  if((b.paperOpacity||previousStyles.some(style=>style.white&&style.visible&&style.opacity))&&
     (maps.size||previousStyles.some(style=>style.blend?.gradientMap||style.blend?.adjustment)))
   for(let y=0;y<Math.ceil(b.height/TILE);y++)for(let x=0;x<Math.ceil(b.width/TILE);x++)b.dirtyConfirmed.add(x+','+y);
  // A clip source can affect a corresponding tile of a dependent layer.
  for(const style of [...next.values(),...previousStyles])if(style.clipKey&&dirtySurfaces.has(style.clipKey))globalChange=true;
  for(const t of b.tiles.values())if(globalChange||dirtySurfaces.has(t.surfaceKey))b.dirtyConfirmed.add(t.key);
  for(const v of b.previews.values())for(const key of v.keys)b.dirtyConfirmed.add(key);
  if(this.proxy?.footprints.size)this.proxy.fallback=true;else this.proxy?.invalidate();
  this.needsFrame=true;this.requestWork();
 }
 setSeamlessPreview(enabled){this.seamlessPreview=!!enabled;}
 clearSeamlessPreviews(id){
  // Every ordinary pen-up also calls this method. An absent wrap must
  // not put a no-op GL submission in front of the next pen-down.
  if(!this.wrapPreviews.has(id)&&!this.wrapCaches.has(id))return;
  for(const key of this.wrapPreviews.get(id)??[]){this.previewStates.delete(key);this.backend.retirePreview(key);}
  this.wrapPreviews.delete(id);this.wrapCaches.delete(id);this.needsFrame=true;
 }
 // A lost WebGL context reports CONTEXT_LOST_WEBGL only once. A later
 // getError() returning NO_ERROR cannot validate a restored projection.
 assertDeviceReady(){
  const b=this.backend;
  if(this.disposed||this.errors.length)throw Error(this.errors.join(';')||'Renderer stopped');
  if(b.error)throw b.error;
  if(b.lost||b.gl?.isContextLost())throw Error('GPU context lost');
 }
 // The worker has drained the old projection. Late preview callbacks may
 // still refer to an old input ID after its hidden state has been discarded.
 retireProjection(through){
  this.retiredStrokeId=through;
  for(const id of this.hiddenStrokeIds)if(id<=through){
   this.hiddenStrokeIds.delete(id);this.hiddenPreviewStates.delete(id);
   this.wrapPreviews.delete(id);this.wrapCaches.delete(id);
  }
 }
 // Visibility is revoked synchronously by stable stroke ID. Resource retirement
 // waits only for the already submitted batch, never for a canonical record.
 hideStrokePreview(id){
  if(id<=this.retiredStrokeId)return;
  const ids=[id,...(this.wrapPreviews.get(id)??[])];
  for(const key of ids){this.hiddenStrokeIds.add(key);const state=this.previewStates.get(key);if(state)this.hiddenPreviewStates.set(key,state);this.previewStates.delete(key);this.proxy?.cancel?.(key);this.previewCleanup.add(key);}
  this.proxy?.closeGuards?.();if(ids.includes(this.snapshot?.id))this.snapshot=null;if(ids.includes(this.mailbox.value?.id))this.mailbox.value=null;
  // A fully presented stroke has no temporary resources left. Its
  // history update will compose the changed tiles, so avoid an empty fence.
  const redraw=ids.some(key=>this.hiddenPreviewStates.has(key)||this.backend.previews?.has(key)||
    this.backend.overlayHoldIds?.has(key)||this.backend.overlayDirty?.has(key));
  this.flushHiddenPreviews();
  if(redraw){this.needsFrame=true;this.requestWork();}
 }
 flushHiddenPreviews(){if(this.inflight||this.guardPreparing)return;for(const id of this.previewCleanup)this.backend.retirePreview(id);this.previewCleanup.clear();}
 restoreStrokePreview(id){
  const state=this.hiddenPreviewStates.get(id);for(const key of [id,...(this.wrapPreviews.get(id)??[])]){this.hiddenStrokeIds.delete(key);this.hiddenPreviewStates.delete(key);this.previewCleanup.delete(key);}
  if(state){this.proxy?.resumeAfterHistory?.();this.setLive({...state,resetPreview:true});}
 }
 forgetStrokePreview(id){for(const key of [id,...(this.wrapPreviews.get(id)??[])]){this.hiddenPreviewStates.delete(key);this.hiddenStrokeIds.delete(key);releaseOverlayPublication(this.backend,key);}this.wrapPreviews.delete(id);this.wrapCaches.delete(id);}
 setLive(state){
  if(state.id<=this.retiredStrokeId||this.hiddenStrokeIds.has(state.id))return;
  if(this.strokeHandoff&&!this.inputStarts.has(state.id))this.inputStarts.set(state.id,{at:performance.now(),submitted:false});
  this.previewStates.set(state.id,{...state});
  if(this.seamlessPreview){
   if(state.resetPreview)for(const id of this.wrapPreviews.get(state.id)??[])this.backend.retirePreview(id);
   const source=state.stableSource??[];
   let cache=this.wrapCaches.get(state.id);
   if(!cache||cache.source!==source||cache.stableLen>source.length||state.resetPreview){
    cache={source,stableLen:0,bounds:{x0:Infinity,y0:Infinity,x1:-Infinity,y1:-Infinity},copies:new Map};
    this.wrapCaches.set(state.id,cache);
   }
   // Only new confirmed commands are scanned and translated. This avoids
   // O(total stroke length) work on every pen move near a seamless boundary.
   extendPreviewBounds(cache.bounds,source.slice(cache.stableLen));
   cache.stableLen=source.length;
   extendPreviewBounds(cache.bounds,state.commands??[]);
   const shifts=previewShifts(cache.bounds,this.document.width,this.document.height),active=[];
   for(const [dx,dy] of shifts){
    const name=dx+','+dy,rank=(dx>0?1:dx<0?2:0)+(dy>0?3:dy<0?6:0)-1;
    const id=this.strokeHandoff?state.id+(dx===0?0:dx>0?3:6)+(dy===0?0:dy>0?1:2):8_000_000+state.id*9+rank;
    let copy=cache.copies.get(name);
    if(!copy){copy={id,dx,dy,len:0,stable:[]};cache.copies.set(name,copy);}
    // Forced taper can replace existing commands after pointer-up.
    if(state.resetPreview||copy.len>source.length){copy.len=0;copy.stable=[];}
    for(let i=copy.len;i<source.length;i++)copy.stable.push(translatedCommand(source[i],dx,dy));
    copy.len=source.length;
    active.push(id);this.previewStates.set(id,previewTranslated(state,id,dx,dy,copy.stable));
   }
   this.wrapPreviews.set(state.id,active);
  }
  this.syncOverlayView();if(this.proxy)this.proxy.gpuWaitMs=this.lastGpuWork;
  if(this.proxy?.enqueue(state))this.backend.overlayHoldIds.add(state.id);
  // Never submit selection-limited feedback to the unmasked GPU renderer.
  if(state.selectionMask){this.requestWork();return;}
  this.mailbox.set(state);this.requestPreview();
 }
 // One deferred request consumes the newest notification after an input batch.
 // Do not launch a GPU submission for every coalesced input sample.
 requestWork(){if(!this.strokeHandoff)return this.requestPreview();if(this.disposed||this.inflight||this.previewRequested)return;this.previewRequested=true;const run=()=>{this.previewRequested=false;this.frame(performance.now());};if(this.proxy)this.workTimer=setTimeout(run,0);else queueMicrotask(run);}
 requestPreview(){if(this.strokeHandoff)return this.requestWork();if(this.disposed||this.inflight||this.previewRequested||!this.backend.immediatePreview||!foundationUnion(this.mailbox.value?.preset)||this.mailbox.value.finished)return;this.previewRequested=true;queueMicrotask(()=>{this.previewRequested=false;this.frame(performance.now());});}
 markEnded(id){
  this.ended.add(id);
  // Keep submitting small formal jobs immediately after pen-up so the next
  // gesture is never blocked behind an already-queued 16-tile GPU batch.
  // This is NOT a delay: formal work continues throughout this interval.
  this.releaseInteractiveUntil=performance.now()+(this.tiledPresentation?180:120);
 }

 presentView(now){
  if(!this.viewPending||this.backend.presentationHeld||this.inflight||this.guardPreparing)return false;
  const started=performance.now();
  try{if(this.backend.presentView&&!this.backend.presentView())return false;}catch(e){this.errors.push(e.message);this.disposed=true;this.inflight=false;return false;}
  if(!this.backend.presentView)this.backend.presentCurrent();
  this.viewPending=false;this.recordPresentation(now,started,'view');return true;
 }
 // Transform the already published canvas on the compositor, without issuing
 // GPU work behind an unfinished stroke or reading any pixels back to the CPU.
 reprojectView(){const canvas=this.backend.canvas,from=this.presentationView,to=this.backend.viewTransform;if(!canvas?.style||!from||!to)return false;
  if(![4,5,12,14].every(i=>from[i]===to[i])){canvas.style.transform='none';return false;}
  // CSS has already stretched the retained backing to the new layout size.
  // Undo that stretch before mapping its old screen coordinates to the new view.
  const [a,b,c,d,e,f]=viewAffine(from,to),x=from[2]/to[2],y=from[3]/to[3];
  canvas.style.transformOrigin='0 0';canvas.style.imageRendering=to[13]>.5?'pixelated':'auto';canvas.style.transform=`matrix(${[a*x,b*x,c*y,d*y,e,f].join(',')})`;return true;
 }
 recordPresentation(now,started,kind){const p=this.performance,sample={at:performance.now(),inputAt:this.viewRequestedAt??now,cpuMs:performance.now()-started,kind};if(kind==='view-transform'){p.viewTransforms=(p.viewTransforms??0)+1;if(this.performanceEnabled){(p.transformSamples??=[]).push(sample);if(p.transformSamples.length>240)p.transformSamples.shift();}this.onPresentation?.(sample);return;}this.presentationView=this.backend.viewTransform?.slice();this.reprojectView();p.presentations++;if(kind==='view')p.viewPresentations++;
  if(this.performanceEnabled){p.samples.push(sample);if(p.samples.length>240)p.samples.shift();}this.onPresentation?.(sample);
 }
 setPerformanceEnabled(enabled){if(this.performanceEnabled===!!enabled)return;this.performanceEnabled=!!enabled;this.performance.samples=[];this.performance.transformSamples=[];this.inputPreviewSamples=[];if(this.proxy){this.proxy.measure=!!enabled;this.proxy.metrics.samples=[];}}
 performanceSummary(){const p=this.performance,a=p.samples,intervals=a.slice(1).map((v,i)=>v.at-a[i].at),p95=values=>values.length?[...values].sort((x,y)=>x-y)[Math.ceil(values.length*.95)-1]:null;
  return {viewTransforms:p.viewTransforms??0,viewTransformP95Ms:p95((p.transformSamples??[]).map(x=>x.at-x.inputAt)),instantPreview:this.proxy?.summary()??null,previewSelection:this.proxy?.policy.summary()??{mode:'gpu',route:'gpu',reason:'CPU preview disabled'},scope:'submission-proxy; physical scanout and GPU execution time unmeasured',inputToPreviewSubmitP95Ms:p95(this.inputPreviewSamples.map(x=>x.submitMs)),inputToPreviewCompletionP95Ms:p95(this.inputPreviewSamples.map(x=>x.completeMs)),presentations:p.presentations,viewPresentations:p.viewPresentations,renders:p.renders,compositedTiles:p.compositedTiles,compositedLayerPasses:p.compositedLayerPasses,supersededViews:p.supersededViews,submissionFps:a.length>1?(a.length-1)*1000/(a.at(-1).at-a[0].at):null,frameIntervalP95Ms:p95(intervals),inputToSubmissionP95Ms:p95(a.filter(x=>x.kind==='view').map(x=>x.at-x.inputAt)),cpuSubmitP95Ms:p95(a.map(x=>x.cpuMs)),queueCompletionProxyMs:this.lastGpuWork,gpuExecutionMs:null,historyGpuReservedBytes:this.backend.imageHistory?.gpuBytes??this.backend.historyReservedBytes??0,historyGpuBudgetBytes:this.backend.historyBudget??HISTORY_GPU_BUDGET,historyBaseReuses:this.historyBaseReuses,historySupersededGpuJobs:this.historySupersededGpuJobs,historySupersededGpuCommands:this.historySupersededGpuCommands,tileHistory:this.backend.imageHistory?.summary()??null,historyCachedStrokes:this.backend.imageHistory?.patches.size??this.backend.historyPatches?.size??0,historyRetirementPeakBytes:this.backend.historyRetirementPeak??0,historyRetiredPendingBytes:(this.backend.historyRetired?.length??0)*TILE*TILE*4,occupiedGpuTiles:this.backend.tiles?.size??0,minificationBytes:this.backend.presentationPyramid?.bytes??0,minificationUpdates:this.backend.presentationPyramid?.updates??0,previewBytes:this.backend.previewBytes??0,previewBudgetBytes:this.backend.previewLimitBytes??PREVIEW_LIMIT,previewPressure:!!this.backend.previewPressure,previewDeferredFrames:this.backend.previewDeferredFrames??0,previewPoolBytes:this.backend.previewPoolBytes??0,peakPreviewBytes:this.backend.peakPreviewBytes??0,viewportCacheBytes:this.backend.viewportCache?.bytes??0,viewportCacheBudgetBytes:this.backend.viewportCache?.budget??0,screenShadedPixels:this.backend.viewportCache?.shadedPixels??0,screenCopiedPixels:this.backend.viewportCache?.copiedPixels??0,screenCacheHits:this.backend.viewportCache?.hits??0,formalJobs:this.document.jobs.length,formalBatchLimit:this.instantJobLimit,formalSubmitCpuMs:this.lastFormalSubmitCpuMs??0,formalCommands:this.document.count,formalCommandsPruned:this.document.formalCommandsPruned};
 }
 frame(now){if(this.disposed)return false;if(this.backend.poll?.()===true)this.finishSubmission?.();
 // View input has its own bounded presentation lane. Never attach an old
 // stroke's compute/composition batch to the first response to pan/zoom/rotate.
 if(this.viewPending&&!this.backend.presentationHeld){const presented=this.presentView(now);this.syncOverlayView();return presented;}
 this.flushHiddenPreviews();this.syncOverlayView();
 if(this.inflight||this.guardPreparing||this.cancellingStroke||this.historyPreparing)return false;
 // Spill pressure bounds new authoritative snapshots, never live GPU feedback.
 const historyPressure=!!this.backend.imageHistory?.pressure;
 if(historyPressure){this.backend.imageHistory.schedule();this.workTimer=setTimeout(()=>this.requestWork(),0);}
 if(!this.tiledPresentation&&this.navigationActive&&!this.backend.presentationHeld)return false;
 // A blocked view submission must not be followed by another formal batch.
 // Keep the lane free between gesture events as well, until a short quiet gap.
 if(!this.tiledPresentation&&this.strokeHandoff&&!this.backend.presentationHeld&&performance.now()<(this.navigationUntil??0)&&this.document.jobs.length&&(!this.snapshot||this.snapshot.finished)&&!this.mailbox.value)return false;
 const latest=this.mailbox.take();if(latest?.resetPreview&&!this.backend.sparsePreview)this.backend.retirePreview(latest.id);if(latest)this.snapshot=latest;
 // Keep the measured batch bound after pointerup too. Empty preview frames
 // must not ramp it to 128 before the first long formal submission.
 const instant=!!this.proxy?.ready&&!this.proxy.fallback&&(!this.snapshot||this.proxy.canUse(this.snapshot.preset,this.snapshot.surfaceKey,this.snapshot.id)),active=!!this.snapshot&&!this.snapshot.finished,catchup=!!this.backend.previewPressure;
 // Bound work before submitting it; an already submitted GPU batch cannot be
 // preempted. CPU-to-GPU transitions still drain completely under their guard.
 const cooperativeGpu=!!(this.strokeHandoff&&this.proxy&&!this.backend.gl&&this.backend.device&&!this.proxy.footprints.size&&this.backend.viewportCache?.enabled&&this.backend.canvas.width*this.backend.canvas.height*4<=this.backend.viewportCache.budget);
 this.backend.previewTileBudget=cooperativeGpu?(this.gpuPreviewTileLimit??8):Infinity;
 const firstGpuPreview=cooperativeGpu&&!instant&&!catchup&&latest&&!this.inputStarts.get(latest.id)?.submitted;
 const fallbackLimit=cooperativeGpu&&!catchup&&!this.backend.presentationHeld&&!this.document.jobs[0]?.commit?16:catchup||this.backend.presentationHeld||!this.snapshot||this.snapshot.finished?128:this.handoffJobLimit;
 const interactiveFormal=this.tiledPresentation&&(this.gestureActive||active||performance.now()<(this.releaseInteractiveUntil??0));
 // A rapid sequence never leaves the release window. Give it a bounded
 // catch-up lane, scaled down on slow submissions. Preserve the one-job
 // first response during gestures. At pen-up keep small coverage jobs
 // and their matching tile commits in the same command buffer.
 const queued=this.ended.size,behind=queued>=3||this.document.count>=2048;
 const capacity=this.lastGpuWork>48?4:this.lastGpuWork>24?8:queued>=4?24:12;
 const interactiveLimit=this.gestureActive?1:behind?(active?Math.min(queued>=4?8:4,capacity):capacity):
   queued&&!active?Math.min(8,capacity):1;
 const idleBacklog=this.tiledPresentation&&!interactiveFormal&&this.document.jobs.length>512;
 const releaseLimit=this.tiledPresentation?(interactiveFormal?interactiveLimit:idleBacklog?24:this.lastGpuWork>48?4:this.lastGpuWork>24?8:16):performance.now()<(this.releaseInteractiveUntil??0)?1:Infinity;
 // Count pixel-command work as well as tiles; one wide, textured brush can
 // make four document tiles much more expensive than four thin pencil tiles.
 const formalWorkBudget=this.tiledPresentation?(interactiveFormal?Math.min(524288,65536*interactiveLimit):idleBacklog?1200000:this.lastGpuWork>48?240000:640000):Infinity;
 // Compose the previous finished strokes at the start of the next
 // submission when its whole first stroke fits. Only split jobs need
 // an extra presentation fence to avoid delaying earlier receipts.
 const checkpoint=this.tiledPresentation&&!catchup&&this.strokeFrames.size>0&&this.document.jobs[0]?.commit===false&&
  !this.backend.overlayDirty.size&&this.document.jobs[0].offset===0&&this.ended.size>=3;
 let jobs=historyPressure||firstGpuPreview?[]:instant?boundedFormalJobs(this.document,Math.min(formalWorkBudget,active?1000000:2000000),Math.min(this.instantJobLimit,releaseLimit)):this.strokeHandoff?boundedFormalJobs(this.document,Math.min(formalWorkBudget,this.snapshot&&!this.snapshot.finished&&!catchup?1_000_000:2_000_000),Math.min(fallbackLimit,releaseLimit)):(this.confirmDelay<=0||now-this.lastConfirmed>=this.confirmDelay)?this.document.peekMany(this.snapshot&&!this.snapshot.finished?(this.lastGpuWork>32||this.snapshot.preset?.__foundation?.coverageUnion||(this.backend.immediatePreview&&foundationUnion(this.snapshot.preset))?0:1):this.formalQuantum):[];
 // A solid mark has two cheap jobs per tile (MAX coverage, commit).
 // Fit a small finished mark in a single submission within the same
 // pixel budget. Never borrow capacity across marks or during gestures.
 if(jobs.length&&this.backend.gl&&this.tiledPresentation&&instant&&!active&&!this.gestureActive&&
    !catchup&&queued===1&&this.document.jobs.length>jobs.length&&this.document.jobs.length<=16&&
    this.document.jobs.at(-1).id===jobs[0].id&&continuous(jobs[0].preset)&&this.document.count<=128){
  const complete=boundedFormalJobs(this.document,formalWorkBudget,16);
  if(complete.at(-1)?.commit&&complete.at(-1).key===this.document.jobs.at(-1).key&&
     complete.every(j=>j.id===jobs[0].id))jobs=complete;
 }
 jobs=boundHistoryCopies(this.backend,jobs);
 if(checkpoint&&jobs.length){
  const id=jobs[0].id,last=jobs.findLast(j=>j.id===id);
  const index=last.commit?this.document.jobs.findIndex(j=>j.id===id&&j.commit&&j.key===last.key):-1;
  if(index<0||this.document.jobs[index+1]?.id===id)jobs=[];
 }
 // Keep the original job order (including each before/after history copy).
 // Prefer a whole prefix over a partial next stroke: a partially written
 // overlay prevents publishing the entire group. Large first strokes split.
 if(this.tiledPresentation&&jobs.length>1&&this.ended.size>1){
  jobs=publicationBatch(jobs,this.document.jobs,this.ended,this.gestureActive?1:4);
 }
 const job=jobs[0]??null;if((!latest||instant)&&!job&&!this.needsFrame&&!(this.backend.dirtyConfirmed?.size&&!catchup))return this.presentView(now);if(!this.tiledPresentation&&this.proxy?.footprints.size&&!this.proxy.guards.length&&(this.proxy.fallback||[...this.strokeFrames.keys()].some(id=>this.proxy.footprints.has(id)))){
  this.presentView(now);this.guardPreparing=true;this.proxy.protect().then(()=>{this.guardPreparing=false;this.needsFrame=true;this.requestWork();}).catch(error=>{this.guardPreparing=false;this.errors.push('Overlay transition: '+error.message);this.disposed=true;});return false;
  }this.needsFrame=false;const s=this.snapshot;this.inflight=true;
  try{const submittedAt=performance.now(),submission=++this.submissionNumber,proxyEpoch=this.proxy?.epoch,firstInputs=[];if(this.strokeHandoff)for(const id of new Set([...this.previewStates.keys(),...this.strokeFrames.keys()])){const input=this.inputStarts.get(id);if(input&&!input.submitted){input.submitted=true;firstInputs.push(input);}}let finished=false,presentationReady=true,fallbackRendered=false,cpuSubmitMs=0,submissionGpuStates=[];this.performance.renders++;const initialDirty=this.backend.dirtyConfirmed?.size??0;
   const finish=()=>{if(finished||this.disposed)return;finished=true;this.finishSubmission=null;const end=performance.now();if(presentationReady&&!this.backend.presentationHeld&&this.backend.lastSubmission?.presentationSubmitted!==false)for(const state of submissionGpuStates){const tip=state.inputTip??state.tip;const choice=this.proxy?.policy.choices.get(state.id);if(!state.finished&&tip&&choice&&choice.lastGpuInputAt!==tip.t){choice.lastGpuInputAt=tip.t;this.proxy.policy.observe(state.id,'gpu',{latency:Math.max(0,end-tip.t),cpuMs:cpuSubmitMs,queueMs:end-submittedAt,bytes:this.backend.previewBytes??0});}}if(presentationReady&&!this.backend.presentationHeld&&this.backend.lastSubmission?.presentationSubmitted!==false)this.proxy?.fallbackPresented(submittedAt,proxyEpoch,fallbackRendered);if(this.performanceEnabled)for(const input of firstInputs){this.inputPreviewSamples.push({submitMs:submittedAt-input.at,completeMs:end-input.at});if(this.inputPreviewSamples.length>1200)this.inputPreviewSamples.shift();}for(const j of jobs){this.document.complete(j);if(j.t!==null)this.confirmedTime=Math.max(this.confirmedTime,j.commands.at(-1)?.[20]??0);}if(this.strokeHandoff)for(const [id,frame]of this.strokeFrames)if(frame<=submission&&presentationReady&&(!this.proxy?.footprints.get(id)?.size||this.backend.lastSubmission?.presentationSubmitted!==false)&&(!this.proxy||proxyEpoch===this.proxy.epoch)){this.strokeFrames.delete(id);this.presentedStrokes.add(id);this.inputStarts.delete(id);this.proxy?.presented(id,proxyEpoch);}if(job)this.lastConfirmed=end;const work=end-submittedAt;this.lastGpuWork=work;if(instant&&jobs.length){const cpuLimit=cpuSubmitMs>12?Math.max(4,Math.floor(jobs.length*12/cpuSubmitMs)):this.instantJobLimit+2;this.instantJobLimit=Math.min(active?64:128,cpuLimit,work>48?Math.max(4,Math.floor(this.instantJobLimit*.7)):this.instantJobLimit+2);}this.formalQuantum=work>50?Math.max(1,Math.floor(this.formalQuantum/2)):work<34?Math.min(8,this.formalQuantum+1):this.formalQuantum;
   if(s&&s.tip){const m={stage:'gpu-complete-proxy',revision:s.revision,completedAt:end,inputAge:end-s.tip.t,latestInputAge:end-(s.inputTip??s.tip).t,tip:{...s.tip},previewTip:{...(s.previewTip??s.tip)},previewQueueAge:this.mailbox.value?.tip?Math.max(0,end-(this.mailbox.value.inputTip??this.mailbox.value.tip).t):0,oldestQueueAge:Number.isFinite(this.document.oldestTime)?Math.max(0,end-this.document.oldestTime):0,confirmedLag:Math.max(0,(s.inputTip??s.tip).t-Math.min(this.document.knownTime,this.document.oldestTime)),obsoletePreviewCount:this.mailbox.obsolete+(this.backend.obsoleteFinished??0),formalJobs:this.document.jobs.length,inFlightSubmissions:1,gpuWorkMs:work,...(this.backend.lastSubmission?{submission:{...this.backend.lastSubmission}}:{})};this.completions.push(m);if(this.tiledPresentation&&!this.performanceEnabled){if(this.completions.length>4)this.completions.shift();}else if(this.completions.length>24000)this.completions.splice(0,12000);this.onComplete?.(m);}for(const j of jobs)if(j.commit&&this.ended.has(j.id)&&!this.document.jobs.some(q=>q.id===j.id)){releaseOverlayPublication(this.backend,j.id);this.backend.retirePreview(j.id);this.previewStates.delete(j.id);this.ended.delete(j.id);if(this.strokeHandoff)this.strokeFrames.set(j.id,submission+1);if(this.snapshot?.id===j.id)this.snapshot=null;}
   // Preserve a newer zoom/pan/rotation invalidation issued while GPU work was in flight.
   this.inflight=false;this.onContentReady?.();this.backend.imageHistory?.schedule();this.needsFrame=this.needsFrame||!!job||!!this.backend.previewGpuPending||this.strokeFrames.size>0;this.requestWork();};
   this.finishSubmission=finish;const states=[...this.previewStates.values()].sort((a,b)=>a.id-b.id),gpuStates=states.filter(state=>!this.proxy?.canUse(state.preset,state.surfaceKey,state.id));this.backend.independentPreviewIds=new Set(this.proxy?states.filter(state=>this.proxy.canUse(state.preset,state.surfaceKey,state.id)).map(state=>state.id):[]);if(this.proxy?.fallback)for(const id of [...this.backend.overlayHoldIds])releaseOverlayPublication(this.backend,id);for(const state of states)if(this.proxy?.canUse(state.preset,state.surfaceKey,state.id)&&this.backend.previews.has(state.id))this.backend.retirePreview(state.id);fallbackRendered=!!this.proxy?.fallback;submissionGpuStates=gpuStates;const pending=this.backend.render(s,jobs,gpuStates);cpuSubmitMs=performance.now()-submittedAt;if(jobs.length)this.lastFormalSubmitCpuMs=cpuSubmitMs;presentationReady=!this.backend.presentationHeld;if(this.backend.lastSubmission?.previewDeferred){presentationReady=false;for(const input of firstInputs)input.submitted=false;firstInputs.length=0;}this.performance.compositedTiles+=this.backend.lastSubmission?.compositedTiles??initialDirty;this.performance.compositedLayerPasses+=this.backend.lastSubmission?.compositedLayerPasses??0;
   if(!this.backend.presentationHeld){this.viewPending=false;if(this.backend.lastSubmission?.presentationSubmitted!==false)this.recordPresentation(now,submittedAt,'content');}
   Promise.resolve(pending).then(finish).catch(e=>{this.errors.push(e.message);this.inflight=false;this.disposed=true;});return true;
  }catch(e){this.errors.push(e.message);this.inflight=false;this.disposed=true;return false;}
 }
 async waitStroke(ids){const start=performance.now(),epoch=this.navigationEpoch;while(ids.some(id=>!this.presentedStrokes.has(id))){if(epoch!==this.navigationEpoch||ids.some(id=>this.supersededStrokes?.has(id))){for(const id of ids)this.supersededStrokes?.delete(id);return {superseded:true};}if(this.errors.length||this.disposed)throw Error(this.errors.join(';')||'Renderer stopped');if(performance.now()-start>120000)throw Error('Stroke GPU completion timeout');await new Promise(resolve=>requestAnimationFrame(resolve));this.frame(performance.now());}for(const id of ids)this.presentedStrokes.delete(id);if(ids.some(id=>this.hiddenStrokeIds.has(id)))return {superseded:true};}
 async drain(finalFrame=true){const start=performance.now();while(this.inflight||this.guardPreparing||this.document.jobs.length){if(this.errors.length)throw Error(this.errors.join(';'));if(performance.now()-start>120000)throw Error('confirmed renderer drain timeout '+JSON.stringify({jobs:this.document.jobs.length,count:this.document.count,inflight:this.inflight,guard:this.guardPreparing,historyPreparing:this.historyPreparing,head:this.document.jobs[0]&&{id:this.document.jobs[0].id,commit:this.document.jobs[0].commit,offset:this.document.jobs[0].offset,commands:this.document.jobs[0].commands.length},history:this.backend.imageHistory?.summary(),strokeFrames:this.strokeFrames.size}));await new Promise(r=>requestAnimationFrame(r));this.frame(performance.now());}if(finalFrame){this.needsFrame=true;this.frame(performance.now());while(this.inflight||this.guardPreparing){await new Promise(r=>requestAnimationFrame(r));this.backend.poll?.();}}if(this.errors.length)throw Error(this.errors.join(';'));}
 async read(surfaceKey='default'){await this.drain();return this.backend.read(surfaceKey);}
 /** Read only one 128px raster tile for bounded-memory thumbnails. The caller
  * must have completed drain() before a sequence of tile reads. */
 async readTile(surfaceKey='default',key='0,0'){
  if(this.inflight||this.guardPreparing||this.document.jobs.length)await this.drain();
  return this.backend.readTile(surfaceKey,key);
 }
 async cancelStroke(id){
  if(this.ended.has(id))throw Error('cannot cancel an ended stroke');
  if(this.cancellingStroke)throw Error('stroke cancellation already pending');
  this.cancellingStroke=true;
  const copies=this.wrapPreviews.get(id)??[],started=performance.now();
  // Handoff strokes have no strict work before publication. A first finger
  // cancelled by a gesture must not join an unrelated stroke's GPU barrier.
  const ownsResources=!this.strokeHandoff||[id,...copies].some(key=>this.document.touched.has(key)||this.backend.previews?.has(key));
  this.proxy?.cancel(id);releaseOverlayPublication(this.backend,id);this.previewStates.delete(id);this.inputStarts.delete(id);for(const copy of copies)this.previewStates.delete(copy);
  if(this.mailbox.value?.id===id)this.mailbox.value=null;if(this.snapshot?.id===id)this.snapshot=null;
  try{
   // A submitted batch still owns its queued jobs/resources. Acknowledge it before
   // deleting remaining jobs. View-only frames remain available during this wait.
   while(ownsResources&&(this.inflight||this.guardPreparing)){if(this.disposed||this.errors.length)throw Error(this.errors.join(';')||'renderer disposed');if(performance.now()-started>120000)throw Error('stroke cancellation GPU timeout');await new Promise(resolve=>requestAnimationFrame(resolve));this.frame(performance.now());}
   if(ownsResources){const {surfaceKey,keys}=this.document.cancel(id);this.backend.cancelStroke(id,keys,surfaceKey);}
   this.backend.retirePreview(id);for(const copy of copies)this.backend.retirePreview(copy);
   this.wrapPreviews.delete(id);this.wrapCaches.delete(id);this.needsFrame=true;
  }finally{this.cancellingStroke=false;}
  if(this.strokeHandoff)this.requestWork();else await this.drain();
 }
 async reset(){this.proxy?.suspend();await this.drain();this.document.reset();this.backend.overlayHoldIds?.clear();this.backend.overlayDirty?.clear();this.backend.clear();this.snapshot=null;this.mailbox.value=null;this.ended.clear();this.inputStarts.clear();this.strokeFrames.clear();this.presentedStrokes.clear();this.previewStates.clear();this.hiddenStrokeIds.clear();this.hiddenPreviewStates.clear();this.previewCleanup.clear();this.confirmedTime=0;this.needsFrame=true;}
 async rebuildTiles(keys,entries,surfaceKey='default'){await this.drain(false);const filter=new Set(keys);if(!filter.size)return;this.backend.setPresentationHeld(true);let complete=false;try{this.backend.invalidateTiles(filter,surfaceKey);this.needsFrame=true;for(const entry of entries){this.document.append(entry.id,entry.preset,entry.commands,filter,surfaceKey);this.document.end(entry.id,entry.preset,surfaceKey);}await this.drain();complete=true;}finally{this.backend.setPresentationHeld(false);}if(complete)await this.backend.presentCurrent();}
 async prepareHistory(){
  this.proxy?.suspend();this.historyPreparing=true;const started=performance.now();
  while(this.inflight||this.guardPreparing){if(this.errors.length||this.disposed||performance.now()-started>120000)throw Error('History submission wait failed');await new Promise(resolve=>requestAnimationFrame(resolve));this.frame(performance.now());}
 }
 refreshHistoryPreviews(){this.proxy?.resumeAfterHistory?.();for(const state of this.previewStates.values())if(!this.hiddenStrokeIds.has(state.id))this.proxy?.enqueue?.(state);}
 resumeHistory(){this.historyPreparing=false;this.refreshHistoryPreviews();this.requestWork();}
 async discardImageHistoryPending(steps){
  if(this.inflight||this.guardPreparing||!this.historyPreparing)throw Error('Image history must acknowledge submitted work before interruption');
  const pending=new Set(this.document.jobs.map(j=>j.id)),ids=new Set(steps.filter(p=>p.direction==='undo'&&(pending.has(p.id)||this.ended.has(p.id)||this.strokeFrames.has(p.id))).map(p=>p.id));if(!ids.size)return {jobs:0,commands:0};
  const b=this.backend,h=b.imageHistory;this.supersededStrokes??=new Set;
  const visualIds=new Set(ids);for(const id of ids)for(const copy of this.wrapPreviews.get(id)??[])visualIds.add(copy);
  for(const id of ids){if(pending.has(id))h.interrupt(id);this.supersededStrokes.add(id);this.strokeFrames.delete(id);this.presentedStrokes.delete(id);this.inputStarts.delete(id);this.ended.delete(id);}
  for(const id of visualIds){this.proxy?.cancel(id);releaseOverlayPublication(b,id);this.previewStates.delete(id);this.hiddenPreviewStates.delete(id);this.wrapPreviews.delete(id);this.wrapCaches.delete(id);b.retirePreview(id);}
  if(visualIds.has(this.snapshot?.id))this.snapshot=null;if(visualIds.has(this.mailbox.value?.id))this.mailbox.value=null;
  const removed=this.document.discardHistory(ids);this.historySupersededGpuJobs+=removed.jobs;this.historySupersededGpuCommands+=removed.commands;
  // Coverage scratch is not the authoritative layer. Committed subsets are
  // restored atomically by TileHistory, never deleted or replayed here.
  let slice=performance.now();for(const t of b.tiles.values())if(ids.has(t.active)){
   for(const image of t.stroke??[])releaseHistoryImage(b,image);t.stroke=null;t.active=null;t.preset=t.previousPreset??t.preset;delete t.previousPreset;
   if(performance.now()-slice>=4){await historyYield();slice=performance.now();}
  }
  return removed;
 }
 discardPendingForHistory(entries,allRemoved){
  if(this.inflight||this.guardPreparing)throw Error('History preparation still owns an active submission');const discarded=this.document.jobs.length>0,ids=entries.map(p=>p.id),wanted=new Set(ids),pending=new Set(this.document.jobs.map(j=>j.id));
  const baseReused=discarded&&allRemoved&&pending.size===wanted.size&&[...this.backend.tiles.values()].every(t=>!wanted.has(t.committedId));
  // Before any pending stroke reaches a layer commit, completed layer images
  // already ARE the requested base. Only its scratch coverage must be discarded.
  if(baseReused){for(const entry of entries)this.backend.cancelStroke(entry.id,entry.keys,entry.surfaceKey);this.historyBaseReuses+=ids.length;}
  if(discarded){this.historySupersededGpuJobs+=this.document.jobs.length;this.historySupersededGpuCommands+=this.document.count;this.document.reset();this.backend.overlayHoldIds?.clear();this.backend.overlayDirty?.clear();this.dropHistory(ids);for(const id of this.backend.previews.keys())this.backend.retirePreview(id);this.previewStates.clear();this.snapshot=null;this.mailbox.value=null;this.wrapPreviews.clear();this.wrapCaches.clear();}
  // Old completion waiters observe explicit supersession, never a fake GPU finish.
  this.navigationEpoch++;this.ended.clear();this.strokeFrames.clear();this.presentedStrokes.clear();this.inputStarts.clear();this.historyPreparing=false;return {discarded,baseReused};
 }
 async applyHistory(steps){
  if(this.backend.imageHistory)return this.applyImageHistory(steps);
  await this.drain(false);if(!canApplyHistory(this.backend,steps))return false;
  if(!steps.length&&!this.needsFrame&&!this.backend.dirtyConfirmed?.size)return true;
  this.backend.pendingHistory=steps;this.needsFrame=true;await this.drain();return true;
 }
 async applyImageHistory(steps){
  const b=this.backend,h=b.imageHistory;if(!steps.length&&!b.dirtyConfirmed.size)return true;this.historyPreparing=true;
  // Ended CPU feedback/guards belong to the old view and may not outlive a
  // history publication. Completion was drained before this point.
  for(const step of steps)if(step.direction==='undo'&&!this.hiddenStrokeIds.has(step.id))this.hideStrokePreview(step.id);this.proxy?.closeGuards?.();this.proxy?.suspend();
  const started=performance.now();let held=false,prepared;
  try{
   const plan=await h.prepare(steps);if(!plan)return false;prepared=plan;
   const keys=new Set(b.dirtyConfirmed);for(const {q}of plan.staged)keys.add(q.slice(q.indexOf('\u0000')+1));
   // No image read can fail after this point. Stage in existing layer slots;
   // hold all presentation while the final dirty union is composed in slices.
   b.setPresentationHeld(true);held=true;
   const submitted=b.historyComposite?.(steps,keys);
   h.publish(plan);b.dirtyConfirmed.clear();
   // An installed pair is already the exact result of the blend program.
   // GL orders the subimage write with all subsequent readers and draws.
   // The host still requires its own matching presentation receipt.
   if(submitted?.restore){
    submitted.restore();submitted();
   }
   const all=submitted?.restore?[]:[...keys];let limit=32;for(let offset=0;offset<all.length;){
    const batch=all.slice(offset,offset+limit);offset+=batch.length;for(const key of batch)b.dirtyConfirmed.add(key);
    const submittedAt=performance.now();let done=false,error;const pending=Promise.resolve(b.render(null,[],[])).then(()=>{done=true;},e=>{error=e;done=true;});const cpuMs=performance.now()-submittedAt;
    // A validated previous display can be shown while the same layer
    // versions are being composed. Still wait for real GPU completion.
    if(offset===all.length)submitted?.();
    const waitStarted=performance.now();while(!done){await historyYield();b.poll?.();if(performance.now()-waitStarted>30000)throw Error('History composition GPU timeout');}await pending;if(error)throw error;
    this.performance.renders++;this.performance.compositedTiles+=b.lastSubmission?.compositedTiles??0;this.performance.compositedLayerPasses+=b.lastSubmission?.compositedLayerPasses??0;
    limit=Math.max(8,Math.min(64,Math.floor(batch.length*4/Math.max(.5,cpuMs))));
    if(offset<all.length)await historyYield();
   }
   b.setPresentationHeld(false);held=false;this.syncOverlayView();await b.presentCurrent();this.viewPending=false;
   this.recordPresentation(performance.now(),started,'history');
   // This exact composite also publishes already deposited retained strokes.
   // Their old frame markers must not demand an intermediate canceled picture.
   for(const id of [...this.strokeFrames.keys()])if(!this.document.jobs.some(j=>j.id===id)){this.strokeFrames.delete(id);this.presentedStrokes.add(id);this.inputStarts.delete(id);this.proxy?.presented?.(id,this.proxy.epoch);}
   this.needsFrame=this.document.jobs.length>0||!!b.previewGpuPending||this.strokeFrames.size>0;this.onContentReady?.();return true;
  }finally{if(held)b.setPresentationHeld(false);h.complete(prepared);this.historyPreparing=false;h.schedule();}
 }
 async rebuildTileGroups(groups){
  await this.drain(false);this.backend.setPresentationHeld(true);this.backend.deferredHistoryDirty=new Set;let complete=false;
  try{for(const {keys,entries,surfaceKey}of groups){const filter=new Set(keys);if(!filter.size)continue;this.backend.invalidateTiles(filter,surfaceKey);for(const entry of entries){this.document.append(entry.id,entry.preset,entry.commands,filter,surfaceKey);this.document.end(entry.id,entry.preset,surfaceKey);}}this.needsFrame=true;await this.drain(false);
   for(const key of this.backend.deferredHistoryDirty)this.backend.dirtyConfirmed.add(key);this.backend.deferredHistoryDirty=null;await this.drain();complete=true;}
  finally{if(this.backend.deferredHistoryDirty)for(const key of this.backend.deferredHistoryDirty)this.backend.dirtyConfirmed.add(key);this.backend.deferredHistoryDirty=null;this.backend.setPresentationHeld(false);}if(complete)await this.backend.presentCurrent();
 }
 async undoCommit(id){await this.drain(false);if(this.backend.imageHistory)return this.applyImageHistory([{id,direction:'undo'}]);const ok=await this.backend.undoCommit(id);if(!ok)return false;this.needsFrame=true;await this.drain();return true;}
 async redoCommit(id){await this.drain(false);if(this.backend.imageHistory)return this.applyImageHistory([{id,direction:'redo'}]);const ok=await this.backend.redoCommit(id);if(!ok)return false;this.needsFrame=true;await this.drain();return true;}
 dropHistory(ids){this.backend.dropHistory(ids);}
 destroy(){clearTimeout(this.workTimer);this.proxy?.destroy();if(this.backend.sparsePreview)destroySparse(this.backend);this.disposed=true;this.wrapPreviews.clear();this.wrapCaches.clear();this.backend.destroy();}
 setNavigationActive(value){const active=!!value;if(this.navigationActive===active)return;this.navigationActive=active;this.backend.navigationPresentation=active;this.navigationUntil=performance.now()+80;this.proxy?.setNavigationActive?.(active);if(!active){if(this.backend.viewTransform)this.viewPending=true;this.needsFrame=true;this.requestWork();}}
 syncOverlayView(){if(this.overlayViewPending){const view=this.overlayViewPending;this.overlayViewPending=null;this.proxy?.setView(view);}}
 setViewTransform(values){const previous=this.backend.viewTransform;if(previous&&previous.length===values.length&&values.every((v,i)=>v===previous[i]))return;
  if(this.viewPending)this.performance.supersededViews++;this.backend.setViewTransform(values);this.overlayViewPending=values.slice();this.navigationUntil=performance.now()+80;this.viewPending=true;this.viewRequestedAt=performance.now();
  if(this.reprojectView()){this.recordPresentation(this.viewRequestedAt,this.viewRequestedAt,'view-transform');this.syncOverlayView();}}
 get info(){return this.backend.info;}
}
// Submit the layer shaders in the same batch as the stroke programs.
// No second round trip for linking after creating the framebuffer pool.
function linkLayerPrograms(b){
  b.committedLayer=b.program(S.glDisplayVertex,S.glCommittedLayer);
  b.feedbackCompose=b.program(S.glFeedbackComposeVertex,S.glFeedbackCompose);b.feedbackContinue=b.program(S.glFeedbackComposeVertex,S.glFeedbackContinue);b.feedbackTile=b.program(S.glDisplayVertex,S.glFeedbackTile.replace('result=vec4(color.rgb*color.a,color.a);','result=vec4(color.rgb*color.a,color.a)*params[7].w*clipCoverage(q)*shapeCoverage(q);'));b.feedbackDirect=b.program(S.glDisplayVertex,S.glFeedbackDirect.replace('result=vec4(d.rgb*d.a,d.a);','result=vec4(d.rgb*d.a,d.a)*params[7].w*clipCoverage(q)*shapeCoverage(q);'));
}
// Layer order affects a pixel only where the ordered list of physical
// sources changes. Compare it at occupied coordinates. This also handles
// an arbitrary permutation, inserting empty rows and deleting nonempty
// rows without touching a large unrelated background.
function orderSurfaces(b,keys){
 const previous=b.surfaceStack;
 b.surfaceStack=[...keys];
 b.layered=!!b.sparsePreview||!(keys.length===1&&keys[0]==='default');
 b.archiveIds.clear();b.archivedThrough=-1;
 if(!b.tiles.size&&!b.previews.size&&!b.paintTiles?.size)return;
 // Virtual adjustment layers can contribute without any physical tile.
 // Never infer an overlap from the live inventory during a paint/preview.
 if(!previous||!b.sparsePreview||b.previews.size||b.paintTiles?.size||b.hasIsolation||
    [...b.surfaceStyles?.values()??[]].some(s=>s.clipKey||s.blend?.gradientMap||s.blend?.adjustment)){
  for(const t of b.tiles.values())b.dirtyConfirmed.add(t.key);
  for(const v of b.previews.values())for(const key of v.keys??[])b.dirtyConfirmed.add(key);
  for(const t of b.paintTiles?.values()??[])b.dirtyConfirmed.add(t.key);
  return;
 }
 const rank=new Map(keys.map((key,i)=>[key,i])),bySurface=new Map();
 for(const t of b.tiles.values()){
  if(!rank.has(t.surfaceKey)){
   if(previous.includes(t.surfaceKey))b.dirtyConfirmed.add(t.key);
   continue;
  }
  let cells=bySurface.get(t.surfaceKey);
  if(!cells)bySurface.set(t.surfaceKey,cells=[]);
  cells.push(t.key);
 }
 const top=new Map();
 for(const id of previous){
  const cells=bySurface.get(id);
  if(!cells)continue;
  const at=rank.get(id);
  // The new ranks must be strictly increasing in old painter order.
  for(const key of cells){
   if(top.get(key)>at)b.dirtyConfirmed.add(key);
   top.set(key,at);
  }
  bySurface.delete(id);
 }
 for(const cells of bySurface.values())for(const key of cells)b.dirtyConfirmed.add(key);
}

class WebGlBackend {
 constructor(canvas,width,height,desynchronized=true,sparse=false,tiled=false){this.tiledPresentation=tiled;this.sparsePreview=sparse;this.immediatePreview=true;this.canvas=canvas;this.width=width;this.height=height;this.presentationHeld=false;this.viewTransform=null;this.historyPatches=new Map;this.historyOrder=[];this.historyReservedBytes=0;this.historyRejectedId=-1;const gl=canvas.getContext('webgl2',{alpha:!!tiled,antialias:false,premultipliedAlpha:true,preserveDrawingBuffer:true,desynchronized});if(!gl||!gl.getExtension('EXT_color_buffer_float'))throw Error('WebGL2 float render targets unavailable');this.gl=gl;this.tiles=new Map;this.surfaceStack=['default'];this.layered=false;this.previews=new Map;this.dirtyConfirmed=new Set;this.archiveIds=new Map;this.archivedThrough=-1;this.obsoleteFinished=0;this.images=new Map;this.maskKeys=new WeakMap;this.resources=[];this.validatedTileFormats=new Set;this.uniforms=new Map;this.fence=null;this.pending=null;this.lost=false;canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.lost=true;this.pending?.reject(Error('GPU context lost; raw strokes remain exportable'));});this.startPrograms=[];
  this.deposit=this.program(B.glQuad,B.glDeposit);
  this.foundationDeposit=this.makeFoundationDeposit();this.foundationCommit=this.program(S.glQuad,S.glCommit);this.live=this.program(B.glLiveVertex,B.glLive);this.foundationLive=this.program(S.glLiveVertex,S.glLive);this.foundationSweepPlain=this.program(S.glLiveVertex,S.glSweepPlain);this.solidLive=this.program(B.glLiveVertex,B.glSolidLive);if(!sparse){
   this.display=this.program(S.glDisplayVertex,S.glDisplay);
   this.sweepDisplay=this.program(S.glDisplayVertex,S.glSweepDisplay);
  }this.present=this.program(PRESENT_GL_VERTEX,PRESENT_GL_FRAGMENT);this.presentLinear=this.program(PRESENT_GL_VERTEX,PRESENT_GL_LINEAR);
  if(tiled)this.presentBlank=this.program(PRESENT_GL_VERTEX,PRESENT_GL_BLANK);
  if(sparse)linkLayerPrograms(this);
  this.checkStartPrograms();this.presentClamp=gl.createSampler();this.presentRepeat=gl.createSampler();for(const [sampler,wrap]of [[this.presentClamp,gl.CLAMP_TO_EDGE],[this.presentRepeat,gl.REPEAT]]){gl.samplerParameteri(sampler,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.samplerParameteri(sampler,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.samplerParameteri(sampler,gl.TEXTURE_WRAP_S,wrap);gl.samplerParameteri(sampler,gl.TEXTURE_WRAP_T,wrap);}this.vao=gl.createVertexArray();gl.bindVertexArray(this.vao);this.buffer=gl.createBuffer();this.liveTarget=this.surface(this.width,this.height,gl.RGBA8,gl.UNSIGNED_BYTE);this.archiveTarget=this.surface(sparse?1:this.width,sparse?1:this.height,gl.RGBA8,gl.UNSIGNED_BYTE);this.zeroStroke=this.surface(TILE,TILE,gl.RGBA32F,gl.FLOAT);this.zeroLayer=this.surface(TILE,TILE,gl.RGBA8,gl.UNSIGNED_BYTE);this.defaultImage=this.image(null);this.zeroLive=this.surface(1,1,this.gl.RGBA16F,this.gl.HALF_FLOAT);const attrs=gl.getContextAttributes();this.info={backend:'WebGL2',desynchronized:!!attrs.desynchronized,alpha:!!attrs.alpha,premultipliedAlpha:!!attrs.premultipliedAlpha,artworkAlpha:true,presentationOpaque:true,renderer:gl.getParameter(gl.RENDERER),hardwareVerified:false};
  // Do not create a second GPU pipeline for tiny brush updates if WebGL
  // itself runs in software. Keep no device name, only this capability.
  try{
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   this.info.softwareRaster=!!ext&&/SwiftShader|llvmpipe|softpipe|software rasterizer/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  }catch{this.info.softwareRaster=false;}
  this.presentationPyramid=new PresentationPyramid(this,PRESENT_GL_VERTEX);this.presentationPyramid.initialize();this.viewportCache=new ViewportCache(this);this.presentCurrent();}
 ensureLiveTarget(keys){fitComposite(this,keys);}
 makeFoundationDeposit(){
  // Each canonical command uses six vec4 slots. Reserve 32 slots for
  // parameters and samplers, and keep the 16-command portability path.
  const gl=this.gl;
  if(!gl.getExtension('EXT_float_blend')){
   const slots=gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS);
   for(const count of [64,32]){
    if(!(slots>=6*count+32))continue;
    try{
     const program=this.program(S.glQuad,S.glDepositBatch(count),true);
     this.strandBatch=count;
     return program;
    }catch(error){
     if(gl.isContextLost())throw error;
    }
   }
  }
  return this.program(S.glQuad,S.glDeposit);
 }
 // Submit startup programs together. Querying LINK_STATUS inside that
 // loop would stall the next compile. Optional shader variants still
 // validate synchronously so that a rejected variant can fall back safely.
 checkStartPrograms(){
  const batch=this.startPrograms;this.startPrograms=null;
  for(const p of batch)this.checkProgram(p);
 }
 checkProgram(p){
  const g=this.gl;
  if(!g.getProgramParameter(p,g.LINK_STATUS)){
   const logs=g.getAttachedShaders(p)?.map(shader=>g.getShaderInfoLog(shader))??[];
   throw Error([g.getProgramInfoLog(p),...logs].filter(Boolean).join('\n')||'WebGL link failed');
  }
 }
 program(v,f,optional=false){
  const g=this.gl,p=g.createProgram();
  try{
   for(const [kind,src] of [[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,f]]){
    const shader=g.createShader(kind);
    try{
     g.shaderSource(shader,src);g.compileShader(shader);
     g.attachShader(p,shader);
    }finally{g.deleteShader(shader);}
   }
   g.linkProgram(p);
   if(this.startPrograms&&!optional)this.startPrograms.push(p);
   else this.checkProgram(p);
   this.resources.push(['program',p]);return p;
  }catch(error){g.deleteProgram(p);throw error;}
 }
 // Only temporary coverage targets enter this pool. The ordered GL
 // command stream consumes the last draw before clearing a reused target.
 strokeTarget(solid,diagnostics){
  const g=this.gl,pool=this.strokeScratch??=[],index=pool.findIndex(a=>a.solid===solid);
  if(index>=0){
   const [a]=pool.splice(index,1);
   g.bindFramebuffer(g.FRAMEBUFFER,a.f);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);
   return a;
  }
  diagnostics.formalStrokeTextures=(diagnostics.formalStrokeTextures??0)+1;
  diagnostics.formalAllocatedBytes=(diagnostics.formalAllocatedBytes??0)+TILE*TILE*(solid?8:16);
  const a=this.surface(TILE,TILE,solid?g.RGBA16F:g.RGBA32F,solid?g.HALF_FLOAT:g.FLOAT);
  a.solid=solid;return a;
 }
 surface(w,h,format,type,withDepth=false,pixels=null){this.coverCheck=null;const g=this.gl,t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);g.texImage2D(g.TEXTURE_2D,0,format,w,h,0,g.RGBA,type,pixels?.length===4?null:pixels);const f=g.createFramebuffer();g.bindFramebuffer(g.FRAMEBUFFER,f);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,t,0);let depth=null;if(withDepth){depth=g.createRenderbuffer();g.bindRenderbuffer(g.RENDERBUFFER,depth);g.renderbufferStorage(g.RENDERBUFFER,g.DEPTH_COMPONENT16,w,h);g.framebufferRenderbuffer(g.FRAMEBUFFER,g.DEPTH_ATTACHMENT,g.RENDERBUFFER,depth);}
  // WebGL's completeness query can drain all queued work. Validate each
  // fixed 128px attachment type once on this context. The four-byte
  // initializer in a bulk patch always clears this attachment immediately.
  // A missing attachment fails that clear (INVALID_FRAMEBUFFER_OPERATION)
  // and fails the batch's getError before any new image becomes visible.
  const checkedBatch=this.renderBatch||this.bulkTiles&&format===g.RGBA8;
  const fixed=checkedBatch&&w===TILE&&h===TILE&&!withDepth;
  const checkedClear=this.bulkTiles&&format===g.RGBA8&&!withDepth&&pixels?.length===4;
  if(checkedClear){
   if(!t||!f){
    if(t)g.deleteTexture(t);
    if(f)g.deleteFramebuffer(f);
    throw Error('solid patch allocation failed');
   }
  }else if(!fixed||!this.validatedTileFormats.has(format)){
   if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw Error('incomplete framebuffer');
   if(w===TILE&&h===TILE&&!withDepth)this.validatedTileFormats.add(format);
  }
  if(!pixels){
   g.clearColor(0,0,0,0);g.depthMask(true);g.clearDepth(1);g.clear(g.COLOR_BUFFER_BIT|(depth?g.DEPTH_BUFFER_BIT:0));
  }
  return {t,f,w,h,depth};
 }
 release(a){
  if(!a)return;
  if(a.swatch){
   if(a.released)return;
   a.released=true;
   if(--a.swatch.refs)return;
   this.swatches.delete(a.swatch.color);
  }
  this.coverCheck=null;
  const g=this.gl;g.deleteTexture(a.t);if(a.f)g.deleteFramebuffer(a.f);if(a.depth)g.deleteRenderbuffer(a.depth);
 }
 // A uniform tile is read-only, including when parked in the inverse
 // history slot. Each logical image gets its own identity for TileHistory,
 // while equal RGBA values share a single framebuffer until the last release.
 solidImage(pixels,w=TILE,h=TILE){
  const cache=this.swatches??=new Map(),g=this.gl;
  const [red,green,blue,alpha]=pixels,color=red|(green<<8)|(blue<<16)|(alpha<<24);
  const padded=w!==TILE||h!==TILE;
  const key=padded?color+':'+w+':'+h:color;
  let entry=cache.get(key);
  if(!entry){
   const image=this.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE,false,pixels);
   g.bindFramebuffer(g.FRAMEBUFFER,image.f);g.disable(g.SCISSOR_TEST);
   if(padded){
    g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);
    g.enable(g.SCISSOR_TEST);g.scissor(0,0,w,h);
   }
   g.clearColor(red/255,green/255,blue/255,alpha/255);g.clear(g.COLOR_BUFFER_BIT);
   if(padded)g.disable(g.SCISSOR_TEST);
   const word=new Uint32Array(Uint8Array.of(red,green,blue,alpha).buffer)[0];
   entry={color:key,refs:0,image,word,width:w,height:h};
   cache.set(key,entry);
  }
  return this.swatchHandle(entry);
 }
 swatchHandle(entry){
  entry.refs++;
  // Keep handles monomorphic even after release. A broad repaint can
  // replace hundreds of references to a single swatch in one task.
  const {t,f}=entry.image;
  return {t,f,w:TILE,h:TILE,depth:null,swatch:entry,released:false};
 }
 // A held, fully uploaded raster has no brush jobs to complete. Submit
 // the same sparse compositor directly. Atlas extraction on this same
 // ordered GL stream consumes the result, without a separate frame fence.
 composeRasterRemainder(keys){
  if(!this.tiledPresentation||!this.sparsePreview||!this.presentationHeld||
    this.fence||this.pendingHistory?.length||this.previews.size||this.hasIsolation||
    this.paintTiles?.size||this.overlayHoldIds.size||this.previewGpuPending||
    !this.dirtyConfirmed.size||this.liveTarget?.crop)return false;
  for(const key of this.dirtyConfirmed)if(!keys.has(key))return false;
  const dirty=new Set(this.dirtyConfirmed);
  this.dirtyConfirmed.clear();this.coverCheck=null;
  const diag={compositedTiles:0,compositedLayerPasses:0};
  renderSparseGl(this,[],dirty,diag);
  return !this.dirtyConfirmed.size;
 }
 // Opaque, unobscured cells can blit straight to the GL composite.
 // A sole normal layer over transparency can also reuse the straight
 // RGBA input on the display side: putImageData supplies premultiplication.
 // GL still runs the regular committedLayer shader on translucent tiles.
 opaqueUploads(patch,tiles,removed){
  if(!patch.storage||this.hasIsolation||tiles.length<64||!this.liveTarget||this.liveTarget.crop)return;
  // On software GL a framebuffer change per tile can dominate the
  // whole transaction. Reuse the packed source to write contiguous
  // strips only when the final composite is known exactly.
  const packed=this.info?.softwareRaster&&this.liveTarget.t;
  const offsets=new Map,images=[],rows=[];
  for(const {key,pixels} of tiles){
   if(pixels.buffer!==patch.storage||pixels.byteLength!==TILE*TILE*4||pixels.byteOffset%4)continue;
   const stack=sparseLayers(this,key),last=stack.at(-1);
   const t=last?.t;
   if(!t||t.surfaceKey!==patch.surfaceId||t.stroke||t.active!=null||
     last.opacity!==1||last.overlays.length||last.clipKey||last.mask||last.blend)continue;
   let i=0;
   while(i<pixels.length&&(pixels[i+3]&pixels[i+7]&pixels[i+11]&pixels[i+15])===255)i+=16;
   const opaque=i===pixels.length;
   if(!opaque&&stack.length!==1)continue;
   if(packed)rows.push({key,pixels,x:t.x,y:t.y,opaque});
   else if(opaque)images.push(t);
   offsets.set(key,pixels.byteOffset);
  }
  if(offsets.size<64)return;
  const cleared=[];
  for(const key of removed??[]){
   // Transparent cells never require a read from the GL target. An
   // underlying layer, clipping contribution or adjustment forbids this.
   if(sparseLayers(this,key).length)continue;
   const [x,y]=key.split(',').map(i=>Number(i)*TILE);
   cleared.push({key,x,y});
   offsets.set(key,-1);
  }
  if(packed){
   writeCompositeRows(this,rows.concat(cleared));
   return {offsets,storage:patch.storage};
  }
  if(!images.length&&!cleared.length)return {offsets,storage:patch.storage};
  const g=this.gl;
  if(cleared.length){
   g.bindFramebuffer(g.FRAMEBUFFER,this.liveTarget.f);
   g.enable(g.SCISSOR_TEST);g.clearColor(0,0,0,0);
   for(const {key,x,y} of cleared){
    g.scissor(x,this.height-y-TILE,TILE,TILE);
    g.clear(g.COLOR_BUFFER_BIT);
    this.dirtyConfirmed.delete(key);
   }
  }
  g.disable(g.SCISSOR_TEST);
  g.bindFramebuffer(g.DRAW_FRAMEBUFFER,this.liveTarget.f);
  for(const t of images){
   const {x,y,key}=t;
   g.bindFramebuffer(g.READ_FRAMEBUFFER,t.layer[t.l].f);
   g.blitFramebuffer(0,0,TILE,TILE,x,this.height-y,x+TILE,this.height-y-TILE,g.COLOR_BUFFER_BIT,g.NEAREST);
   this.dirtyConfirmed.delete(key);
  }
  g.bindFramebuffer(g.FRAMEBUFFER,this.liveTarget.f);
  this.presentationPyramid.invalidate(new Set(images.concat(cleared).map(t=>t.key)));
  return {offsets,storage:patch.storage};
 }
 // A complete opaque repaint has only four possible tile shapes, even
 // when the canvas dimensions are not multiples of the tile size. Prove
 // coverage before touching GL and keep the old slots until GL validation.
 prepareSolidCover(patch,keys,prior,confirmed=false){
  const n=patch.tiles.length,{width,height,liveTarget}=this;
  if(!this.imageHistory||n<=128||keys.size!==n||n!==Math.ceil(width/TILE)*Math.ceil(height/TILE))return;
  const color=patch.tiles.find(t=>t.solid!==undefined)?.solid;
  if(color===undefined)return;
  const rgba=new Uint8Array(Uint32Array.of(color).buffer);
  if(rgba[3]!==255)return;
  const cells=[],prefix=patch.surfaceId+'\0',details=[];
  let add=0;
  for(const {key,solid,clipped,pixels} of patch.tiles){
   const old=this.tiles.get(prefix+key),t=old??this.tileFromHistory(key,patch.surfaceId);
   if(!old)add++;
   const {x,y}=t,w=Math.min(TILE,width-x),h=Math.min(TILE,height-y);
   if(t.stroke||t.active!=null||t.layer[t.l]?.released||this.imageHistory.attached?.has(t.layer[t.l])||
      x<0||y<0||w<=0||h<=0||x%TILE||y%TILE||key!==x/TILE+','+y/TILE)return;
   if(solid===undefined){
    // Small islands of ink can be uploaded directly on top of a proved
    // full clear. Verify every alpha channel before using the shortcut.
    if(details.length===8||pixels?.byteLength!==TILE*TILE*4||pixels.buffer.byteLength!==pixels.byteLength)return;
    for(let row=0;row<h;row++)for(let i=row*TILE;i<row*TILE+w;i++)if(pixels[4*i+3]!==255)return;
    details.push({key,x,y,w,h,pixels});
   }else if(solid!==color||!!clipped!==(w!==TILE||h!==TILE))return;
   cells.push(t);
  }
  if(this.tiles.size+add>4096)return;
  const shapes=[],handles=[],g=this.gl;
  // A recolour has at most eight exceptional tiles. Reuse their parked
  // textures on the way back only after matching the complete RGBA data,
  // including off-canvas padding. A reused texture changes ownership here,
  // so cancellation and the previous slot cannot release it twice.
  const sameDetail=(saved,tile)=>{
   if(!saved||saved.pixels.byteLength!==tile.pixels.byteLength)return false;
   const a=new Uint32Array(saved.pixels.buffer),b=new Uint32Array(tile.pixels.buffer);
   let i=0;while(i<a.length&&a[i]===b[i])i++;
   return i===a.length;
  };
  const detailImage=tile=>{
   const saved=prior?.reverse?.get(tile.key);
   if(sameDetail(saved,tile)&&prior.swatches.delete(saved.image))return saved.image;
   return this.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE,false,tile.pixels);
  };
  // A proved opaque background needs no document-sized GL image.
  // Keep only the window around the exceptions. Store the outside colour
  // separately, just as a blank composite stores transparent paper.
  let targetWidth=width,targetHeight=height,left=0,bottom=0;
  if(this.windowedComposite&&width*height>2*1024*1024){
   const span=(n,min,max)=>{
    const count=Math.min(n,Math.max(8*TILE,max-min));
    return [Math.max(0,Math.min(n-count,Math.floor((min+max-count)/2))),count];
   };
   const xs=details.flatMap(t=>[t.x,t.x+t.w]),ys=details.flatMap(t=>[height-t.y-t.h,height-t.y]);
   const centerX=liveTarget?(liveTarget.x??0)+liveTarget.w/2:width/2;
   const centerY=liveTarget?(liveTarget.y??0)+liveTarget.h/2:height/2;
   if(!xs.length){xs.push(centerX);ys.push(centerY);}
   [left,targetWidth]=span(width,Math.min(...xs),Math.max(...xs));
   [bottom,targetHeight]=span(height,Math.min(...ys),Math.max(...ys));
  }
  // Keep one preceding GL window only while every texture still refers
  // to the acknowledged, unchanged opaque image. At most 4 MiB in addition
  // to the four swatches and eight detail tiles. An old window is never
  // used as a source or a backdrop for a different layer.
  const park=confirmed&&prior?.target===liveTarget&&liveTarget?.w*liveTarget.h<=1024*1024&&
    targetWidth*targetHeight<=1024*1024&&n<=1024&&prior.versions?.size===n&&
    cells.every(t=>prior.versions.get(t.key)===t.contentVersion);
  const back=park&&prior.back;
  const resident=!!back&&back.color===color&&prior.reverse.size===details.length&&
    details.every(t=>sameDetail(prior.reverse.get(t.key),t))&&
    prior.swatches.has(back.target)&&cells.every(t=>prior.swatches.has(back.images.get(t.key)));
  let replacement;
  const cancel=()=>{
   for(const image of handles)this.release(image);
   if(replacement)this.release(replacement);
   // A failing clear may already have touched the composite. Recompose
   // from the unchanged layer slots before publishing another picture.
   for(const key of keys)this.dirtyConfirmed.add(key);
  };
  try{
   if(resident){
    replacement=back.target;
    prior.swatches.delete(replacement);
    for(const t of cells){
     const image=back.images.get(t.key);
     prior.swatches.delete(image);handles.push(image);
    }
   }else{
    // The first full fill supersedes the entire sparse window. There is no
    // reason to blit that window and synchronously check it before clearing.
    if(back&&back.target.w===targetWidth&&back.target.h===targetHeight&&prior.swatches.delete(back.target)){
     replacement=back.target;
    }else if(park||!liveTarget||liveTarget.w!==targetWidth||liveTarget.h!==targetHeight){
     replacement=this.surface(targetWidth,targetHeight,g.RGBA8,g.UNSIGNED_BYTE,false,rgba);
    }
    for(let i=0;i<n;i++){
     const t=cells[i],tile=patch.tiles[i];
     if(tile.solid===undefined){
      handles.push(detailImage(tile));
      continue;
     }
     const shape=Number(t.x+TILE>width)+2*Number(t.y+TILE>height);
     const image=shapes[shape]?this.swatchHandle(shapes[shape]):
      this.solidImage(rgba,Math.min(TILE,width-t.x),Math.min(TILE,height-t.y));
     shapes[shape]=image.swatch;handles.push(image);
    }
    const target=replacement??liveTarget;
    g.bindFramebuffer(g.FRAMEBUFFER,target.f);g.disable(g.SCISSOR_TEST);
    g.clearColor(rgba[0]/255,rgba[1]/255,rgba[2]/255,1);g.clear(g.COLOR_BUFFER_BIT);
    g.clearColor(0,0,0,0);
    if(details.length)for(let i=0;i<n;i++)if(patch.tiles[i].solid===undefined){
     const {x,y}=cells[i],w=Math.min(TILE,width-x),h=Math.min(TILE,height-y);
     g.bindFramebuffer(g.READ_FRAMEBUFFER,handles[i].f);
     g.blitFramebuffer(0,0,w,h,x-left,height-y-bottom,x+w-left,height-y-h-bottom,g.COLOR_BUFFER_BIT,g.NEAREST);
    }
   }
  }catch(error){cancel();throw error;}
  return {cancel,resident,overlay:{rgb:[rgba[0],rgba[1],rgba[2]],runs:Uint32Array.of(0,0,width,height,255),details},
   commit:retain=>{
    const crop=targetWidth!==width||targetHeight!==height;
    const held=retain&&park?{target:liveTarget,color:prior.color,images:new Map()}:null;
    if(!resident)Object.assign(replacement??liveTarget,{x:left,y:bottom,crop,exterior:crop?rgba:undefined});
    if(replacement){
     this.liveTarget=replacement;
     if(liveTarget&&!held)this.release(liveTarget);
     if(this.blankTarget){this.release(this.blankTarget);this.blankTarget=null;}
     this.presentationPyramid.clear();
    }else this.presentationPyramid.invalidate(keys);
    const swatches=new Set(),reverse=new Map(),detailPixels=new Map();
    if(held)swatches.add(liveTarget);
    const versions=retain&&n<=1024&&this.liveTarget.w*this.liveTarget.h<=1024*1024?new Map():null;
    for(let i=0;i<n;i++){
     const t=cells[i],clipped=t.x+TILE>width||t.y+TILE>height;
     const before=t.layer[t.l];
     const priorPixels=retain&&prior?.detailPixels?.get(t.contentVersion);
     // One swatch per shape, plus at most 512 KiB of exceptional tiles.
     if(!before)this.tiles.set(prefix+t.key,t);
     else if(held){
      held.images.set(t.key,before);swatches.add(before);
      if(priorPixels&&!before.swatch)reverse.set(t.key,{image:before,pixels:priorPixels});
     }
     else if(priorPixels&&!before.swatch){
      reverse.set(t.key,{image:before,pixels:priorPixels});
      swatches.add(before);
     }
     else if(retain&&before.swatch&&(!t.x||t.x+TILE>width)&&(!t.y||t.y+TILE>height))swatches.add(before);
     else this.release(before);
     t.layer[t.l]=handles[i];
     t.committedId=-1;t.contentVersion=handles[i].swatch?{flatRGBA:color,clipped}:{};t.opaque=!clipped;
     if(versions)versions.set(t.key,t.contentVersion);
     if(retain&&!handles[i].swatch)detailPixels.set(t.contentVersion,patch.tiles[i].pixels);
    }
    return {swatches,reverse,detailPixels,versions,color,back:held,target:this.liveTarget};
   }};
 }
 copySurface(src,dst){const g=this.gl;g.bindFramebuffer(g.READ_FRAMEBUFFER,src.f);g.bindFramebuffer(g.DRAW_FRAMEBUFFER,dst.f);g.blitFramebuffer(0,0,TILE,TILE,0,0,TILE,TILE,g.COLOR_BUFFER_BIT,g.NEAREST);}
 historyTouch(id){const i=this.historyOrder.indexOf(id);if(i>=0)this.historyOrder.splice(i,1);this.historyOrder.push(id);}
 historyRelease(id){const patch=this.historyPatches.get(id);if(!patch)return;for(const p of patch.tiles.values()){this.release(p.before);if(p.after)this.release(p.after);}this.historyReservedBytes=Math.max(0,this.historyReservedBytes-patch.tiles.size*HISTORY_TILE_RESERVATION);this.historyPatches.delete(id);const i=this.historyOrder.indexOf(id);if(i>=0)this.historyOrder.splice(i,1);}
 historyReserve(id){while(this.historyReservedBytes+HISTORY_TILE_RESERVATION>(this.historyBudget??HISTORY_GPU_BUDGET)){const victim=this.historyOrder.find(x=>x!==id);if(victim===undefined)return false;this.historyRelease(victim);}this.historyReservedBytes+=HISTORY_TILE_RESERVATION;return true;}
 captureBefore(id,key,t,preset){if(this.imageHistory){this.imageHistory.before(id,key,t,preset);return;}if(this.presentationHeld||this.historyRejectedId===id)return;let patch=this.historyPatches.get(id);if(!patch){patch={state:'applied',tiles:new Map};this.historyPatches.set(id,patch);this.historyTouch(id);}const qualified=surfaceTileKey(t.surfaceKey,key);if(patch.tiles.has(qualified))return;if(!this.historyReserve(id)){this.historyRelease(id);this.historyRejectedId=id;return;}const before=this.surface(TILE,TILE,this.gl.RGBA8,this.gl.UNSIGNED_BYTE);this.copySurface(t.layer[t.l],before);patch.tiles.set(qualified,{surfaceKey:t.surfaceKey,key,before,after:null,beforeCommittedId:t.committedId??-1,beforePreset:t.preset,afterPreset:preset,beforeArchiveId:this.layered?undefined:this.archiveIds.get(key),afterArchiveId:undefined});}
 async undoCommit(id){const patch=this.historyPatches.get(id);if(!patch||patch.state!=='applied')return false;for(const p of patch.tiles.values()){const t=this.tiles.get(surfaceTileKey(p.surfaceKey,p.key));if(!t)return false;if(!p.after){p.after=this.surface(TILE,TILE,this.gl.RGBA8,this.gl.UNSIGNED_BYTE);this.copySurface(t.layer[t.l],p.after);p.afterArchiveId=this.layered?undefined:this.archiveIds.get(p.key);}t.contentVersion={};t.opaque=false;this.copySurface(p.before,t.layer[t.l]);t.committedId=p.beforeCommittedId;t.preset=p.beforePreset;if(!this.layered){if(p.beforeArchiveId===undefined)this.archiveIds.delete(p.key);else this.archiveIds.set(p.key,p.beforeArchiveId);}this.dirtyConfirmed.add(p.key);}patch.state='undone';this.historyTouch(id);return true;}
 async redoCommit(id){const patch=this.historyPatches.get(id);if(!patch||patch.state!=='undone')return false;for(const p of patch.tiles.values()){const t=this.tiles.get(surfaceTileKey(p.surfaceKey,p.key));if(!t||!p.after)return false;t.contentVersion={};t.opaque=false;this.copySurface(p.after,t.layer[t.l]);t.committedId=id;t.preset=p.afterPreset;if(!this.layered){if(p.afterArchiveId===undefined)this.archiveIds.delete(p.key);else this.archiveIds.set(p.key,p.afterArchiveId);}this.dirtyConfirmed.add(p.key);}patch.state='applied';this.historyTouch(id);return true;}
 dropHistory(ids){this.imageHistory?.drop(ids);for(const id of ids)this.historyRelease(id);}
 setPresentationHeld(held){this.presentationHeld=held;}
 setViewTransform(values){this.viewTransform=new Float32Array(values);}
 presentView(){const g=this.gl;if(this.lost)throw Error('WebGL context lost');
  if(this.viewFence){const status=g.clientWaitSync(this.viewFence,0,0);if(status===g.TIMEOUT_EXPIRED)return false;g.deleteSync(this.viewFence);this.viewFence=null;if(status===g.WAIT_FAILED)throw Error('presentation fence failed');}
  this.presentCurrent(true);this.viewFence=g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0);g.flush();return true;
 }
 presentCurrent(direct=false){if(this.tiledPresentation)return true;return this.drawViewport(direct);}
 drawViewport(direct=false){const values=this.viewTransform??new Float32Array([this.canvas.width,this.canvas.height,this.canvas.clientWidth||this.width,this.canvas.clientHeight||this.height,this.width,this.height,1,0,0,0,1,1,0,0,0,0]);resizePresentation(this,values);
  // The reference chart belongs to the QA sampler only. Ordinary works
  // never need to allocate, compute or upload these 262,144 pixels.
  if(values[14]>.5&&!this.referenceImage){
   const g=this.gl;
   this.referenceImage=this.surface(512,512,g.RGBA8,g.UNSIGNED_BYTE);
   g.bindTexture(g.TEXTURE_2D,this.referenceImage.t);
   g.texSubImage2D(g.TEXTURE_2D,0,0,0,512,512,g.RGBA,g.UNSIGNED_BYTE,makeReferencePattern());
  }
  return this.viewportCache.presentGl(values,direct);}
 image(mask){let key=mask?this.maskKeys.get(mask):'default';if(mask&&!key){key=JSON.stringify(mask);this.maskKeys.set(mask,key);}if(this.images.has(key))return this.images.get(key);const g=this.gl,w=mask?.width??1,h=mask?.height??1,a=new Uint8Array(w*h*4);for(let i=0;i<w*h;i++)a[i*4]=Math.round((mask?.alpha[i]??1)*255);// Brush resources are sampled only. Creating a render target here changes
 // the active framebuffer when a saved stroke first loads its brush images.
 const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
 g.texImage2D(g.TEXTURE_2D,0,g.RGBA8,w,h,0,g.RGBA,g.UNSIGNED_BYTE,a);
 const image={t,w,h};this.images.set(key,image);return image;}
 tileFromHistory(key,surfaceKey){
  const [x,y]=key.split(',').map(Number);
  return {key,surfaceKey,x:x*TILE,y:y*TILE,layer:[null,null],l:0,stroke:null,s:0,active:null,preset:emptyPreset};
 }
 // Full overwrites need no initial transparent clear. Upload exact
 // bytes on allocation, or clear directly to a four-byte swatch.
 tile(key,surfaceKey='default',pixels=null,clipped=false){
  const g=this.gl,qualified=surfaceTileKey(surfaceKey,key);
  let t=this.tiles.get(qualified);
  const flat=pixels?.length===4&&this.imageHistory;
  const swatch=()=>clipped?this.solidImage(pixels,Math.min(TILE,this.width-t.x),Math.min(TILE,this.height-t.y)):this.solidImage(pixels);
  if(!t){
   if(this.tiles.size>=4096)throw Error('document tile limit');
   t=this.tileFromHistory(key,surfaceKey);
   t.layer[0]=flat?swatch():this.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE,false,pixels);
   this.tiles.set(qualified,t);
  }else if(pixels&&(flat||t.layer[t.l]?.swatch||!t.layer[t.l])){
   const next=flat?swatch():this.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE,false,pixels);
   this.imageHistory?.detachSlot(t,t.l);
   this.release(t.layer[t.l]);
   t.layer[t.l]=next;
  }else if(pixels&&pixels.length!==4){
   this.imageHistory?.detachSlot?.(t,t.l);
   if(!t.layer[t.l]){
    t.layer[t.l]=this.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE,false,pixels);
    return t;
   }
   g.bindTexture(g.TEXTURE_2D,t.layer[t.l].t);
   g.texSubImage2D(g.TEXTURE_2D,0,0,0,TILE,TILE,g.RGBA,g.UNSIGNED_BYTE,pixels);
  }
  if(!flat&&pixels?.length===4){
   g.bindFramebuffer(g.FRAMEBUFFER,t.layer[t.l].f);g.disable(g.SCISSOR_TEST);
   g.clearColor(pixels[0]/255,pixels[1]/255,pixels[2]/255,pixels[3]/255);
   g.clear(g.COLOR_BUFFER_BIT);
  }
  return t;
 }
 setSurfaceStack(surfaceKeys){orderSurfaces(this,surfaceKeys);}
 uniformLocation(program,name){let locations=this.uniforms.get(program);if(!locations)this.uniforms.set(program,locations=new Map);if(!locations.has(name))locations.set(name,this.gl.getUniformLocation(program,name));return locations.get(name);}
 use(program,params,textures={}){const g=this.gl;g.useProgram(program);g.uniform4fv(this.uniformLocation(program,'params'),params);let i=0;for(const [name,s]of Object.entries(textures)){g.activeTexture(g.TEXTURE0+i);g.bindTexture(g.TEXTURE_2D,s.t);g.uniform1i(this.uniformLocation(program,name),i++);}}
 render(snapshot,jobs,states=[],composeFinal=false){
  this.coverCheck=null;
  this.renderBatch=true;
  try{return this.renderBatchGl(snapshot,jobs,states,composeFinal);}
  finally{this.renderBatch=false;}
 }
 renderBatchGl(snapshot,jobs,states,composeFinal){const submissionStart=performance.now(),diagnostics={publishedCommands:0,liveCommands:0,dirtyTiles:0,tailClearPixels:0,previewPasses:0,compositedTiles:0,compositedLayerPasses:0};const dirty=new Set(this.dirtyConfirmed);this.dirtyConfirmed.clear();const g=this.gl;if(this.lost)throw Error('GPU context lost');g.bindVertexArray(this.vao);applyQueuedHistory(this,null,dirty);
  if(composeFinal){
   // Validate or grow before issuing the draws. A framebuffer query after
   // the last tile would drain the command stream we are trying to keep.
   const keys=new Set(this.overlayDirty.get(jobs[0].id));
   for(const job of jobs)if(job.commit)keys.add(job.key);
   fitComposite(this,keys);
  }else if(!deferHistoryComposition(this,states,dirty)){if(this.sparsePreview)renderSparseGl(this,states,dirty,diagnostics);else referenceFeedbackGl.call(this,states,dirty,diagnostics,{parameters,pack,publishedCommands,livePrefixCommands,previewDirty,previewBatches,tileViewport,surfaceTileKey,emptyPreset});}
  diagnostics.presentationSubmitted=!this.presentationHeld&&this.presentCurrent();Object.assign(diagnostics,this.viewportCache.last);
  // Solid coverage only reads/writes slot0; only deposited brushes need ping-pong targets.
  const batch=jobs.length?packFormalBatch(jobs):null,solidWork=jobs.some(j=>!j.skip&&!j.commit&&(continuous(j.preset)||j.strandPass==='instances'));if(solidWork){g.bindBuffer(g.ARRAY_BUFFER,this.buffer);g.bufferData(g.ARRAY_BUFFER,batch.commands,g.DYNAMIC_DRAW);diagnostics.formalBufferUploads=1;}for(const [index,job]of jobs.entries()){if(job.skip)continue;noteFormalPublication(this,job,diagnostics);const existed=this.tiles.has(surfaceTileKey(job.surfaceKey,job.key)),t=this.tile(job.key,job.surfaceKey),instances=job.strandPass==='instances',solid=continuous(job.preset),direct=solid||instances;
  if(!existed)t.uncommittedOwner=job.id;if(!job.commit)this.captureBefore(job.id,job.key,t,job.preset);if(t.active!==job.id&&!job.commit){if(t.stroke)for(const s of t.stroke)this.release(s);t.stroke=[this.strokeTarget(solid,diagnostics)];if(!direct)t.stroke.push(this.strokeTarget(false,diagnostics));t.s=0;t.active=job.id;t.previousPreset=t.preset;t.preset=job.preset;}if(!t.stroke)throw Error('commit has no stroke');
  const write=job.commit?strokeLayers(this,t,job.id):null;
  const target=write?write.target:t.stroke[direct?t.s:1-t.s];g.bindFramebuffer(g.FRAMEBUFFER,target.f);g.viewport(0,0,TILE,TILE);if(direct&&!job.commit){g.enable(g.BLEND);g.blendEquation(g.MAX);g.blendFunc(g.ONE,g.ONE);this.use(instances?this.foundationLive:this.solidLive,batch.params.subarray(index*64,(index+1)*64),{maskImage:this.image(job.preset.mask),grainImage:this.image(job.preset.texture)});g.bindBuffer(g.ARRAY_BUFFER,this.buffer);for(let i=0;i<6;i++){g.enableVertexAttribArray(i);g.vertexAttribPointer(i,4,g.FLOAT,false,96,batch.offsets[index]+i*16);g.vertexAttribDivisor(i,1);}g.drawArraysInstanced(g.TRIANGLES,0,6,job.commands.length);for(let i=0;i<6;i++){g.disableVertexAttribArray(i);g.vertexAttribDivisor(i,0);}g.disable(g.BLEND);}else{const params=batch.params.subarray(index*64,(index+1)*64);const program=job.preset.__foundation?(job.commit?this.foundationCommit:this.foundationDeposit):this.deposit;
  if(program===this.foundationCommit)this.use(program,params,{src:t.stroke[t.s],layer:write.source});
  else this.use(program,params,{src:t.stroke[t.s],layer:write?write.source:t.layer[t.l],maskImage:this.image(job.preset.mask),grainImage:this.image(job.preset.texture)});
  if(!job.commit){g.uniform4fv(this.uniformLocation(program,'commands'),batch.commands,batch.offsets[index]/4,job.commands.length*STRIDE);diagnostics.formalCommandFloats=(diagnostics.formalCommandFloats??0)+job.commands.length*STRIDE;}g.drawArrays(g.TRIANGLES,0,3);}if(job.commit){t.contentVersion={};t.opaque=false;t.l=write.next;t.committedId=job.id;this.imageHistory?.after(job.id,job.key,t);t.active=null;delete t.uncommittedOwner;delete t.previousPreset;if(!this.layered&&(this.archiveIds.get(job.key)??Infinity)<=job.id)this.archiveIds.delete(job.key);for(const s of t.stroke){if(this.strokeScratch.length<8)this.strokeScratch.push(s);else this.release(s);}t.stroke=null;}else if(!direct)t.s=1-t.s;}
  if(composeFinal){
   const id=jobs[0].id;
   this.overlayHoldIds.delete(id);
   const keys=this.overlayDirty.get(id);
   this.overlayDirty.delete(id);
   renderSparseGl(this,[],keys,diagnostics);
   diagnostics.composedStroke=id;
  }
  this.lastSubmission={...diagnostics,cpuSubmitMs:performance.now()-submissionStart};const err=g.getError();if(err!==g.NO_ERROR)throw Error('WebGL error '+err);this.fence=g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0);g.flush();return new Promise((resolve,reject)=>{this.pending={resolve,reject};});
 }
 poll(){if(!this.fence)return;const g=this.gl,s=g.clientWaitSync(this.fence,0,0);if(s===g.ALREADY_SIGNALED||s===g.CONDITION_SATISFIED){g.deleteSync(this.fence);this.fence=null;const p=this.pending;this.pending=null;p.resolve();return true;}else if(s===g.WAIT_FAILED){g.deleteSync(this.fence);this.fence=null;this.pending.reject(Error('GPU fence failed'));this.pending=null;}}
 // Read-only snapshot of a normal stack behind or in front of a transform.
 // Use the very same committed-layer pass as the real drawing, directly
 // into the transfer canvas. Never change liveTarget or history slots.
 captureStack({surfaces,width,height,pad}){
  if(!this.tiledPresentation||!this.committedLayer||this.lost||this.presentationHeld||
     this.dirtyConfirmed.size||this.previews.size||this.paintTiles?.size||
     this.width!==width||this.height!==height||![1,2,4].includes(pad))return;
  const order=new Map(),byLayer=[];
  let cursor=-1;
  for(const {surfaceId,opacity} of surfaces){
   const index=this.surfaceStack.indexOf(surfaceId,cursor+1),style=this.surfaceStyles?.get(surfaceId);
   if(index<0||order.has(surfaceId)||!style?.visible||style.opacity!==opacity||
      style.mask||style.blend||style.clipKey||style.isolation?.length||style.white)return;
   cursor=index;
   const tiles=[];
   order.set(surfaceId,tiles);
   byLayer.push({tiles,opacity});
  }
  let count=0,x=width,y=height,right=0,bottom=0;
  for(const t of this.tiles.values()){
   const tiles=order.get(t.surfaceKey);
   if(!tiles)continue;
   if(t.stroke||t.active!=null||!t.layer[t.l]||t.layer[t.l].released||++count>256)return;
   x=Math.min(x,t.x);y=Math.min(y,t.y);
   right=Math.max(right,t.x+TILE);bottom=Math.max(bottom,t.y+TILE);
   tiles.push(t);
  }
  if(count<4)return;
  x=Math.max(0,x-pad);y=Math.max(0,y-pad);
  const w=Math.min(width,right+pad)-x,h=Math.min(height,bottom+pad)-y;
  if(w*h>4194304||w*h>count*TILE*TILE*4)return;
  // Reuse the current presentation page. Resizing the WebGL drawing
  // buffer can wait on an unrelated browser swap. Each occupied cell
  // has a single destination on a page, even with many input layers.
  const g=this.gl,canvas=this.canvas,sw=canvas.width,sh=canvas.height;
  if(typeof OffscreenCanvas==='undefined'||!sw||!sh||sw%TILE||sh%TILE||sw>512||sh>512||
     g.drawingBufferWidth!==sw||g.drawingBufferHeight!==sh)return;
  const sheet=new OffscreenCanvas(w,h),ctx=sheet.getContext('2d');
  if(!ctx||!sheet.transferToImageBitmap)return;
  const groups=new Map();
  for(const {tiles,opacity} of byLayer)for(const t of tiles){
   let group=groups.get(t.key);
   if(!group){group={x:t.x-x,y:t.y-y,items:[]};groups.set(t.key,group);}
   group.items.push({t,opacity});
  }
  const list=[...groups.values()],cols=sw/TILE,batch=cols*(sh/TILE);
  g.bindFramebuffer(g.FRAMEBUFFER,null);g.bindVertexArray(this.vao);g.viewport(0,0,sw,sh);
  g.disable(g.SCISSOR_TEST);g.disable(g.DEPTH_TEST);g.bindSampler(0,null);
  g.clearColor(0,0,0,0);
  g.enable(g.BLEND);g.blendEquation(g.FUNC_ADD);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
  try{
   for(let base=0;base<list.length;base+=batch){
    g.clear(g.COLOR_BUFFER_BIT);
    const n=Math.min(batch,list.length-base);
    for(let k=0;k<n;k++){
     const cell=list[base+k];
     cell.u=k%cols*TILE;cell.v=Math.floor(k/cols)*TILE;
     for(const {t,opacity} of cell.items){
      const params=compositionParams(this,t.key,t,[],false,opacity);
      params[0]=cell.u;params[1]=cell.v;params[16]=sw;params[17]=sh;
      this.use(this.committedLayer,params,{layer:t.layer[t.l]});
      g.drawArrays(g.TRIANGLES,0,6);
     }
    }
    const page=canvas.transferToImageBitmap();
    try{
     for(let k=0;k<n;k++){
      const cell=list[base+k];
      ctx.drawImage(page,cell.u,cell.v,TILE,TILE,cell.x,cell.y,TILE,TILE);
     }
    }finally{page.close();}
   }
  }finally{g.disable(g.BLEND);}
  if(g.getError()!==g.NO_ERROR||g.isContextLost())throw Error('Layer snapshot GL failure');
  if(ctx.isContextLost?.())return;
  const bitmap=sheet.transferToImageBitmap();
  return {bitmap,x,y};
 }
 readViewport(){
  const g=this.gl,src=this.liveTarget,out=new Uint8ClampedArray(this.width*this.height*4);
  if(!src)return out;
  const {x=0,y=0,w,h,exterior}=src;
  const bytes=new Uint8Array(w*h*4);
  if(exterior)new Uint32Array(out.buffer).fill(new Uint32Array(exterior.buffer)[0]);
  g.bindFramebuffer(g.FRAMEBUFFER,src.f);g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,bytes);
  for(let j=0;j<h;j++)out.set(bytes.subarray(j*w*4,(j+1)*w*4),((this.height-y-j-1)*this.width+x)*4);
  return out;
 }
 read(surfaceKey='default'){
  const g=this.gl,out=new Uint8ClampedArray(this.width*this.height*4);
  // The same immutable GL image can occupy hundreds of positions after
  // a fill. Read the physical image once, including its real padded edges.
  // Never infer pixels from a version tag or retain rows across a write.
  const tiles=[],placements=this.swatches?.size?new Map():null;
  for(const t of this.tiles.values()){
   if(t.surfaceKey!==surfaceKey)continue;
   const swatch=placements&&t.layer[t.l].swatch;
   if(swatch?.refs>1){
    const list=placements.get(swatch);
    if(list){list.push(t);continue;}
    placements.set(swatch,[t]);
   }
   tiles.push(t);
  }
  if(!tiles.length)return out;
  // Pack up to 64 occupied tiles per readback. Preserve native bottom-up
  // tile rows, and bound staging memory independently of document size.
  const batch=tiles.length>=8||placements?.size?Math.min(64,tiles.length):1;
  const cols=Math.min(8,batch),rows=Math.ceil(batch/cols),stride=cols*TILE;
  const staging=batch>1?this.surface(stride,rows*TILE,g.RGBA8,g.UNSIGNED_BYTE):null;
  const bytes=new Uint8Array(stride*rows*TILE*4);
  const scissor=g.isEnabled(g.SCISSOR_TEST);
  try{
   if(scissor)g.disable(g.SCISSOR_TEST);
   for(let start=0;start<tiles.length;start+=batch){
    const count=Math.min(batch,tiles.length-start);
    if(staging){
     g.bindFramebuffer(g.DRAW_FRAMEBUFFER,staging.f);
     for(let i=0;i<count;i++){
      const t=tiles[start+i],x=i%cols*TILE,y=Math.floor(i/cols)*TILE;
      g.bindFramebuffer(g.READ_FRAMEBUFFER,t.layer[t.l].f);
      g.blitFramebuffer(0,0,TILE,TILE,x,y,x+TILE,y+TILE,g.COLOR_BUFFER_BIT,g.NEAREST);
     }
     g.bindFramebuffer(g.READ_FRAMEBUFFER,staging.f);
    }else{const t=tiles[start];g.bindFramebuffer(g.FRAMEBUFFER,t.layer[t.l].f);}
    g.readPixels(0,0,stride,Math.ceil(count/cols)*TILE,g.RGBA,g.UNSIGNED_BYTE,bytes);
    for(let i=0;i<count;i++){
     const t=tiles[start+i],n=Math.min(TILE,this.width-t.x),base=(Math.floor(i/cols)*stride+i%cols)*TILE;
     const list=placements?.get(t.layer[t.l].swatch);
     if(list?.length>1){
      const lines=[];
      for(let y=0;y<TILE;y++){
       const offset=(base+y*stride)*4;
       lines.push(bytes.subarray(offset,offset+TILE*4));
      }
      for(const point of list){
       const span=Math.min(TILE,this.width-point.x)*4;
       for(let y=0;y<TILE&&point.y+y<this.height;y++){
        const line=lines[y];
        out.set(span===line.length?line:line.subarray(0,span),((point.y+y)*this.width+point.x)*4);
       }
      }
      continue;
     }
     for(let y=0;y<TILE&&t.y+y<this.height;y++){
      const offset=(base+y*stride)*4;
      out.set(bytes.subarray(offset,offset+n*4),((t.y+y)*this.width+t.x)*4);
     }
    }
   }
  }finally{if(scissor)g.enable(g.SCISSOR_TEST);if(staging)this.release(staging);}
  return out;
 }
 // Read 3–8 exact RGBA8 tiles through one pixel-pack command. A
 // vertical strip keeps native row order and requires no CPU swizzle.
 // The next submission can reuse it: readPixels is already enqueued.
 readImageStrip(images){
  const g=this.gl,scissor=g.isEnabled(g.SCISSOR_TEST);
  if(scissor)g.disable(g.SCISSOR_TEST);
  try{
   this.readStrip??=this.surface(TILE,TILE*8,g.RGBA8,g.UNSIGNED_BYTE);
   g.bindFramebuffer(g.DRAW_FRAMEBUFFER,this.readStrip.f);
   for(let i=0;i<images.length;i++){
    g.bindFramebuffer(g.READ_FRAMEBUFFER,images[i].f);
    g.blitFramebuffer(0,0,TILE,TILE,0,i*TILE,TILE,(i+1)*TILE,g.COLOR_BUFFER_BIT,g.NEAREST);
   }
   g.bindFramebuffer(g.READ_FRAMEBUFFER,this.readStrip.f);
   g.readPixels(0,0,TILE,TILE*images.length,g.RGBA,g.UNSIGNED_BYTE,0);
  }finally{if(scissor)g.enable(g.SCISSOR_TEST);}
 }
 readTile(surfaceKey='default',key='0,0'){
  const tile=this.tiles.get(surfaceTileKey(surfaceKey,key));if(!tile)return null;
  const g=this.gl,bytes=new Uint8Array(TILE*TILE*4);
  g.bindFramebuffer(g.FRAMEBUFFER,tile.layer[tile.l].f);
  g.readPixels(0,0,TILE,TILE,g.RGBA,g.UNSIGNED_BYTE,bytes);
  if(g.getError()!==g.NO_ERROR)throw Error('GPU thumbnail tile read failed');
  return bytes;
 }
 retirePreview(id){const v=this.previews.get(id);if(v?.tiles){retireSparsePreview(this,v);return;}if(v){for(const key of v.keys)this.dirtyConfirmed.add(key);this.release(v.prefix);this.release(v.tail);this.previews.delete(id);}}
 cancelStroke(id,keys,surfaceKey){for(const key of keys){const qualified=surfaceTileKey(surfaceKey,key),t=this.tiles.get(qualified);if(t?.active!==id)continue;for(const s of t.stroke??[])this.release(s);t.stroke=null;t.active=null;t.preset=t.previousPreset??emptyPreset;delete t.previousPreset;if(t.uncommittedOwner===id){for(const s of t.layer)this.release(s);this.tiles.delete(qualified);}this.dirtyConfirmed.add(key);}this.dropHistory([id]);}
 invalidateTiles(keys,surfaceKey='default'){this.imageHistory?.invalidate(surfaceKey,keys);for(const key of keys){const qualified=surfaceTileKey(surfaceKey,key),t=this.tiles.get(qualified);if(t){for(const s of t.layer)this.release(s);if(t.stroke)for(const s of t.stroke)this.release(s);this.tiles.delete(qualified);}if(!this.layered)this.archiveIds.delete(key);this.dirtyConfirmed.add(key);}}
 clear(){for(const item of this.lowerCache?.values()??[])this.release(item.image);this.lowerCache?.clear();this.imageHistory?.clear();this.presentationPyramid.clear();for(const id of this.previews.keys())this.retirePreview(id);for(const id of [...this.historyPatches.keys()])this.historyRelease(id);for(const t of this.tiles.values()){for(const s of t.layer)this.release(s);if(t.stroke)for(const s of t.stroke)this.release(s);}this.tiles.clear();this.dirtyConfirmed.clear();this.archiveIds.clear();this.archivedThrough=-1;for(const a of this.strokeScratch??[])this.release(a);this.strokeScratch=[];
 if(!this.liveTarget)return;
 this.liveTarget.exterior=undefined;
 this.gl.bindFramebuffer(this.gl.FRAMEBUFFER,this.liveTarget.f);this.gl.clearColor(0,0,0,0);this.gl.clear(this.gl.COLOR_BUFFER_BIT);}
 destroy(){this.imageHistory?.destroy();if(this.viewFence)this.gl.deleteSync(this.viewFence);if(this.fence)this.gl.deleteSync(this.fence);this.pending?.reject(Error('renderer destroyed'));this.pending=null;this.fence=null;this.viewportCache.destroy();this.presentationPyramid.destroy();this.clear();this.release(this.readStrip);for(const s of this.images.values())this.release(s);if(this.liveTarget)this.release(this.liveTarget);this.release(this.blankTarget);this.release(this.archiveTarget);this.release(this.referenceImage);this.release(this.zeroLive);this.release(this.zeroStroke);this.release(this.zeroLayer);this.gl.deleteSampler(this.presentClamp);this.gl.deleteSampler(this.presentRepeat);for(const [_,p]of this.resources)this.gl.deleteProgram(p);this.gl.deleteBuffer(this.buffer);this.gl.deleteVertexArray(this.vao);this.uniforms.clear();}
}
// One bounded staging buffer and one queue submission per group, including
// clipped right/bottom tiles. The returned layer owns its bytes before unmap.
export async function readGpuLayer(device,tiles,width,height){
 const out=new Uint8ClampedArray(width*height*4);
 if(!tiles.length)return out;
 const batch=Math.min(32,tiles.length),bytes=TILE*TILE*4;
 const buffer=device.createBuffer({size:batch*bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
 try{
  for(let at=0;at<tiles.length;at+=batch){
   const n=Math.min(tiles.length-at,batch),encoder=device.createCommandEncoder();
   for(let i=0;i<n;i++){
    const tile=tiles[at+i];
    encoder.copyTextureToBuffer({texture:tile.layer[tile.l]},{buffer,offset:i*bytes,bytesPerRow:TILE*4},[TILE,TILE]);
   }
   device.queue.submit([encoder.finish()]);
   await buffer.mapAsync(GPUMapMode.READ,0,n*bytes);
   const pixels=new Uint8Array(buffer.getMappedRange(0,n*bytes));
   for(let i=0;i<n;i++){
    const {x,y}=tiles[at+i],w=Math.min(TILE,width-x),h=Math.min(TILE,height-y);
    for(let row=0;row<h;row++){
     const start=i*bytes+row*TILE*4;
     out.set(pixels.subarray(start,start+w*4),((row+y)*width+x)*4);
    }
   }
   buffer.unmap();
  }
  return out;
 }finally{buffer.destroy();}
}
class WebGpuBackend {
 // WebGPU resolves completion independently; WebGL fences are polled by the RAF loop.
 constructor(canvas,width,height,device,adapter,sparse=false,tiled=false){this.tiledPresentation=tiled;this.sparsePreview=sparse;this.immediatePreview=true;this.canvas=canvas;this.width=width;this.height=height;this.presentationHeld=false;this.historyPatches=new Map;this.historyOrder=[];this.historyReservedBytes=0;this.historyRejectedId=-1;this.historyRetired=null;this.historyRetirementPeak=0;this.device=device;this.adapter=adapter;this.tiles=new Map;this.surfaceStack=['default'];this.layered=false;this.previews=new Map;this.dirtyConfirmed=new Set;this.archiveIds=new Map;this.archivedThrough=-1;this.obsoleteFinished=0;this.images=new Map;this.maskKeys=new WeakMap;this.transient=[];this.error=null;this.device.lost.then(i=>{this.error=Error('GPU device lost: '+i.reason+'; raw strokes remain exportable');});this.device.addEventListener('uncapturederror',e=>{this.error=e.error;});this.info={backend:'WebGPU',adapter:adapter.info?.description??'unspecified',hardwareVerified:false,desynchronized:false,alpha:false,premultipliedAlpha:false,artworkAlpha:true,presentationOpaque:true};}
 async initialize(){const d=this.device;this.format=navigator.gpu.getPreferredCanvasFormat();const tex=(binding,sampleType='unfilterable-float')=>({binding,visibility:GPUShaderStage.COMPUTE|GPUShaderStage.FRAGMENT,texture:{sampleType}});const u={binding:0,visibility:GPUShaderStage.COMPUTE|GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'uniform'}};
  this.depositLayout=d.createBindGroupLayout({entries:[u,tex(1),{binding:2,visibility:GPUShaderStage.COMPUTE,storageTexture:{access:'write-only',format:'rgba32float'}},{binding:3,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}},tex(4),tex(5),tex(6),{binding:7,visibility:GPUShaderStage.COMPUTE,storageTexture:{access:'write-only',format:'rgba8unorm'}}]});
  this.liveLayout=d.createBindGroupLayout({entries:[u,{binding:1,visibility:GPUShaderStage.VERTEX,buffer:{type:'read-only-storage'}},tex(2),tex(3)]});const displayEntries=[u,tex(1),tex(2),...Array.from({length:8},(_,i)=>tex(i+3)),tex(11)];this.displayLayout=d.createBindGroupLayout({entries:displayEntries});if(this.sparsePreview){
   this.feedbackLayout=d.createBindGroupLayout({entries:[...displayEntries,tex(12)]});
   this.blendLayout=d.createBindGroupLayout({entries:[...displayEntries,tex(12),tex(13),tex(14)]});
  }
  d.pushErrorScope('validation');
  const modules=new Map();
  const module=code=>{
   if(!modules.has(code))modules.set(code,d.createShaderModule({code}));
   return modules.get(code);
  };
  await Promise.all([S.wgDeposit,S.wgLive,S.wgDisplay,PRESENT_WGSL,PRESENT_WGSL_LINEAR].map(async code=>{const info=await module(code).getCompilationInfo();const errors=info.messages.filter(x=>x.type==='error');if(errors.length)throw Error(errors.map(x=>x.message).join('\n'));}));
  this.deposit=await d.createComputePipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.depositLayout]}),compute:{module:module(B.wgDeposit),entryPoint:'main'}});
  this.live=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.liveLayout]}),vertex:{module:module(B.wgLive),entryPoint:'vertex'},fragment:{module:module(B.wgLive),entryPoint:'fragment',targets:[{format:'rgba16float',blend:{color:{operation:'max',srcFactor:'one',dstFactor:'one'},alpha:{operation:'max',srcFactor:'one',dstFactor:'one'}}}]},primitive:{topology:'triangle-list'}});
  this.liveSolid=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.liveLayout]}),vertex:{module:module(B.wgLive),entryPoint:'vertex'},fragment:{module:module(B.wgLive),entryPoint:'fragmentSolid',targets:[{format:'rgba16float',blend:{color:{operation:'max',srcFactor:'one',dstFactor:'one'},alpha:{operation:'max',srcFactor:'one',dstFactor:'one'}}}]},primitive:{topology:'triangle-list'}});
  this.liveFlow=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.liveLayout]}),vertex:{module:module(B.wgLive),entryPoint:'vertex'},fragment:{module:module(B.wgLive),entryPoint:'fragment',targets:[{format:'rgba16float',blend:{color:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'},alpha:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'}}}]},primitive:{topology:'triangle-list'}});
  const depthPipeline=(entry,write)=>d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.liveLayout]}),vertex:{module:module(B.wgLive),entryPoint:'vertex'},fragment:{module:module(B.wgLive),entryPoint:entry,targets:[{format:'rgba16float',blend:{color:{operation:'max',srcFactor:'one',dstFactor:'one'},alpha:{operation:'max',srcFactor:'one',dstFactor:'one'}}}]},primitive:{topology:'triangle-list'},depthStencil:{format:'depth24plus',depthWriteEnabled:write,depthCompare:'less'}});this.liveDepth=await depthPipeline('fragmentSolid',false);this.liveOpaque=await depthPipeline('fragmentOpaqueSolid',true);
  this.foundationDeposit=await d.createComputePipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.depositLayout]}),compute:{module:module(S.wgDeposit),entryPoint:'main'}});
  this.foundationLive=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.liveLayout]}),vertex:{module:module(S.wgLive),entryPoint:'vertex'},fragment:{module:module(S.wgLive),entryPoint:'fragment',targets:[{format:'rgba16float',blend:{color:{operation:'max',srcFactor:'one',dstFactor:'one'},alpha:{operation:'max',srcFactor:'one',dstFactor:'one'}}}]},primitive:{topology:'triangle-list'}});
  this.foundationSweep=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.liveLayout]}),vertex:{module:module(S.wgLive),entryPoint:'vertex'},fragment:{module:module(S.wgLive),entryPoint:'fragmentSweep',targets:[{format:'rgba16float',blend:{color:{operation:'max',srcFactor:'one',dstFactor:'one'},alpha:{operation:'max',srcFactor:'one',dstFactor:'one'}}}]},primitive:{topology:'triangle-list'}});
  this.foundationSweepPlain=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.liveLayout]}),vertex:{module:module(S.wgLive),entryPoint:'vertex'},fragment:{module:module(S.wgLive),entryPoint:'fragmentSweepPlain',targets:[{format:'rgba16float',blend:{color:{operation:'max',srcFactor:'one',dstFactor:'one'},alpha:{operation:'max',srcFactor:'one',dstFactor:'one'}}}]},primitive:{topology:'triangle-list'}});
  this.foundationFlow=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.liveLayout]}),vertex:{module:module(S.wgLive),entryPoint:'vertex'},fragment:{module:module(S.wgLive),entryPoint:'fragment',targets:[{format:'rgba16float',blend:{color:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'},alpha:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'}}}]},primitive:{topology:'triangle-list'}});
  this.sweepDisplay=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.displayLayout]}),vertex:{module:module(S.wgDisplay),entryPoint:'vertex'},fragment:{module:module(S.wgDisplay),entryPoint:'fragmentSweepDisplay',targets:[{format:this.format}]},primitive:{topology:'triangle-list'}});
  this.display=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.displayLayout]}),vertex:{module:module(S.wgDisplay),entryPoint:'vertex'},fragment:{module:module(S.wgDisplay),entryPoint:'fragment',targets:[{format:this.format}]},primitive:{topology:'triangle-list'}});
  this.displayLayered=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.displayLayout]}),vertex:{module:module(S.wgDisplay),entryPoint:'vertex'},fragment:{module:module(S.wgDisplay),entryPoint:'fragment',targets:[{format:this.format,blend:{color:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'},alpha:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'}}}]},primitive:{topology:'triangle-list'}});
  this.sweepDisplayLayered=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.displayLayout]}),vertex:{module:module(S.wgDisplay),entryPoint:'vertex'},fragment:{module:module(S.wgDisplay),entryPoint:'fragmentSweepDisplay',targets:[{format:this.format,blend:{color:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'},alpha:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'}}}]},primitive:{topology:'triangle-list'}});
  this.presentLayout=d.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},{binding:1,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'uniform'}},{binding:2,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering'}}]});this.presentUniform=d.createBuffer({size:64,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  this.present=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.presentLayout]}),vertex:{module:module(PRESENT_WGSL),entryPoint:'vertex'},fragment:{module:module(PRESENT_WGSL),entryPoint:'fragment',targets:[{format:this.format}]},primitive:{topology:'triangle-list'}});
  this.presentLinear=await d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.presentLayout]}),vertex:{module:module(PRESENT_WGSL_LINEAR),entryPoint:'vertex'},fragment:{module:module(PRESENT_WGSL_LINEAR),entryPoint:'fragment',targets:[{format:this.format}]},primitive:{topology:'triangle-list'}});
  this.presentClamp=d.createSampler({magFilter:'linear',minFilter:'linear',addressModeU:'clamp-to-edge',addressModeV:'clamp-to-edge'});this.presentRepeat=d.createSampler({magFilter:'linear',minFilter:'linear',addressModeU:'repeat',addressModeV:'repeat'});
  this.presentationPyramid=new PresentationPyramid(this,PRESENT_GL_VERTEX);this.presentationPyramid.initialize();this.viewportCache=new ViewportCache(this);
  const error=await d.popErrorScope();if(error)throw error;
  this.context=this.canvas.getContext('webgpu');this.context.configure({device:d,format:this.format,alphaMode:this.tiledPresentation?'premultiplied':'opaque',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_DST});this.liveTarget=d.createTexture({size:[this.width,this.height],format:this.format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});this.archiveTarget=d.createTexture({size:[this.sparsePreview?1:this.width,this.sparsePreview?1:this.height],format:this.format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});this.referenceImage=d.createTexture({size:[512,512],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});d.queue.writeTexture({texture:this.referenceImage},makeReferencePattern(),{bytesPerRow:512*4},[512,512]);this.zeroStroke=this.texture(TILE,TILE,'rgba32float');this.zeroLayer=this.texture(TILE,TILE,'rgba8unorm');this.defaultImage=this.image(null);this.zeroLive=this.texture(1,1,'rgba16float');this.zeroTailTile=this.texture(TILE,TILE,'rgba16float');this.zeroPresentTile=d.createTexture({size:[TILE,TILE],format:this.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.RENDER_ATTACHMENT});
  await this.presentCurrent();
 }
 texture(w,h,format){return this.device.createTexture({size:[w,h],format,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});}
 image(mask){let key=mask?this.maskKeys.get(mask):'default';if(mask&&!key){key=JSON.stringify(mask);this.maskKeys.set(mask,key);}if(this.images.has(key))return this.images.get(key);const w=mask?.width??1,h=mask?.height??1,a=new Uint8Array(w*h*4);for(let i=0;i<w*h;i++)a[i*4]=Math.round((mask?.alpha[i]??1)*255);const t=this.texture(w,h,'rgba8unorm');this.device.queue.writeTexture({texture:t},a,{bytesPerRow:w*4},[w,h]);this.images.set(key,t);return t;}
 buffer(a,usage){const b=this.device.createBuffer({size:Math.max(16,a.byteLength),usage:usage|GPUBufferUsage.COPY_DST});this.device.queue.writeBuffer(b,0,a);this.transient.push(b);return b;}
 group(layout,entries){return this.device.createBindGroup({layout,entries:entries.map((resource,binding)=>({binding,resource:resource.createView?resource.createView():resource.buffer?resource:{buffer:resource}}))});}
 tile(key,surfaceKey='default'){const qualified=surfaceTileKey(surfaceKey,key);let t=this.tiles.get(qualified);if(!t){if(this.tiles.size>=4096)throw Error('document tile limit');const [x,y]=key.split(',').map(Number);t={key,surfaceKey,x:x*TILE,y:y*TILE,layer:[this.texture(TILE,TILE,'rgba8unorm'),this.texture(TILE,TILE,'rgba8unorm')],l:0,stroke:null,s:0,active:null,preset:emptyPreset};this.tiles.set(qualified,t);}return t;}
 setSurfaceStack(surfaceKeys){orderSurfaces(this,surfaceKeys);}
 historyTouch(id){const i=this.historyOrder.indexOf(id);if(i>=0)this.historyOrder.splice(i,1);this.historyOrder.push(id);}
 historyRelease(id){const patch=this.historyPatches.get(id);if(!patch)return;for(const p of patch.tiles.values()){this.retireHistoryTexture(p.before);if(p.after)this.retireHistoryTexture(p.after);}this.historyReservedBytes=Math.max(0,this.historyReservedBytes-patch.tiles.size*HISTORY_TILE_RESERVATION);this.historyPatches.delete(id);const i=this.historyOrder.indexOf(id);if(i>=0)this.historyOrder.splice(i,1);}
 retireHistoryTexture(texture){if(this.historyRetired){this.historyRetired.push(texture);this.historyRetirementPeak=Math.max(this.historyRetirementPeak,this.historyRetired.length*TILE*TILE*4);}else texture.destroy();}
 historyReserve(id){while(this.historyReservedBytes+HISTORY_TILE_RESERVATION>(this.historyBudget??HISTORY_GPU_BUDGET)){const victim=this.historyOrder.find(x=>x!==id);if(victim===undefined)return false;this.historyRelease(victim);}this.historyReservedBytes+=HISTORY_TILE_RESERVATION;return true;}
 captureBefore(id,key,t,preset,e){if(this.imageHistory){this.imageHistory.before(id,key,t,preset,e);return;}if(this.presentationHeld||this.historyRejectedId===id)return;let patch=this.historyPatches.get(id);if(!patch){patch={state:'applied',tiles:new Map};this.historyPatches.set(id,patch);this.historyTouch(id);}const qualified=surfaceTileKey(t.surfaceKey,key);if(patch.tiles.has(qualified))return;if(!this.historyReserve(id)){this.historyRelease(id);this.historyRejectedId=id;return;}const before=this.texture(TILE,TILE,'rgba8unorm');e.copyTextureToTexture({texture:t.layer[t.l]},{texture:before},[TILE,TILE]);patch.tiles.set(qualified,{surfaceKey:t.surfaceKey,key,before,after:null,beforeCommittedId:t.committedId??-1,beforePreset:t.preset,afterPreset:preset,beforeArchiveId:this.layered?undefined:this.archiveIds.get(key),afterArchiveId:undefined});}
 async undoCommit(id){const patch=this.historyPatches.get(id);if(!patch||patch.state!=='applied')return false;const e=this.device.createCommandEncoder();for(const p of patch.tiles.values()){const t=this.tiles.get(surfaceTileKey(p.surfaceKey,p.key));if(!t)return false;if(!p.after){p.after=this.texture(TILE,TILE,'rgba8unorm');e.copyTextureToTexture({texture:t.layer[t.l]},{texture:p.after},[TILE,TILE]);p.afterArchiveId=this.layered?undefined:this.archiveIds.get(p.key);}e.copyTextureToTexture({texture:p.before},{texture:t.layer[t.l]},[TILE,TILE]);t.committedId=p.beforeCommittedId;t.preset=p.beforePreset;if(!this.layered){if(p.beforeArchiveId===undefined)this.archiveIds.delete(p.key);else this.archiveIds.set(p.key,p.beforeArchiveId);}this.dirtyConfirmed.add(p.key);}this.device.queue.submit([e.finish()]);await this.device.queue.onSubmittedWorkDone();patch.state='undone';this.historyTouch(id);return true;}
 async redoCommit(id){const patch=this.historyPatches.get(id);if(!patch||patch.state!=='undone')return false;const e=this.device.createCommandEncoder();for(const p of patch.tiles.values()){const t=this.tiles.get(surfaceTileKey(p.surfaceKey,p.key));if(!t||!p.after)return false;e.copyTextureToTexture({texture:p.after},{texture:t.layer[t.l]},[TILE,TILE]);t.committedId=id;t.preset=p.afterPreset;if(!this.layered){if(p.afterArchiveId===undefined)this.archiveIds.delete(p.key);else this.archiveIds.set(p.key,p.afterArchiveId);}this.dirtyConfirmed.add(p.key);}this.device.queue.submit([e.finish()]);await this.device.queue.onSubmittedWorkDone();patch.state='applied';this.historyTouch(id);return true;}
 dropHistory(ids){this.imageHistory?.drop(ids);for(const id of ids)this.historyRelease(id);}
 setPresentationHeld(held){this.presentationHeld=held;}
 setViewTransform(values){this.viewTransform=new Float32Array(values);}
 encodePresentation(e,direct=false,refresh=false){if(this.tiledPresentation)return true;const v=this.viewTransform??new Float32Array([this.canvas.width,this.canvas.height,this.canvas.clientWidth||this.width,this.canvas.clientHeight||this.height,this.width,this.height,1,0,0,0,1,1,0,0,0,0]);resizePresentation(this,v);return this.viewportCache.encodeGpu(e,v,direct,refresh);}
 presentView(){if(this.error)throw this.error;if(this.viewSubmission)return false;
  this.viewSubmission=true;this.presentCurrent(true).catch(e=>{this.error=e;}).finally(()=>{this.viewSubmission=false;});return true;
 }
 async presentCurrent(direct=false){if(this.tiledPresentation)return;const d=this.device,e=d.createCommandEncoder();if(!this.encodePresentation(e,direct,true))return;d.queue.submit([e.finish()]);await d.queue.onSubmittedWorkDone();}
 async render(snapshot,jobs,states=[]){const submissionStart=performance.now(),diagnostics={publishedCommands:0,liveCommands:0,dirtyTiles:0,tailClearPixels:0,previewPasses:0,compositedTiles:0,compositedLayerPasses:0};const dirty=new Set(this.dirtyConfirmed);this.dirtyConfirmed.clear();if(this.error)throw this.error;const d=this.device,e=d.createCommandEncoder();const archivedResources=[];const historyRetired=[];this.historyRetired=historyRetired;try{
  applyQueuedHistory(this,e,dirty);if(!deferHistoryComposition(this,states,dirty)){if(this.sparsePreview)renderSparseGpu(this,e,states,dirty,diagnostics);else referenceFeedbackGpu.call(this,e,states,dirty,diagnostics,archivedResources,{parameters,pack,publishedCommands,livePrefixCommands,previewDirty,previewBatches,tileViewport,surfaceTileKey,emptyPreset});}
  diagnostics.presentationSubmitted=!this.presentationHeld&&this.encodePresentation(e);Object.assign(diagnostics,this.viewportCache.last);
  // Keep dispatch boundaries unchanged; solid coverage needs no second target.
  const batch=jobs.length?packFormalBatch(jobs):null,uniformBuffer=batch?this.buffer(batch.params,GPUBufferUsage.UNIFORM):null,commandBuffer=batch?this.buffer(batch.commands,GPUBufferUsage.STORAGE):null;diagnostics.formalParameterBuffers=batch?2:0;diagnostics.formalParameterBytes=batch?batch.params.byteLength+batch.commands.byteLength:0;const retired=[...archivedResources];for(const [index,job]of jobs.entries()){if(job.skip)continue;noteFormalPublication(this,job,diagnostics);const existed=this.tiles.has(surfaceTileKey(job.surfaceKey,job.key)),t=this.tile(job.key,job.surfaceKey),solid=continuous(job.preset);if(!existed)t.uncommittedOwner=job.id;if(!job.commit)this.captureBefore(job.id,job.key,t,job.preset,e);if(t.active!==job.id&&!job.commit){if(t.stroke)retired.push(...t.stroke);t.stroke=[this.texture(TILE,TILE,solid?'rgba16float':'rgba32float')];if(!solid)t.stroke.push(this.texture(TILE,TILE,'rgba32float'));diagnostics.formalStrokeTextures=(diagnostics.formalStrokeTextures??0)+t.stroke.length;diagnostics.formalAllocatedBytes=(diagnostics.formalAllocatedBytes??0)+TILE*TILE*(solid?8:16)*t.stroke.length;t.s=0;t.active=job.id;t.previousPreset=t.preset;t.preset=job.preset;}if(!t.stroke)throw Error('commit has no stroke');const cb={buffer:commandBuffer,offset:batch.offsets[index],size:batch.sizes[index]},ub={buffer:uniformBuffer,offset:index*256,size:256};if(solid&&!job.commit){const pass=e.beginRenderPass({colorAttachments:[{view:t.stroke[t.s].createView(),loadOp:'load',storeOp:'store'}]});pass.setPipeline(this.liveSolid);pass.setBindGroup(0,this.group(this.liveLayout,[ub,cb,this.image(job.preset.mask),this.image(job.preset.texture)]));pass.draw(6,job.commands.length);pass.end();}else{const gp=this.group(this.depositLayout,[ub,t.stroke[t.s],solid?this.zeroStroke:t.stroke[1-t.s],cb,this.image(job.preset.mask),this.image(job.preset.texture),t.layer[t.l],t.layer[1-t.l]]);const cp=e.beginComputePass();cp.setPipeline(job.preset.__foundation?this.foundationDeposit:this.deposit);cp.setBindGroup(0,gp);cp.dispatchWorkgroups(16,16);cp.end();}if(job.commit){t.l=1-t.l;t.committedId=job.id;this.imageHistory?.after(job.id,job.key,t,e);t.active=null;delete t.uncommittedOwner;delete t.previousPreset;if(!this.layered&&(this.archiveIds.get(job.key)??Infinity)<=job.id)this.archiveIds.delete(job.key);retired.push(...t.stroke);t.stroke=null;}else if(!solid)t.s=1-t.s;}
  d.queue.submit([e.finish()]);this.lastSubmission={...diagnostics,cpuSubmitMs:performance.now()-submissionStart};await d.queue.onSubmittedWorkDone();for(const b of this.transient)b.destroy();this.transient=[];for(const t of retired)t.destroy();if(this.error)throw this.error;
  }finally{this.historyRetired=null;for(const texture of historyRetired)texture.destroy();}
 }
 async readViewport(){const d=this.device,w=this.width,h=this.height,stride=Math.ceil(w*4/256)*256,b=d.createBuffer({size:stride*h,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),e=d.createCommandEncoder();e.copyTextureToBuffer({texture:this.liveTarget},{buffer:b,bytesPerRow:stride},[w,h]);d.queue.submit([e.finish()]);await b.mapAsync(GPUMapMode.READ);const a=new Uint8Array(b.getMappedRange()),out=new Uint8ClampedArray(w*h*4),bgra=this.format.startsWith('bgra');for(let y=0;y<h;y++)for(let x=0;x<w;x++){const src=y*stride+x*4,dst=(y*w+x)*4;out[dst]=a[src+(bgra?2:0)];out[dst+1]=a[src+1];out[dst+2]=a[src+(bgra?0:2)];out[dst+3]=a[src+3];}b.unmap();b.destroy();return out;}
 async read(surfaceKey='default'){
  const tiles=[];
  for(const tile of this.tiles.values())if(tile.surfaceKey===surfaceKey)tiles.push(tile);
  return readGpuLayer(this.device,tiles,this.width,this.height);
 }
 async readTile(surfaceKey='default',key='0,0'){
  const tile=this.tiles.get(surfaceTileKey(surfaceKey,key));if(!tile)return null;
  const d=this.device,buffer=d.createBuffer({size:TILE*TILE*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  try{
   const encoder=d.createCommandEncoder();
   encoder.copyTextureToBuffer({texture:tile.layer[tile.l]},{buffer,bytesPerRow:TILE*4},[TILE,TILE]);
   d.queue.submit([encoder.finish()]);
   await buffer.mapAsync(GPUMapMode.READ);
   const result=new Uint8Array(TILE*TILE*4);
   result.set(new Uint8Array(buffer.getMappedRange()));
   buffer.unmap();
   return result;
  }finally{buffer.destroy();}
 }
 retirePreview(id){const v=this.previews.get(id);if(v?.tiles){retireSparsePreview(this,v);return;}if(v){for(const key of v.keys)this.dirtyConfirmed.add(key);v.prefix.destroy();v.tail.destroy();v.depth?.destroy();this.previews.delete(id);}}
 cancelStroke(id,keys,surfaceKey){for(const key of keys){const qualified=surfaceTileKey(surfaceKey,key),t=this.tiles.get(qualified);if(t?.active!==id)continue;for(const s of t.stroke??[])s.destroy();t.stroke=null;t.active=null;t.preset=t.previousPreset??emptyPreset;delete t.previousPreset;if(t.uncommittedOwner===id){for(const s of t.layer)s.destroy();this.tiles.delete(qualified);}this.dirtyConfirmed.add(key);}this.dropHistory([id]);}
 invalidateTiles(keys,surfaceKey='default'){this.imageHistory?.invalidate(surfaceKey,keys);for(const key of keys){const qualified=surfaceTileKey(surfaceKey,key),t=this.tiles.get(qualified);if(t){for(const s of t.layer)s.destroy();if(t.stroke)for(const s of t.stroke)s.destroy();this.tiles.delete(qualified);}if(!this.layered)this.archiveIds.delete(key);this.dirtyConfirmed.add(key);}}
 clear(){this.imageHistory?.clear();this.presentationPyramid.clear();for(const id of this.previews.keys())this.retirePreview(id);for(const id of [...this.historyPatches.keys()])this.historyRelease(id);for(const t of this.tiles.values()){for(const s of t.layer)s.destroy();if(t.stroke)for(const s of t.stroke)s.destroy();}this.tiles.clear();this.dirtyConfirmed.clear();this.archiveIds.clear();this.archivedThrough=-1;const e=this.device.createCommandEncoder(),p=e.beginRenderPass({colorAttachments:[{view:this.liveTarget.createView(),clearValue:{r:0,g:0,b:0,a:0},loadOp:'clear',storeOp:'store'}]});p.end();this.device.queue.submit([e.finish()]);}
 destroy(){this.imageHistory?.destroy();this.viewportCache.destroy();this.presentationPyramid.destroy();this.clear();for(const t of this.images.values())t.destroy();this.liveTarget.destroy();this.archiveTarget.destroy();this.referenceImage.destroy();this.presentUniform.destroy();this.zeroLive.destroy();this.zeroTailTile.destroy();this.zeroStroke.destroy();this.zeroLayer.destroy();this.zeroPresentTile.destroy();this.context.unconfigure();this.device.destroy();}
}
// Full precision, sparse 128px feedback. Formal deposition and brush reconstruction
// are unchanged. The pool is bounded independently of retained canonical history.
const PREVIEW_POOL_BUDGET=16*1024*1024,PREVIEW_LIMIT=256*1024*1024;
// A layout/DPR change first reprojects the retained backing. Reallocation
// happens only when a replacement presentation will actually be submitted.
function resizePresentation(b,view){const c=b.canvas;if(c.width!==view[0])c.width=view[0];if(c.height!==view[1])c.height=view[1];}
// A held CPU overlay remains the sole visible owner until the GPU fence
// and picture acknowledgement. Only the final, complete set of tile commits
// can be composed in that same GL submission. A partial commit would leak
// an unfinished stroke under its own preview.
export function canComposeFinalInk(b,jobs,queue,ended,states){
 if(!jobs.length||jobs.length>16||states.length||!b.gl||!b.unified||!b.windowedComposite||
    b.presentationHeld||b.paintTiles?.size||b.dirtyConfirmed.size||b.pendingHistory?.length||
    b.deferredHistoryDirty||b.previewPressure||b.previewGpuPending||b.previews.size||
    b.overlayHoldIds.size!==1||ended.size!==1)return false;
 const id=jobs[0].id,last=jobs.at(-1),tail=queue.at(-1);
 // Earlier submissions may already have committed hidden tiles of this
 // same stroke. Include them in the bounded final unit, never a second ID.
 if(b.overlayDirty.size&&(b.overlayDirty.size!==1||!b.overlayDirty.has(id)||
    b.overlayDirty.get(id).size+jobs.length>16))return false;
 return last.commit&&tail?.commit&&tail.id===id&&tail.key===last.key&&ended.has(id)&&
  b.overlayHoldIds.has(id)&&b.independentPreviewIds.has(id)&&jobs.every(j=>j.id===id);
}
export function publicationBatch(jobs,queue,ended,limit){
 let boundary=0,groups=0;
 for(let i=1;i<jobs.length;i++){
  if(jobs[i].id===jobs[i-1].id)continue;
  if(!ended.has(jobs[i-1].id))break;
  boundary=i;
  if(++groups>=limit||!ended.has(jobs[i].id))return jobs.slice(0,i);
 }
 if(!boundary)return jobs;
 // Every chunk of a split command list has the same ID. A trailing
 // commit alone doesn't prove this was the last tile for that ID.
 const id=jobs.at(-1).id;
 if(!jobs.at(-1).commit)return jobs.slice(0,boundary);
 const last=jobs.at(-1);
 // The commit keys of a stroke are unique and contiguous.
 for(let i=0;i<queue.length;i++){
  const job=queue[i];
  if(job.id===id&&job.commit&&job.key===last.key){
   if(queue[i+1]?.id===id)return jobs.slice(0,boundary);
   break;
  }
 }
 return jobs;
}

export function boundedFormalJobs(document,budget=2_000_000,limit=128){
 const candidates=document.peekMany(limit),out=[];let cost=0;
 for(const job of candidates){let work=job.commit?TILE*TILE:0;if(!job.commit){if(continuous(job.preset)||job.strandPass){if(job.strandPass==='bounded')work=TILE*TILE;const [tx,ty]=job.key.split(',').map(Number);for(const c of job.commands){const b=commandBounds(c);work+=Math.max(0,Math.min((tx+1)*TILE,b.x1)-Math.max(tx*TILE,b.x0))*Math.max(0,Math.min((ty+1)*TILE,b.y1)-Math.max(ty*TILE,b.y0));}}else work=TILE*TILE*job.commands.length;}if(out.length&&cost+work>budget)break;out.push(job);cost+=work;
 }return out;
}
async function initializeSparseBackend(b){
 b.sparsePreview=true;b.layered=true;b.previewBytes=0;b.previewPoolBytes=0;b.peakPreviewBytes=0;b.previewPool=[];b.previewLimitBytes=PREVIEW_LIMIT;b.previewPressure=false;b.previewDeferredFrames=0;
 if(b.gl){const g=b.gl;
  b.feedbackScratch=[b.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE),b.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE)];}
 else{const d=b.device;const make=async(code,entry,format,blend)=>{const module=d.createShaderModule({code});return d.createRenderPipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[b.feedbackLayout]}),vertex:{module,entryPoint:'vertex'},fragment:{module,entryPoint:entry,targets:[{format,...(blend?{blend}:{})}]},primitive:{topology:'triangle-list'}});};b.feedbackCompose=await make(S.wgFeedbackCompose,'fragment','rgba8unorm');b.feedbackDirect=await make(S.wgFeedbackDirect.replace('return vec4f(d.rgb*d.a,d.a);','return vec4f(d.rgb*d.a,d.a)*p.v[7].w*clipCoverage(q)*shapeCoverage(q);'),'fragment',b.format,{color:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'},alpha:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'}});b.feedbackTile=await make(S.wgFeedbackTile.replace('return vec4f(color.rgb*color.a,color.a);','return vec4f(color.rgb*color.a,color.a)*p.v[7].w*clipCoverage(q)*shapeCoverage(q);'),'fragment',b.format,{color:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'},alpha:{operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'}});b.feedbackScratch=[b.texture(TILE,TILE,'rgba8unorm'),b.texture(TILE,TILE,'rgba8unorm')];}
}
function clearPreviewPool(b){for(const t of b.previewPool)dropPreviewTile(b,t);b.previewPool=[];b.previewPoolBytes=0;}
function dropPreviewTile(b,t){if(b.gl){b.release(t.prefix);b.release(t.tail);}else{t.prefix.destroy();t.tail.destroy();t.depth?.destroy();}}
function acquirePreviewTile(b,depth){
 const bytes=TILE*TILE*(16+(depth?4:0)),limit=b.previewLimitBytes??PREVIEW_LIMIT;let index=b.previewPool.findIndex(t=>t.hasDepth===depth),t;
 if(index>=0){t=b.previewPool.splice(index,1)[0];b.previewPoolBytes-=t.bytes;}else{while(b.previewPool.length&&b.previewBytes+b.previewPoolBytes+bytes>limit){const old=b.previewPool.shift();b.previewPoolBytes-=old.bytes;dropPreviewTile(b,old);}if(b.previewBytes+b.previewPoolBytes+bytes>limit)throw Error('Preview memory limit reached; accepted canonical input remains retained');
  if(b.gl){const g=b.gl;t={prefix:b.surface(TILE,TILE,g.RGBA16F,g.HALF_FLOAT,depth),tail:b.surface(TILE,TILE,g.RGBA16F,g.HALF_FLOAT)};}
  else t={prefix:b.texture(TILE,TILE,'rgba16float'),tail:b.texture(TILE,TILE,'rgba16float'),depth:depth?b.device.createTexture({size:[TILE,TILE],format:'depth24plus',usage:GPUTextureUsage.RENDER_ATTACHMENT}):null};
 }
 t.bytes=bytes;t.hasDepth=depth;t.fresh=true;t.depthFresh=true;b.previewBytes+=bytes;b.peakPreviewBytes=Math.max(b.peakPreviewBytes,b.previewBytes+b.previewPoolBytes);return t;
}
function retireSparsePreview(b,v){if(v.replacement){const next=v.replacement;v.replacement=null;retireSparsePreview(b,next);}for(const key of v.keys)b.dirtyConfirmed.add(key);for(const t of v.tiles.values()){b.previewBytes-=t.bytes;if(b.previewPoolBytes+t.bytes<=PREVIEW_POOL_BUDGET){b.previewPool.push(t);b.previewPoolBytes+=t.bytes;}else dropPreviewTile(b,t);}b.previews.delete(v.id);}
function destroySparse(b){
 for(const scratch of [...b.isolationScratch??[],...(b.isolationOutput?[b.isolationOutput]:[])]){
  if(b.gl){b.gl.deleteFramebuffer(scratch.f);b.gl.deleteTexture(scratch.t);}else scratch.destroy();
 }
 if(b.gl&&b.isolationPaste?.p)b.gl.deleteProgram(b.isolationPaste.p);
 b.isolationScratch=[];b.isolationOutput=null;b.isolationPaste=null;
 for(const key of b.gradientMapTextures?.keys()??[])releaseGradientMapTexture(b,key);
for(const mask of b.layerMaskTextures?.keys()??[])releaseLayerMaskTextures(b,mask);for(const v of [...b.previews.values()])if(v.tiles)retireSparsePreview(b,v);clearPreviewPool(b);for(const t of [...(b.feedbackScratch??[]),...(b.clipScratch??[]),...(b.layerBackdrop?[b.layerBackdrop]:[])])b.gl?b.release(t):t.destroy();}
// Preflight all allocations before consuming any published cursor. When the
// bounded preview cannot fit, retain the last complete image and drain formal
// work. Accepted samples and canonical jobs are never discarded or acknowledged
// as displayed by this temporary derived-image limit.
export function previewMemoryDemand(b,states){
 let bytes=b.previewBytes??0;
 // Unallocated queued tiles are reservations too, even when their snapshot
 // object is unchanged. They must fit before any canonical cursor advances.
 for(const old of b.previews.values())for(const v of [old,old.replacement].filter(Boolean))for(const key of v.pendingGpuWork?.keys()??[])if(!v.tiles.has(key))bytes+=TILE*TILE*(16+(continuous(v.preset)?4:0));
 for(const state of states){const old=b.previews.get(state.id),v=state.resetPreview&&old?.resetState!==state?(old?.replacement?.resetState===state?old.replacement:null):old;if(v?.lastState===state)continue;const keys=new Set,add=c=>{for(const key of keysFor(c,b.width,b.height))if(!v?.tiles.has(key)&&!v?.pendingGpuWork?.has(key))keys.add(key);};
  if(state.stableSource){const start=v?.stableCursor??0,end=state.stableEnd;if(!Number.isInteger(end)||end<start||end>state.stableSource.length)throw Error('invalid stable snapshot cursor');for(let i=start;i<end;i++)add(state.stableSource[i]);}
  else for(const c of state.stableCommands??[])if(c[13]>(v?.index??-1))add(c);
  for(const c of state.commands??[])add(c);bytes+=keys.size*TILE*TILE*(16+(continuous(state.preset)?4:0));
 }return bytes;
}
function prepareSparseMemory(b,states,dirty,diag){
 const demand=previewMemoryDemand(b,states);diag.previewDemandBytes=demand;
 if(demand>(b.previewLimitBytes??PREVIEW_LIMIT)){for(const key of dirty)b.dirtyConfirmed.add(key);b.previewPressure=true;b.previewDeferredFrames++;diag.previewDeferred=true;return false;}
 b.previewPressure=false;diag.previewDeferred=false;return true;
}
function newSparsePreview(state){return {id:state.id,preset:state.preset,surfaceKey:state.surfaceKey??'default',keys:new Set,index:-1,tiles:new Map,resetState:state.resetPreview?state:null};}
export function sparsePreviewTarget(b,state){
 let old=b.previews.get(state.id);if(!old){old=newSparsePreview(state);b.previews.set(old.id,old);}
 if(state.resetPreview&&old.resetState!==state){
  if(old.replacement?.resetState!==state){if(old.replacement){const stale=old.replacement;old.replacement=null;retireSparsePreview(b,stale);b.previews.set(old.id,old);}old.replacement=newSparsePreview(state);}
  return old.replacement;
 }return old;
}
export function publishSparseReplacements(b,dirty){
 for(const old of [...b.previews.values()]){const v=old.replacement;if(!v||v.pendingGpuWork?.size)continue;
  for(const key of old.keys)dirty.add(key);for(const key of v.keys)dirty.add(key);
  old.replacement=null;retireSparsePreview(b,old);b.previews.set(v.id,v);
 }
}
function sparseWork(b,state,dirty,diag){
 const v=sparsePreviewTarget(b,state);
 if(v.lastState===state)return null;if(v.surfaceKey!==(state.surfaceKey??'default'))throw Error('Preview surface changed');v.lastState=state;
 const p=state.preset,live=state.commands??[],published=publishedCommands(state,v),{stable,vertexCount,sectors}=livePrefixCommands(v,p,published,b.width,b.height,live),oldTail=v.tailKeys??new Set;
 previewDirty(v,stable,live,b.width,b.height,dirty,state.inputTip?.t??state.tip?.t??Infinity);diag.publishedCommands+=stable.length;diag.liveCommands+=live.length;
 const work=new Map;const entry=key=>{let e=work.get(key);if(!e)work.set(key,e={key,stable:[],live:[],clear:oldTail.has(key)});return e;};for(const key of oldTail)entry(key);for(const [commands,name]of [[stable,'stable'],[live,'live']])for(const c of commands)for(const key of keysFor(c,b.width,b.height))entry(key)[name].push(c);
 return {v,p,work,vertexCount,sectors};
}
function sparseLayer(b,key,surfaceKey,ordered){
 const id=surfaceTileKey(surfaceKey,key);
 const live=b.paintTiles?.get(id);
 const t=live&&!live.above?live:b.tiles.get(id),overlays=[];for(const v of ordered??[...b.previews.values()].sort((a,b)=>a.id-b.id)){if(v.surfaceKey!==surfaceKey||v.id<=(t?.committedId??-1))continue;const tile=v.tiles.get(key);if(tile)overlays.push({id:v.id,preset:v.preset,texture:tile.prefix},{id:v.id,preset:v.preset,texture:tile.tail});}return {t,overlays};}
function sparseLayers(b,key){
 const layers=[],ordered=[...b.previews.values()].sort((a,b)=>a.id-b.id);
 for(const surfaceKey of b.surfaceStack){
  const style=b.surfaceStyles?.get(surfaceKey);
  if(style?.visible===false||(style?.opacity??1)===0)continue;
  const data=sparseLayer(b,key,surfaceKey,ordered);
  if(data.t||data.overlays.length||style?.blend?.gradientMap||style?.blend?.adjustment)layers.push({...data,opacity:style?.opacity??1,clipKey:style?.clipKey,mask:style?.mask,blend:style?.blend,isolation:style?.isolation});
  const paint=b.paintTiles?.get(surfaceTileKey(surfaceKey,key));
  if(paint?.above)layers.push({t:paint,overlays:[],opacity:1,isolation:style?.isolation});
 }
 return layers;
}
function isolationTransitions(layers){
 const result=[],path=[];
 for(const layer of layers){
  const next=layer.isolation??[];
  let common=0;
  while(common<path.length&&path[common]===next[common])common++;
  while(path.length>common){path.pop();result.push({group:'close',depth:path.length});}
  for(const id of next.slice(common)){result.push({group:'open',depth:path.length});path.push(id);}
  result.push(layer);
 }
 while(path.length){path.pop();result.push({group:'close',depth:path.length});}
 return result;
}
function writeIsolationGl(b,key,action,depth){
 const g=b.gl,[x,y,w,h]=tileViewport(key,b.width,b.height,b.width,b.height),top=b.height-y-h;
 if(!w||!h)return;
 const scratch=b.isolationScratch??=[];
 const under=scratch[depth]??=(b.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE));
 g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);g.viewport(0,0,b.width,b.height);g.disable(g.BLEND);
 const copy=target=>{
  g.bindTexture(g.TEXTURE_2D,target.t);
  g.copyTexSubImage2D(g.TEXTURE_2D,0,0,0,x,top,w,h);
 };
 if(action==='open'){
  copy(under);
  g.enable(g.SCISSOR_TEST);g.scissor(x,top,w,h);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.disable(g.SCISSOR_TEST);
  return;
 }
 const rendered=b.isolationOutput??=(b.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE));copy(rendered);
 g.bindFramebuffer(g.READ_FRAMEBUFFER,under.f);g.bindFramebuffer(g.DRAW_FRAMEBUFFER,b.liveTarget.f);
 g.blitFramebuffer(0,0,w,h,x,top,x+w,top+h,g.COLOR_BUFFER_BIT,g.NEAREST);
 g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);
 const program=b.isolationPaste??=b.program(S.glDisplayVertex,S.glFeedbackTile
  .replace('ivec2(q.x,127-q.y)','ivec2(q.x,int(min(128.,params[4].y-params[0].y))-1-q.y)')
  .replace('result=vec4(color.rgb*color.a,color.a);','result=color;'));
 const params=compositionParams(b,key,null,[]);
 g.enable(g.BLEND);g.blendEquation(g.FUNC_ADD);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
 b.use(program,params,{layer:rendered});g.drawArrays(g.TRIANGLES,0,6);g.disable(g.BLEND);
}
function openOrCloseIsolationGpu(b,e,key,action,depth){
 const [x,y,w,h]=tileViewport(key,b.width,b.height,b.width,b.height);
 if(!w||!h)return null;
 const d=b.device,create=()=>d.createTexture({size:[TILE,TILE],format:b.format,
  usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});
 const scratch=b.isolationScratch??=[],under=scratch[depth]??=create();
 const live={texture:b.liveTarget,origin:[x,y]};
 if(action==='open'){
  e.copyTextureToTexture(live,{texture:under},[w,h]);
  e.copyTextureToTexture({texture:b.zeroPresentTile},live,[w,h]);
  return null;
 }
 const group=b.isolationOutput??=create();
 e.copyTextureToTexture(live,{texture:group},[w,h]);
 e.copyTextureToTexture({texture:under},live,[w,h]);
 return group;
}
function pasteIsolationGpu(b,rp,key,output){
 const d=b.device;
 if(!b.isolationPaste){
  const module=d.createShaderModule({code:S.wgFeedbackTile.replace('return vec4f(color.rgb*color.a,color.a);','return color;')});
  const over={srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'};
  b.isolationPaste=d.createRenderPipeline({layout:d.createPipelineLayout({bindGroupLayouts:[b.feedbackLayout]}),
   vertex:{module,entryPoint:'vertex'},fragment:{module,entryPoint:'fragment',targets:[{format:b.format,blend:{color:over,alpha:over}}]},
   primitive:{topology:'triangle-list'}});
 }
 rp.setPipeline(b.isolationPaste);
 rp.setBindGroup(0,b.group(b.feedbackLayout,[b.buffer(compositionParams(b,key,null,[]),GPUBufferUsage.UNIFORM),
  output,b.zeroStroke,...Array(8).fill(b.zeroLive),b.archiveTarget,b.zeroLayer]));
 rp.draw(6);
}
function getClipInput(b,key,clipKey){
 if(clipKey===undefined)return null;
 const style=b.surfaceStyles?.get(clipKey);
 if(!style||style.visible===false||style.opacity===0)return {factor:0};
 if(!b.surfaceStack.includes(clipKey))return {factor:style.opacity};
 return {factor:style.opacity,layer:sparseLayer(b,key,clipKey),mask:style.mask};
}
function releaseLayerMaskTextures(b,mask){
 const textures=b.layerMaskTextures.get(mask);
 if(!textures)return;
 b.layerMaskTextures.delete(mask);
 if(b.gl){for(const {t} of textures.values())b.gl.deleteTexture(t);}
 else for(const texture of textures.values())texture.destroy();
}
function maskTexture(b,key,mask,params,base=22){
 if(!mask?.enabled)return b.zeroLayer;
 const alpha=layerMaskTile(mask,key);
 if(typeof alpha==='number'){
  params[base]=1;params[base+1]=alpha/255;
  return b.zeroLayer;
 }
 params[base]=2;
 b.layerMaskTextures??=new Map();
 let textures=b.layerMaskTextures.get(mask);
 if(!textures){textures=new Map();b.layerMaskTextures.set(mask,textures);}
 if(textures.has(key))return textures.get(key);
 let texture;
 if(b.gl){
  const g=b.gl,t=g.createTexture();
  g.bindTexture(g.TEXTURE_2D,t);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
  g.texImage2D(g.TEXTURE_2D,0,g.R8,TILE,TILE,0,g.RED,g.UNSIGNED_BYTE,alpha);
  texture={t};
 }else{
  texture=b.device.createTexture({size:[TILE,TILE],format:'r8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  b.device.queue.writeTexture({texture},alpha,{bytesPerRow:TILE},[TILE,TILE]);
 }
 textures.set(key,texture);
 return texture;
}
function needsBackdrop(blend){
 return blend&&(blend.mode!=='normal'||blend.space==='linear'||blend.tone||blend.effect?.enabled||blend.gradientMap||blend.adjustment);
}
function artworkBlendParams(b,params,blend,insideIsolation){
 params[18]=blend.seed>>>16;
 params[19]=blend.seed&65535;
 params[20]=layerBlendIndex(blend.mode);
 params[21]=blend.space==='linear'?1:0;
 params[27]=insideIsolation?0:b.paperOpacity??0;
 params[15]=blend.adjustment?-1:blend.gradientMap?.levels??0;
 const tone=blend.tone;
 params[2]=tone?(tone.source==='backdrop'?2:1):0;
 if(tone){
  params[3]=layerToneChannel(tone.channel);
  params[4]=tone.darkStart;
  params[5]=tone.darkEnd;
  params[6]=tone.lightStart;
  params[7]=tone.lightEnd;
  params[8]=blend.tonePreview?1:0;
 }
}
const gradientMapKey=map=>JSON.stringify(map.stops);
const adjustmentKey=adjustment=>adjustment.cube;
function releaseGradientMapTexture(b,key){
 const texture=b.gradientMapTextures.get(key);
 b.gradientMapTextures.delete(key);
 if(b.gl)b.gl.deleteTexture(texture.t);else texture.destroy();
}
function lookupTexture(b,key,makeTable,height){
 const textures=b.gradientMapTextures??=new Map();
 if(textures.has(key))return textures.get(key);
 const table=makeTable();
 let texture;
 if(b.gl){
  const g=b.gl,t=g.createTexture();
  g.bindTexture(g.TEXTURE_2D,t);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
  g.texImage2D(g.TEXTURE_2D,0,g.RGBA8,256,height,0,g.RGBA,g.UNSIGNED_BYTE,table);
  texture={t};
 }else{
  texture=b.device.createTexture({size:[256,height],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  b.device.queue.writeTexture({texture},table,{bytesPerRow:1024},[256,height]);
 }
 textures.set(key,texture);
 return texture;
}
function effectTexture(b,key,params,blend){
 const {effect,gradientMap,adjustment}=blend;
 if(adjustment)return lookupTexture(b,adjustmentKey(adjustment),()=>adjustmentCube(adjustment),16);
 if(gradientMap){params[9]=gradientMap.dither?1:0;return lookupTexture(b,gradientMapKey(gradientMap),()=>gradientMapTable(gradientMap),1);}
 if(!effect?.enabled){params[9]=0;return b.zeroLayer;}
 const texture=maskTexture(b,key,effect.mask,params,9);
 if(!effect.mask?.enabled){params[9]=1;params[10]=1;}
 params[11]=effect.brightness;
 params[12]=effect.contrast;
 params[13]=effect.saturation;
 params[14]=effect.invert?1:0;
 return texture;
}
function backdropGl(b,key,direct){
 const g=b.gl;
 b.layerBackdrop??=b.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE);
 const option=direct?'blendDirect':'blendTile';
 b[option]??=b.program(S.glDisplayVertex,makeLayerBlendShader(direct?S.glFeedbackDirect:S.glFeedbackTile,false,!direct));
 const [x,y,w,h]=tileViewport(key,b.width,b.height,b.width,b.height);
 g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);
 g.viewport(0,0,b.width,b.height);
 g.bindTexture(g.TEXTURE_2D,b.layerBackdrop.t);
 if(w&&h)g.copyTexSubImage2D(g.TEXTURE_2D,0,0,0,x,b.height-y-h,w,h);
 return b[option];
}
function backdropGpu(b,e,key,direct){
 const d=b.device;
 b.layerBackdrop??=d.createTexture({size:[TILE,TILE],format:b.format,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
 const option=direct?'blendDirect':'blendTile';
 if(!b[option]){
  const module=d.createShaderModule({code:makeLayerBlendShader(direct?S.wgFeedbackDirect:S.wgFeedbackTile,true,!direct)});
  b[option]=d.createRenderPipeline({
   layout:d.createPipelineLayout({bindGroupLayouts:[b.blendLayout]}),
   vertex:{module,entryPoint:'vertex'},fragment:{module,entryPoint:'fragment',targets:[{format:b.format}]},primitive:{topology:'triangle-list'},
  });
 }
 const [x,y,w,h]=tileViewport(key,b.width,b.height,b.width,b.height);
 if(w&&h)e.copyTextureToTexture({texture:b.liveTarget,origin:[x,y]},{texture:b.layerBackdrop},[w,h]);
 return b[option];
}
function clipParameters(params,input,flipped){
 if(input){
  params[29]=input.layer?(flipped?3:2):1;
  params[30]=input.factor;
 }
 return params;
}
function compositionParams(b,key,t,overlays,continuation=false,opacity=1){const [tx,ty]=key.split(',').map(Number),params=parameters(t?.preset??emptyPreset,tx*TILE,ty*TILE,0,0,b.width,b.height,b.width,b.height);params[24]=continuation||b.independentPreviewIds?.has(t?.active)?-1:t?.active??-1;params[25]=continuation?-1:t?.committedId??-1;params[26]=overlays.length;params[28]=-1;params[29]=0;params[31]=opacity;for(let i=0;i<8;i++){const o=overlays[i];params[32+i*4]=o?.id??-1;params[33+i*4]=S.brushBlendIndex(o?.preset);params[34+i*4]=o?.preset.__foundation?.opacity??o?.preset.opacity??1;params[35+i*4]=o?.preset.__foundation?.coverageUnion?3:o?.preset.__foundation?.material?2:o&&liveAccumulation(o.preset)?1:0;}return params;}
function glTextures(b,t,overlays,base){const textures={layer:base??publicationLayer(b,t),src:base||b.independentPreviewIds?.has(t?.active)?b.zeroStroke:t?.stroke?.[t.s]??b.zeroStroke,archiveImage:b.archiveTarget};for(let i=0;i<8;i++)textures['liveImage'+i]=overlays[i]?.texture??b.zeroLive;return textures;}
function gpuTextures(b,t,overlays,base){return [base??publicationLayer(b,t),base||b.independentPreviewIds?.has(t?.active)?b.zeroStroke:t?.stroke?.[t.s]??b.zeroStroke,...Array.from({length:8},(_,i)=>overlays[i]?.texture??b.zeroLive),b.archiveTarget];}
function glLiveDraw(b,target,commands,p,x,y,clear,vertexCount,sectors){
 const g=b.gl;g.bindFramebuffer(g.FRAMEBUFFER,target.f);g.viewport(0,0,TILE,TILE);if(clear){g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);}if(!commands.length)return;
 const program=continuous(p)?b.solidLive:p.__foundation?.coverageUnion&&commands.every(c=>c[7]===0)?b.foundationSweepPlain:p.__foundation?b.foundationLive:b.live,depth=!!target.depth;
 if(depth){g.enable(g.DEPTH_TEST);g.depthFunc(g.LESS);g.depthMask(false);}else g.disable(g.DEPTH_TEST);g.enable(g.BLEND);g.blendEquation(liveAccumulation(p)?g.FUNC_ADD:g.MAX);g.blendFunc(g.ONE,liveAccumulation(p)?g.ONE_MINUS_SRC_ALPHA:g.ONE);
 const textures={maskImage:b.image(p.mask),grainImage:b.image(p.texture)};b.use(program,parameters(p,x,y,commands.length,0,TILE,TILE,TILE,TILE,false,0,sectors),textures);g.bindBuffer(g.ARRAY_BUFFER,b.buffer);g.bufferData(g.ARRAY_BUFFER,pack(commands),g.DYNAMIC_DRAW);for(let i=0;i<6;i++){g.enableVertexAttribArray(i);g.vertexAttribPointer(i,4,g.FLOAT,false,96,i*16);g.vertexAttribDivisor(i,1);}g.drawArraysInstanced(g.TRIANGLES,0,vertexCount,commands.length);
 if(depth){g.depthMask(true);b.use(continuous(p)?b.solidLive:p.__foundation?b.foundationLive:b.live,parameters(p,x,y,commands.length,1,TILE,TILE,TILE,TILE,false,0,sectors),textures);g.drawArraysInstanced(g.TRIANGLES,0,vertexCount,commands.length);}
 g.disable(g.DEPTH_TEST);g.depthMask(true);for(let i=0;i<6;i++){g.disableVertexAttribArray(i);g.vertexAttribDivisor(i,0);}g.disable(g.BLEND);
}
function clipTextureGl(b,key,input){
 if(!input?.layer)return b.zeroLayer;
 const {t,overlays}=input.layer;
 if(!overlays.length&&!t?.stroke&&!input.mask)return publicationLayer(b,t);
 const g=b.gl;
 b.clipScratch??=[b.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE),b.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE)];
 let base=null;
 for(let at=0;at<Math.max(1,overlays.length);at+=8){
  const group=overlays.slice(at,at+8),target=b.clipScratch[(at/8)%2];
  g.bindFramebuffer(g.FRAMEBUFFER,target.f);g.viewport(0,0,TILE,TILE);g.disable(g.BLEND);
  const params=compositionParams(b,key,t,group,at>0);
  const layerMaskImage=maskTexture(b,key,at+8>=overlays.length?input.mask:null,params);
  b.use(at?b.feedbackContinue:b.feedbackCompose,params,{...glTextures(b,t,group,base),layerMaskImage});
  g.drawArrays(g.TRIANGLES,0,6);base=target;
 }
 return base;
}
function clipTextureGpu(b,e,key,input){
 if(!input?.layer)return b.zeroLayer;
 const {t,overlays}=input.layer;
 if(!overlays.length&&!t?.stroke&&!input.mask)return publicationLayer(b,t);
 b.clipScratch??=[b.texture(TILE,TILE,'rgba8unorm'),b.texture(TILE,TILE,'rgba8unorm')];
 let base=null;
 for(let at=0;at<Math.max(1,overlays.length);at+=8){
  const group=overlays.slice(at,at+8),target=b.clipScratch[(at/8)%2];
  const rp=e.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'load',storeOp:'store'}]});
  rp.setPipeline(b.feedbackCompose);
  const params=compositionParams(b,key,t,group,at>0);
  const layerMaskImage=maskTexture(b,key,at+8>=overlays.length?input.mask:null,params);
  rp.setBindGroup(0,b.group(b.feedbackLayout,[b.buffer(params,GPUBufferUsage.UNIFORM),...gpuTextures(b,t,group,base),layerMaskImage]));
  rp.draw(6);rp.end();base=target;
 }
 return base;
}
// Preserve the original bottom-to-top RGBA8 rounding. A cache entry is
// the actual framebuffer between layers. Never regroup or round a second time.
// Plain, stable layers only. Texture handles alone are not content identities.
function lowerStack(b,key,layers,diag){
 if(b.hasIsolation||b.overlayHoldIds?.size)return {layers};
 const plain=e=>e.t&&!e.t.stroke&&!e.overlays.length&&!e.mask&&!e.clipKey&&!e.blend;
 let start=layers.length-1;
 for(;start>0;start--){
  const item=layers[start];
  if(item.t?.opaque&&item.opacity===1&&plain(item))break;
 }
 if(start>0)layers=layers.slice(start);
 if(layers.length<4||!b.unified)return {layers};
 // Cache up to three exact prefix boundaries. A live dab, a masked layer
 // or a blend can still consume a stable prefix below it.
 const firstUnsafe=layers.findIndex(e=>!plain(e));
 const end=Math.min(layers.length-1,firstUnsafe<0?layers.length:firstUnsafe);
 if(end<3)return {layers};
 const cache=b.lowerCache??=new Map(),g=b.gl;
 const [left,top,w,h]=tileViewport(key,b.width,b.height,b.width,b.height);
 const x=left-(b.liveTarget.x??0),y=b.height-top-h-(b.liveTarget.y??0);
 if(!w||!h)return {layers};
 const depths=[end];
 for(let d=4;d<=end-3;d*=2)depths.splice(1,0,d);
 depths.length=Math.min(depths.length,3);
 const inputs=layers.slice(0,end).map(e=>e.t.contentVersion??={});
 const pending=new Map();
 let resume=0;
 for(const d of depths){
  const id=key+':'+d,previous=cache.get(id);
  if(!previous||!previous.inputs.every((v,i)=>v===inputs[i]&&previous.opacity[i]===layers[i].opacity)){
   pending.set(layers[d],{id,d});
   continue;
  }
  cache.delete(id);cache.set(id,previous);
  g.bindFramebuffer(g.READ_FRAMEBUFFER,previous.image.f);
  g.bindFramebuffer(g.DRAW_FRAMEBUFFER,b.liveTarget.f);
  g.blitFramebuffer(0,0,w,h,x,y,x+w,y+h,g.COLOR_BUFFER_BIT,g.NEAREST);
  g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);
  diag.lowerHits=(diag.lowerHits??0)+1;
  resume=d;break;
 }
 return {layers:resume?layers.slice(resume):layers,save:pending.size?entry=>{
  const boundary=pending.get(entry);
  if(!boundary)return;
  const {id,d}=boundary;
  let image=cache.get(id)?.image;
  cache.delete(id);
  // Shared 9 MiB LRU across all depths and coordinates.
  if(!image&&cache.size>=144){
   const oldest=cache.keys().next().value;
   image=cache.get(oldest).image;cache.delete(oldest);
  }
  image??=b.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE);
  g.bindFramebuffer(g.READ_FRAMEBUFFER,b.liveTarget.f);
  g.bindFramebuffer(g.DRAW_FRAMEBUFFER,image.f);
  g.blitFramebuffer(x,y,x+w,y+h,0,0,w,h,g.COLOR_BUFFER_BIT,g.NEAREST);
  g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);
  cache.set(id,{inputs:inputs.slice(0,d),opacity:layers.slice(0,d).map(e=>e.opacity),image});
 }:null};
}
function renderSparseGl(b,states,dirty,diag){
 if(!prepareSparseMemory(b,states,dirty,diag))return;
 const g=b.gl;for(const state of states){const data=sparseWork(b,state,dirty,diag);if(!data)continue;const {v,p,work,vertexCount,sectors}=data;for(const item of work.values()){let tile=v.tiles.get(item.key);if(!tile){tile=acquirePreviewTile(b,continuous(p));v.tiles.set(item.key,tile);}const [tx,ty]=item.key.split(',').map(Number);if(tile.fresh){for(const target of [tile.prefix,tile.tail]){g.bindFramebuffer(g.FRAMEBUFFER,target.f);g.clearColor(0,0,0,0);g.depthMask(true);g.clearDepth(1);g.clear(g.COLOR_BUFFER_BIT|(target.depth?g.DEPTH_BUFFER_BIT:0));}tile.fresh=false;}
   glLiveDraw(b,tile.prefix,item.stable,p,tx*TILE,ty*TILE,false,vertexCount,sectors);glLiveDraw(b,tile.tail,item.live,p,tx*TILE,ty*TILE,item.clear,6,sectors);diag.previewPasses+=+(item.stable.length>0)+ +(item.clear||item.live.length>0);if(item.clear)diag.tailClearPixels+=TILE*TILE;
 }}
 publishSparseReplacements(b,dirty);
 if(!dirty.size)return;
 fitComposite(b,dirty);
 const {x:ox=0,y:oy=0}=b.liveTarget;
 const bindScene=()=>{
  g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);g.viewport(-ox,-oy,b.width,b.height);
 };
 // Clear all changed regions together, then keep the large scene target bound.
 // compose() already produces quantized RGBA8 values, so the intermediate
 // straight-alpha scratch image is redundant for up to eight overlays.
 bindScene();g.enable(g.SCISSOR_TEST);g.clearColor(0,0,0,0);
 const solids=b.patchSolids;
 // The spare projection is already transparent outside the direct
 // uploads. Only the first composition on that target may use this.
 const cleared=b.presentationHeld&&b.clearedRasterTarget===b.liveTarget&&!states.length;
 b.clearedRasterTarget=null;
 for(const key of dirty){
  if(cleared&&!solids?.has(key)){diag.compositedTiles++;continue;}
  const [x,y,w,h]=tileViewport(key,b.width,b.height,b.width,b.height);if(!w||!h)continue;
  const rgba=solids?.get(key);
  if(rgba)g.clearColor(rgba[0]/255,rgba[1]/255,rgba[2]/255,1);
  g.scissor(x-ox,b.height-y-h-oy,w,h);g.clear(g.COLOR_BUFFER_BIT);diag.compositedTiles++;
  if(rgba)g.clearColor(0,0,0,0);
 }
 g.disable(g.SCISSOR_TEST);
 for(const key of dirty){
  if(solids?.has(key))continue;
  let depth=0;
  const {layers,save}=lowerStack(b,key,sparseLayers(b,key),diag);
  for(const entry of b.hasIsolation?isolationTransitions(layers):layers){
   if(save)save(entry);
   if(entry.group){
    depth=entry.depth+(entry.group==='open'?1:0);
    writeIsolationGl(b,key,entry.group,entry.depth);continue;
   }
   const {t,overlays,opacity,clipKey,mask,blend}=entry;
   if(t&&!t.stroke&&!overlays.length&&!mask&&!clipKey&&!blend){
    g.enable(g.BLEND);g.blendEquation(g.FUNC_ADD);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
    b.use(b.committedLayer,compositionParams(b,key,t,overlays,false,opacity),{layer:publicationLayer(b,t)});
    g.drawArrays(g.TRIANGLES,0,6);g.disable(g.BLEND);
    diag.compositedLayerPasses++;diag.committedLayerPasses=(diag.committedLayerPasses??0)+1;
    continue;
   }
   const input=getClipInput(b,key,clipKey);
   if(input?.factor===0)continue;
   const clip=input?clipTextureGl(b,key,input):null;
   if(clip)bindScene();
   const direct=b.feedbackDirect&&overlays.length<=8;
   const params=clipParameters(compositionParams(b,key,direct?t:null,direct?overlays:[],false,opacity),input,b.clipScratch?.includes(clip));
   const layerMaskImage=maskTexture(b,key,mask,params),advanced=needsBackdrop(blend);
   if(advanced)artworkBlendParams(b,params,blend,depth>0);
   const effectMaskImage=advanced?effectTexture(b,key,params,blend):null;
   if(direct){
    if(!advanced)g.enable(g.BLEND);g.blendEquation(g.FUNC_ADD);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
    const program=advanced?backdropGl(b,key,true):b.feedbackDirect;
    b.use(program,params,{...glTextures(b,t,overlays,null),...(clip?{archiveImage:clip}:{}),layerMaskImage,...(advanced?{layerBackdrop:b.layerBackdrop,effectMaskImage}:{})});
    g.drawArrays(g.TRIANGLES,0,6);g.disable(g.BLEND);diag.compositedLayerPasses++;diag.feedbackDirectPasses=(diag.feedbackDirectPasses??0)+1;continue;
   }
   let base=null;
   for(let at=0;at<Math.max(1,overlays.length);at+=8){
    const group=overlays.slice(at,at+8),scratchParams=compositionParams(b,key,t,group,at>0),target=b.feedbackScratch[(at/8)%2];
    g.bindFramebuffer(g.FRAMEBUFFER,target.f);g.viewport(0,0,TILE,TILE);g.disable(g.BLEND);
    b.use(at?b.feedbackContinue:b.feedbackCompose,scratchParams,{...glTextures(b,t,group,base),layerMaskImage:b.zeroLayer});
    g.drawArrays(g.TRIANGLES,0,6);base=target;
   }
   bindScene();
   if(!advanced)g.enable(g.BLEND);
   g.blendEquation(g.FUNC_ADD);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
   const program=advanced?backdropGl(b,key,false):b.feedbackTile;
   b.use(program,params,{layer:base,archiveImage:clip??b.zeroLayer,layerMaskImage,...(advanced?{layerBackdrop:b.layerBackdrop,effectMaskImage}:{})});
   g.drawArrays(g.TRIANGLES,0,6);g.disable(g.BLEND);diag.compositedLayerPasses++;
  }
 }diag.dirtyTiles=dirty.size;if(b.tiledPresentation)diag.compositionKeys=[...dirty];b.presentationPyramid.invalidate(dirty);
}
function gpuLiveDraw(b,e,tile,target,commands,p,x,y,clear,vertexCount,sectors){
 if(!commands.length&&!clear)return;const depth=target===tile.prefix&&tile.depth,descriptor={colorAttachments:[{view:target.createView(),clearValue:{r:0,g:0,b:0,a:0},loadOp:clear?'clear':'load',storeOp:'store'}]};if(depth){descriptor.depthStencilAttachment={view:depth.createView(),depthClearValue:1,depthLoadOp:tile.depthFresh?'clear':'load',depthStoreOp:'store'};tile.depthFresh=false;}const rp=e.beginRenderPass(descriptor);if(commands.length){rp.setPipeline(depth?b.liveDepth:continuous(p)?b.liveSolid:p.__foundation?(p.__foundation.coverageUnion?(commands.every(c=>c[7]===0)?b.foundationSweepPlain:b.foundationSweep):liveAccumulation(p)?b.foundationFlow:b.foundationLive):(liveAccumulation(p)?b.liveFlow:b.live));rp.setBindGroup(0,b.group(b.liveLayout,[b.buffer(parameters(p,x,y,commands.length,0,TILE,TILE,TILE,TILE,false,0,sectors),GPUBufferUsage.UNIFORM),b.buffer(pack(commands),GPUBufferUsage.STORAGE),b.image(p.mask),b.image(p.texture)]));rp.draw(vertexCount,commands.length);if(depth){rp.setPipeline(b.liveOpaque);rp.draw(vertexCount,commands.length);}}rp.end();
}
// Keep canonical-derived prefix segments in their original draw-pass order.
// Only the disposable tail image may be superseded by a newer notification.
export function queueGpuPreview(v,data,dirty){
 const pending=v.pendingGpuWork??=(new Map);
 for(const item of data.work.values()){
  let task=pending.get(item.key);if(!task)pending.set(item.key,task={key:item.key,segments:[],live:[],clear:false,dirty:false});
  if(item.stable.length)task.segments.push({commands:item.stable,vertexCount:data.vertexCount,sectors:data.sectors});
  if(item.clear||item.live.length){task.live=item.live;task.sectors=data.sectors;task.clear=task.clear||item.clear;}
  task.dirty=task.dirty||dirty.has(item.key);
 }
}
export function takeGpuPreviewWork(b,states,limit){
 const order=[...states];if(Number.isFinite(limit))order.sort((a,b)=>Number(a.finished)-Number(b.finished)||b.id-a.id);
 const selected=[];
 for(const state of order){const old=b.previews.get(state.id),v=old?.replacement??old;if(!v)continue;for(const [key,task]of v.pendingGpuWork??[]){if(selected.length>=limit)return selected;v.pendingGpuWork.delete(key);selected.push({v,p:v.preset,task});}}
 return selected;
}
function renderSparseGpu(b,e,states,dirty,diag){
 if(!prepareSparseMemory(b,states,dirty,diag))return;
 for(const state of states){const changed=new Set,data=sparseWork(b,state,changed,diag);if(data)queueGpuPreview(data.v,data,changed);}
 const selected=takeGpuPreviewWork(b,states,b.previewTileBudget??Infinity);
 for(const {v,p,task}of selected){let tile=v.tiles.get(task.key);if(!tile){tile=acquirePreviewTile(b,continuous(p));v.tiles.set(task.key,tile);}if(tile.fresh){for(const target of [tile.prefix,tile.tail])e.beginRenderPass({colorAttachments:[{view:target.createView(),clearValue:{r:0,g:0,b:0,a:0},loadOp:'clear',storeOp:'store'}]}).end();tile.fresh=false;}
  const [tx,ty]=task.key.split(',').map(Number);
  for(const segment of task.segments){gpuLiveDraw(b,e,tile,tile.prefix,segment.commands,p,tx*TILE,ty*TILE,false,segment.vertexCount,segment.sectors);diag.previewPasses++;}
  gpuLiveDraw(b,e,tile,tile.tail,task.live,p,tx*TILE,ty*TILE,task.clear,6,task.sectors);
  diag.previewPasses+=+(task.clear||task.live.length>0);if(task.clear)diag.tailClearPixels+=TILE*TILE;if(task.dirty)dirty.add(task.key);
 }
 publishSparseReplacements(b,dirty);
 b.previewGpuPending=[...b.previews.values()].some(v=>(v.replacement??v).pendingGpuWork?.size);
 diag.previewQueuedTiles=[...b.previews.values()].reduce((n,v)=>n+((v.replacement??v).pendingGpuWork?.size??0),0);diag.previewAppliedTiles=selected.length;
 // Copy clears before the scene render pass. Direct tile/layer draws then share
 // one pass; an oversized overlay group alone needs the exact scratch fallback.
 for(const key of dirty){const [tx,ty]=key.split(',').map(Number),x=tx*TILE,y=ty*TILE,w=Math.min(TILE,b.width-x),h=Math.min(TILE,b.height-y);if(w<=0||h<=0)continue;e.copyTextureToTexture({texture:b.zeroPresentTile},{texture:b.liveTarget,origin:[x,y]},[w,h]);diag.compositedTiles++;}
 let scenePass=null;const scene=()=>scenePass??=(e.beginRenderPass({colorAttachments:[{view:b.liveTarget.createView(),loadOp:'load',storeOp:'store'}]}));
 for(const key of dirty){
  let depth=0;
  const layers=sparseLayers(b,key);
  for(const entry of b.hasIsolation?isolationTransitions(layers):layers){
   if(entry.group){
    scenePass?.end();scenePass=null;depth=entry.depth+(entry.group==='open'?1:0);
    const output=openOrCloseIsolationGpu(b,e,key,entry.group,entry.depth);
    if(output)pasteIsolationGpu(b,scene(),key,output);
    continue;
   }
   const {t,overlays,opacity,clipKey,mask,blend}=entry;
   const input=getClipInput(b,key,clipKey);
   if(input?.factor===0)continue;
   if(input?.layer&&(input.layer.overlays.length||input.layer.t?.stroke||input.mask)){scenePass?.end();scenePass=null;}
   const clip=input?clipTextureGpu(b,e,key,input):null;
   const direct=b.feedbackDirect&&overlays.length<=8;
   const params=clipParameters(compositionParams(b,key,direct?t:null,direct?overlays:[],false,opacity),input,false);
   const layerMaskImage=maskTexture(b,key,mask,params),advanced=needsBackdrop(blend);
   if(advanced)artworkBlendParams(b,params,blend,depth>0);
   const effectMaskImage=advanced?effectTexture(b,key,params,blend):null;
   if(direct){
    if(advanced){scenePass?.end();scenePass=null;}
    const pipeline=advanced?backdropGpu(b,e,key,true):b.feedbackDirect;
    const rp=scene(),textures=gpuTextures(b,t,overlays,null);
    if(clip)textures[textures.length-1]=clip;
    rp.setPipeline(pipeline);
    rp.setBindGroup(0,b.group(advanced?b.blendLayout:b.feedbackLayout,[b.buffer(params,GPUBufferUsage.UNIFORM),...textures,layerMaskImage,...(advanced?[b.layerBackdrop,effectMaskImage]:[])]));
    rp.draw(6);diag.compositedLayerPasses++;diag.feedbackDirectPasses=(diag.feedbackDirectPasses??0)+1;continue;
   }
   scenePass?.end();scenePass=null;
   let base=null;
   for(let at=0;at<Math.max(1,overlays.length);at+=8){
    const group=overlays.slice(at,at+8),scratchParams=compositionParams(b,key,t,group,at>0),target=b.feedbackScratch[(at/8)%2];
    const rp=e.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'load',storeOp:'store'}]});
    rp.setPipeline(b.feedbackCompose);
    rp.setBindGroup(0,b.group(b.feedbackLayout,[b.buffer(scratchParams,GPUBufferUsage.UNIFORM),...gpuTextures(b,t,group,base),b.zeroLayer]));
    rp.draw(6);rp.end();base=target;
   }
   const pipeline=advanced?backdropGpu(b,e,key,false):b.feedbackTile;
   const rp=scene();rp.setPipeline(pipeline);
   rp.setBindGroup(0,b.group(advanced?b.blendLayout:b.feedbackLayout,[b.buffer(params,GPUBufferUsage.UNIFORM),base,b.zeroStroke,...Array(8).fill(b.zeroLive),clip??b.archiveTarget,layerMaskImage,...(advanced?[b.layerBackdrop,effectMaskImage]:[])]));
   rp.draw(6);diag.compositedLayerPasses++;
  }
 }scenePass?.end();diag.dirtyTiles=dirty.size;if(b.tiledPresentation)diag.compositionKeys=[...dirty];b.presentationPyramid.invalidate(dirty);
}

function boundHistoryCopies(b,jobs){
 const h=b.imageHistory;if(!h||b.presentationHeld)return jobs;let copies=0;const limit=Math.max(8,Math.min(32,Math.floor(h.gpuBudget/(TILE*TILE*4*16))));const seen=new Set,out=[];
 for(const job of jobs){let cost=0;const q=surfaceTileKey(job.surfaceKey,job.key);
  if(!job.skip){if(job.commit)cost=1;else if(!seen.has(q)&&!h.current.has(q)&&b.tiles.has(q))cost=1;}
  if(out.length&&copies+cost>limit)break;out.push(job);copies+=cost;seen.add(q);
 }return out;
}

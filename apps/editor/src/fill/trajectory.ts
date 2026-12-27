import {moveSelectedCenters} from './moveCenters';
import type {CoreDocument,FillInk,LayerNode,RevisionId} from '@illustro/core';
import {validateRecord,type StrokeRecord} from '@illustro/brush-rt';
import type {TransformJob} from '../transform/worker';
import {runTransform} from '../transform/run';
import {renderFrozenArtwork} from '../export/basicExport';
import {rasterReplayKeys} from '../rasterReplayKeys';
import {originalInk,restoreSheetInk} from './ink';
import type {Delta,Tile,TileReader} from './paintRuns';
import {replayBrushPasses} from '../selection/brush';

type Bytes=Uint8Array|Uint8ClampedArray;
const view=(a:Bytes)=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength);

// When a brush or eraser has edited the displayed paint, replay those
// commands over the separated ink instead of treating paint as a new stroke.
const recent=new WeakMap<LayerNode,{ink:WeakRef<Uint8Array>;tiles?:WeakRef<readonly Tile[]>}>();
// The committed fill changes only the display under the separated ink.
// Reuse that exact image on the next colour, without extending its lifetime.
export function retainInk(layer:LayerNode,ink:Uint8Array,patch?:Delta){
 recent.set(layer,{ink:new WeakRef(ink),...(patch?{tiles:new WeakRef(patch.next)}:{})});
}
// Keep the ordinary revision reader as the fallback for untouched blocks
// and for entries evicted from the display history.
export function reuseFillTiles(layer:LayerNode,read:TileReader|undefined){
 const tiles=recent.get(layer)?.tiles;
 return read&&tiles?Object.assign((u:number,v:number)=>read(u,v),{previousTiles:tiles}):read;
}
export function retainedInk(layer:LayerNode,width:number,height:number,doc?:CoreDocument){
 const prior=recent.get(layer),hit=prior?.ink.deref();
 if(hit?.length===width*height*4)return hit;
 const state=layer.fillInk;
 if(!doc||!state||state.width!==width||state.height!==height||layer.deformation||layer.blend||
    layer.imageLink||layer.editable||layer.lineRegions||state.excluded||
    doc.root.width!==width||doc.root.height!==height||doc.root.getLayer(layer.id)!==layer)return;
 const read=doc.resolvedRasterReader(layer.id);
 if(!read||doc.rasterReplayPlan().operations.some(op=>op.kind==='brush.stroke'&&op.targetEntityIds[0]===layer.id))return;
 const sheet=restoreSheetInk(state,read,()=>doc.resolvedPlane(layer.id));
 if(!sheet)return;
 recent.set(layer,{ink:new WeakRef(sheet.pixels),tiles:new WeakRef(prior?.tiles?.deref()??sheet.previous)});
 return sheet.pixels;
}
export async function linePixels(doc:CoreDocument,layer:LayerNode,pixels:Uint8Array,revision:RevisionId){
 const {width,height,name,colorProfileId}=doc.revision(revision).root;
 const state=layer.fillInk,hasPaint=state&&Object.keys(state.tiles).length>0;
 const hit=retainedInk(layer,width,height);
 if(hit&&hit.length===pixels.length)return hit;
 const plan=doc.rasterReplayPlan(revision);
 const commands=plan.operations.filter(op=>op.kind==='brush.stroke'&&op.targetEntityIds[0]===layer.id);
 if(!commands.length||!hasPaint&&!commands.some(op=>op.parameters.fillBoundary===false)){
  if(!hasPaint)return pixels;
  const ink=originalInk(pixels,width,height,state);
  retainInk(layer,ink);
  return ink;
 }
 const surfaceId=layer.surface.descriptor.surfaceId;
 const base=originalInk(doc.readBaseRasterPixels(layer.id,revision),width,height,state);
 const strokes=commands.filter(op=>op.parameters.fillBoundary!==false).map(op=>({
  surfaceId,record:validateRecord(op.parameters.strokeRecord),
  ...(plan.tileFilteredLayers.has(layer.id)?{keys:rasterReplayKeys(op,width,height)}:{})
 }));
 const result=strokes.length?view(await renderFrozenArtwork({width,height,name,colorProfileId,revision,
  layers:[{surfaceId,visible:true,opacity:1}],basePixels:[{surfaceId,pixels:base}],strokes})):base;
 retainInk(layer,result);
 return result;
}

// Walk corrected input, never the raw tablet events. Clip each segment before
// sampling so a long excursion outside the canvas cannot stall a fill.
export function trace(points:readonly {x:number;y:number}[],w:number,h:number,mark:(p:number)=>void){
 let a=points[0];
 if(!a)return;
 for(const b of points){
  const dx=b.x-a.x,dy=b.y-a.y;
  let low=0,high=1;
  for(const [v,d,limit] of [[a.x,dx,w],[a.y,dy,h]] as const){
   if(!d){if(v<0||v>=limit)high=-1;continue;}
   const t=-v/d,u=(limit-v)/d;
   low=Math.max(low,Math.min(t,u));high=Math.min(high,Math.max(t,u));
  }
  if(high>=low){
   const count=Math.min(2*Math.max(w,h),Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*(high-low)*2)));
   for(let i=0;i<=count;i++){
    const t=low+(high-low)*i/count,x=Math.floor(a.x+t*dx),y=Math.floor(a.y+t*dy);
    if(x>=0&&y>=0&&x<w&&y<h)mark(y*w+x);
   }
  }
  a=b;
 }
}

// Snapshot commits replace the older path set. Partial fills also carry the
// untouched paths, so old stroke records must not be replayed over a transform.
export function centers(doc:CoreDocument,layer:LayerNode,ink:Bytes|((p:number)=>number),revision:RevisionId=doc.head){
 const {width,height}=doc.revision(revision).root,state=layer.fillInk;
 const out=new Set<number>();
 const alpha=typeof ink==='function'?ink:(p:number)=>ink[p*4+3];
 const add=(p:number)=>{if(alpha(p))out.add(p);};
 if(state?.width===width&&state.height===height)state.centers?.forEach(add);
 const ops=doc.operationsTo(revision);
 const start=ops.findLastIndex(op=>op.kind==='document.crop'||op.kind==='document.canvas-resize'||op.kind==='document.image-resize'||
  op.targetEntityIds[0]===layer.id&&op.kind==='layer.snapshot');
 for(let i=start+1;i<ops.length;i++){
  const op=ops[i]!;
  if(op.targetEntityIds[0]!==layer.id||op.kind!=='brush.stroke'||op.parameters.fillBoundary===false)continue;
  const rec=op.parameters.strokeRecord as StrokeRecord;
  if(!rec?.geometry||rec.preset.blend==='erase')continue;
  // Swept commands include curve subdivision and wrapped copies. Treat each
  // segment independently so opposite canvas edges are never joined.
  if(rec.commands.some(c=>c[19]!>0)){
   for(const c of rec.commands){
    const end={x:c[0]!,y:c[1]!};
    trace(c[19]!>0?[{x:c[16]!,y:c[17]!},end]:[end],width,height,add);
   }
  }else trace(rec.geometry,width,height,add);
 }
 return [...out];
}

// Encode changed tiles directly, without retaining paired full-size images.
export function snapshotInk(ink:Bytes,shown:Bytes,width:number,height:number,path:readonly number[],prior?:FillInk|null):FillInk{
 const tiles:Record<string,readonly number[]>={};
 const a=new Uint32Array(ink.buffer,ink.byteOffset,width*height),b=new Uint32Array(shown.buffer,shown.byteOffset,width*height);
 if(ink!==shown)for(let y=0;y<height;y+=128)for(let x=0;x<width;x+=128){
  const spans:number[]=[];
  for(let v=y;v<Math.min(height,y+128);v++)for(let u=x;u<Math.min(width,x+128);u++){
   const p=v*width+u;
   if(a[p]===b[p])continue;
   const k=(v-y)*128+u-x,n=spans.length;
   if(n&&spans[n-3]===k&&spans[n-2]===a[p]&&spans[n-1]===b[p])spans[n-3]=k+1;
   else spans.push(k,k+1,a[p]!,b[p]!);
  }
  if(spans.length)tiles[x/128+','+y/128]=Object.freeze(spans);
 }
 return Object.freeze({...prior,width,height,tiles:Object.freeze(tiles),centers:Object.freeze(path.filter(p=>!!ink[p*4+3]))});
}

export async function transformInk(doc:CoreDocument,layer:LayerNode,revision:RevisionId,input:Uint8Array,
 shown:Bytes,settings:TransformJob['settings']|null,selection:TransformJob['selection'],post:TransformJob['postPaint']=[],transformedCenters?:Uint32Array,signal?:AbortSignal){
 const {width,height}=doc.revision(revision).root,state=layer.fillInk;
 const ink=await linePixels(doc,layer,input,revision);
 signal?.throwIfAborted();
 let path=transformedCenters?Array.from(transformedCenters):centers(doc,layer,ink,revision);
 if(!state&&!path.length&&ink===input&&!transformedCenters)return null;
 const transform=(pixels:Uint8Array)=>settings?runTransform({pixels,width,height,settings,selection,outputWidth:width,outputHeight:height},signal):pixels;
 // Apply the same inverse mapping, selection and interpolation as the artwork,
 // including nonlinear warps. Do not join separated pieces of a selection.
 if(transformedCenters){
  const result=ink===input?shown:await replayBrushPasses(post,width,height,view(await transform(ink)));
  return snapshotInk(result,shown,width,height,path,state);
 }
 if(path.length&&settings&&!selection&&settings.mode==='affine'&&settings.sx===1&&settings.sy===1&&
   !settings.angle&&!settings.shear&&Number.isInteger(settings.dx)&&Number.isInteger(settings.dy)){
  const moved:number[]=[];
  for(const p of path){
   const x=p%width+settings.dx,y=Math.floor(p/width)+settings.dy;
   if(x>=0&&x<width&&y>=0&&y<height)moved.push(y*width+x);
  }
  path=moved;
 }else if(path.length&&settings&&selection&&settings.mode==='affine'&&settings.sx===1&&settings.sy===1&&
   !settings.angle&&!settings.shear&&[settings.dx,settings.dy,settings.cx*2,settings.cy*2].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<2**30)){
  path=moveSelectedCenters(path,selection,settings.dx,settings.dy);
 }else if(path.length&&settings){
  const mask=new Uint8Array(width*height*4);
  for(const p of path)mask[4*p+3]=255;
  const moved=await transform(mask);
  path=[];
  for(let i=3;i<moved.length;i+=4)if(moved[i]!>=64)path.push((i-3)/4);
 }
 const result=ink===input?shown:await replayBrushPasses(post,width,height,view(await transform(ink)));
 return snapshotInk(result,shown,width,height,path,state);
}

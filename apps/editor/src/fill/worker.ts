import {colorFillRuns,type ColorTrace} from './colorFlood';
import {joinSource,joinTarget} from './sourceBlocks';
import {LineIndex} from './lineIndex';
import {coverage,expandMask,packMask} from './coverage';
import {RunPreview} from './runPreview';
import {NoFillRegion,previewNeedsTarget,buildRegions,colorMask,fillBoundaries,fillGuaranteedUnchanged,fillMask,hasFillPixelChanges,paintColorHints,sharedBoundary,inspectLocalGaps,unpaintedFillEdges,type FillSettings,type RegionGraph,type Walls} from './pixels';
import type {ColorHint} from '@illustro/core';
import type {MaskData} from '../selection/mask';
import type {Point} from '../transform/geometry';
import {updateChangedRegions} from './changedRegions';
import {ExactColorFillPreview,type LiveFillContext} from './liveExactPreview';

export type FillImage={source:Uint8Array;width:number;height:number;settings:FillSettings};
export type FillJob=(FillImage&{type:'prepare-lines'})|{type:'live-fill';id:string;context?:LiveFillContext;refresh?:boolean;settings:FillSettings;points:readonly Point[]}|
{type:'graph-edit';graph:RegionGraph;points:readonly Point[];remove:boolean}|{type:'local-gaps';graph:Parameters<typeof inspectLocalGaps>[0];point:Point;reach:number;manual:Walls}|{type:'boundary';graph:RegionGraph;first:number;second:number;near?:Point}|(FillImage&(
  |{type:'graph';manual:Walls}
  |{type:'hints';target:Uint8Array|null;selection:MaskData|null;graph:RegionGraph;hints:readonly ColorHint[];alphaLocked:boolean}
  |{type:'fill';sparse?:boolean;sourceId?:number;target:Uint8Array|null;selection:MaskData|null;graph:RegionGraph|null;
    points:readonly Point[];output:'selection'|'pixels';alphaLocked:boolean;diagnostics?:boolean}
));

let recent:{key:string;graph:RegionGraph}|null=null;
let resident:{id:number;pixels:Uint8Array}|undefined;
function regions(source:Uint8Array,width:number,height:number,settings:FillSettings,sourceId?:number){
  const key=[sourceId,width,height,settings.tolerance,settings.gap,settings.autoGap].join('/');
  if(sourceId&&recent?.key===key)return recent.graph;
  recent=null;
  const graph=buildRegions(source,width,height,settings.tolerance,settings.gap,[],true,settings.autoGap);
  if(sourceId)recent={key,graph};
  return graph;
}
type Wire={extents?:Uint32Array;omitted?:boolean;occupied?:number[];pieces?:Parameters<typeof joinSource>[0];
  targetPieces?:Parameters<typeof joinSource>[0];shared?:boolean;sourceId?:number;base?:number;dirty?:number[]};
let atlas:{index:LineIndex;id:number;settings:string}|undefined;
function lookup(image:Omit<FillImage,'settings'>,s:FillSettings,wire:Wire){
  const {source,width,height}=image,id=wire.sourceId??0,settings=s.tolerance+'/'+s.gap+'/'+!!s.autoGap;
  if(id&&atlas?.id===id&&atlas.settings===settings)return atlas.index;
  const reuse=atlas&&atlas.id===wire.base&&atlas.index.width===width&&atlas.index.height===height;
  const index=reuse?atlas!.index:new LineIndex(width,height);
  atlas=undefined;recent=null;
  try{
    index.update(source,s.tolerance,s.gap,reuse?wire.dirty:undefined,wire.occupied?new Set(wire.occupied):!wire.base&&wire.pieces?new Set(wire.pieces.map(p=>p.id)):undefined,s.autoGap,wire.extents);
    if(id)atlas={index,id,settings};
    return index;
  }catch(e){
    if(e instanceof RangeError)return;
    throw e;
  }
}
let live:{id:string;color:ColorTrace;fill:ExactColorFillPreview;image:LiveFillContext;wire:Wire;projection:RunPreview;shown?:Set<unknown>;opacity?:number;shownColor?:string}|null=null;
self.onmessage=({data}:MessageEvent<FillJob|{type:'live-end';id:string}>)=>{
  try{
    if(data.type==='live-end'){
      if(live?.id===data.id)live=null;
      return; // Release is deliberately silent: it must not settle a queued job.
    }
    const wire=data as Wire;
    if(wire.sourceId){
      const image=data.type==='fill'||data.type==='prepare-lines'?data:data.type==='live-fill'?data.context:null;
      if(!image)throw Error('塗り画像がありません。');
      if(wire.pieces){
        if(wire.base&&resident?.id!==wire.base)throw Error('塗り画像の更新元が違います。');
        const prior=wire.base?resident!.pixels:undefined;
        const pixels=joinSource(wire.pieces,image.width,image.height,prior&&live?.image.source===prior?prior.slice():prior);
        resident={id:wire.sourceId,pixels};
      }else if(image.source)resident={id:wire.sourceId,pixels:image.source};
      if(resident?.id!==wire.sourceId)throw Error('塗り画像の版が違います。');
      // Only the source can be resident across jobs. Even for an empty
      // target, create a fresh all-zero plane for this captured revision.
      if(wire.targetPieces)Object.assign(image,{target:joinTarget(wire.targetPieces,image.width,image.height)});
      Object.assign(image,{source:resident.pixels,...(wire.shared?{target:resident.pixels}:{})});
    }
    if(data.type==='prepare-lines'){
      const start=performance.now();
      const index=lookup(data,data.settings,wire);
      self.postMessage({prepared:!!index,ms:performance.now()-start});return;
    }
    if(data.type==='live-fill'){
      if(data.context)live={id:data.id,image:data.context,color:{},
        wire:{sourceId:wire.sourceId??0,omitted:!!wire.omitted,...(wire.occupied?{occupied:wire.occupied}:{}),...(wire.extents?{extents:wire.extents}:{}),...(wire.dirty?{base:wire.base!,dirty:wire.dirty}:{})},
        projection:new RunPreview(data.context),fill:new ExactColorFillPreview(data.context,regions,wire.sourceId)};
      if(live?.id!==data.id){self.postMessage({previewMissing:true});return;}
      const s=data.settings,ctx=live.image;
      if(live.wire.omitted&&previewNeedsTarget(s,ctx.alphaLocked)){
        self.postMessage({previewMissing:true});return;
      }
      const index=s.method==='line'||s.method==='lasso-closed'?lookup(ctx,s,live.wire):null;
      let preview;
      if(index){
        const choice=index.select(s,data.points);
        const simple=!choice.partial&&!s.edge&&!s.antialias&&!s.erase&&!ctx.alphaLocked&&!ctx.selection&&(!s.condition||s.condition==='all');
        // A complete island selection has no dependence on pointer position.
        // Do not build and transfer another 1 MiB image for the same islands.
        if(simple&&!data.refresh&&live.shownColor===s.color&&live.opacity===s.opacity&&live.shown?.size===choice.selected.size&&
           [...choice.selected].every(region=>live!.shown!.has(region))){
          self.postMessage({unchanged:true});return;
        }
        live.shown=simple?new Set(choice.selected):new Set();
        live.opacity=simple?s.opacity:-1;live.shownColor=s.color;
        preview=live.projection.render(s,choice.selected,simple?undefined:coverage(index,choice,s,ctx.asSelection?null:ctx.selection,ctx.target));
      }else{
        delete live.shown;
        const runs=!s.gap&&colorFillRuns(ctx.source,ctx.width,ctx.height,s,data.points,ctx.asSelection?null:ctx.selection,undefined,live.color);
        preview=runs?live.projection.render(s,new Set(),runs):live.fill.render(s,data.points).preview;
      }
      (self as unknown as Worker).postMessage({preview},[preview.pixels.buffer]);
      return;
    }
    if(data.type==='graph-edit'){
      const graph=updateChangedRegions(data.graph,data.points,data.remove,true);
      if(!graph){self.postMessage({patchUnavailable:true});return;}
      (self as unknown as Worker).postMessage({graph},[graph.labels.buffer as ArrayBuffer,graph.walls.buffer as ArrayBuffer,
        graph.bridges.buffer as ArrayBuffer,graph.external.buffer as ArrayBuffer,graph.neighborOffsets.buffer as ArrayBuffer,
        graph.neighbors.buffer as ArrayBuffer,graph.depth.buffer as ArrayBuffer,graph.anchors.buffer as ArrayBuffer]);
      return;
    }
    if(data.type==='local-gaps'){
      self.postMessage({gaps:inspectLocalGaps(data.graph,data.point,data.reach,data.manual)});
      return;
    }
    if(data.type==='boundary'){
      self.postMessage({boundary:sharedBoundary(data.graph,data.first,data.second,data.near)});
      return;
    }
    const {source,width,height,settings}=data;
    const post=self as unknown as Worker;
    if(data.type==='graph'){
      const graph=buildRegions(source,width,height,settings.tolerance,settings.gap,data.manual,false,settings.autoGap);
      post.postMessage({graph},[graph.labels.buffer as ArrayBuffer,graph.walls.buffer as ArrayBuffer,graph.bridges.buffer as ArrayBuffer,graph.external.buffer as ArrayBuffer,
        graph.neighborOffsets.buffer as ArrayBuffer,graph.neighbors.buffer as ArrayBuffer,graph.depth.buffer as ArrayBuffer,graph.anchors.buffer as ArrayBuffer]);
      return;
    }
    if(data.type==='hints'){
      const result=paintColorHints(data.graph,data.hints,data.target,data.selection,data.settings,data.alphaLocked);
      post.postMessage(result,[result.pixels.buffer,result.mask.alpha.buffer]);
      return;
    }
    const started=performance.now();
    if(!data.graph&&!data.diagnostics&&(settings.method==='line'||settings.method==='lasso-closed')){
      const index=lookup(data,settings,wire);
      if(index){
        const classified=performance.now(),choice=index.select(settings,data.points);
        const runs=coverage(index,choice,settings,data.selection,data.target);
        const timings={classify:classified-started,mask:performance.now()-classified};
        if(data.sparse){post.postMessage({runs,timings},[runs.buffer as ArrayBuffer]);return;}
        const mask=expandMask(runs,width,height);
        if(data.output==='selection'){post.postMessage({mask},[mask.alpha.buffer as ArrayBuffer]);return;}
        const pixels=colorMask(data.target,mask,settings,data.alphaLocked);
        const changed=hasFillPixelChanges(pixels,data.target,mask);
        post.postMessage({mask,pixels:changed?pixels:null,timings},[mask.alpha.buffer as ArrayBuffer,...(changed?[pixels.buffer]:[])]);return;
      }
    }
    let graph=data.graph;
    if(!graph&&(settings.method==='line'||settings.method==='lasso-closed')){
      graph=regions(source,width,height,settings,data.sourceId);
    }
    const repairs=graph??(settings.method==='color'&&settings.contiguous&&settings.gap
      ?fillBoundaries(source,width,height,settings.tolerance,settings.gap):null);
    const classified=performance.now();
    if(data.sparse){
      const trace=live?.image.source===source?live.color:undefined;
      const runs=colorFillRuns(source,width,height,settings,data.points,data.selection,repairs?.bridges,trace);
      if(runs){
        post.postMessage({runs,timings:{classify:classified-started,mask:performance.now()-classified}},[runs.buffer]);
        return;
      }
    }
    const mask=fillMask(source,width,height,settings,data.points,graph,data.selection,repairs?.bridges,data.target);
    if(data.sparse){
      const runs=packMask(mask);
      post.postMessage({runs,timings:{classify:classified-started,mask:performance.now()-classified}},[runs.buffer]);return;
    }
    if(data.output==='selection'){
      post.postMessage({mask},[mask.alpha.buffer as ArrayBuffer]);return;
    }
    const masked=performance.now();
    const skipOutput=!data.diagnostics&&fillGuaranteedUnchanged(mask,settings,data.alphaLocked,data.target);
    const pixels=skipOutput?null:colorMask(data.target,mask,settings,data.alphaLocked);
    const changed=pixels!==null&&hasFillPixelChanges(pixels,data.target,mask);
    const transfer=[mask.alpha.buffer as ArrayBuffer];
    if(changed&&pixels)transfer.push(pixels.buffer);
    let diagnostics;
    if(data.diagnostics){
      const bounds=repairs??fillBoundaries(source,width,height,settings.tolerance,0);
      const remaining=unpaintedFillEdges(mask,pixels,data.selection,bounds.walls);
      const bridges=bounds.bridges.slice();
      diagnostics={remaining,bridges};
      transfer.push(remaining.buffer as ArrayBuffer,bridges.buffer);
    }
    post.postMessage({pixels:changed?pixels:null,mask,diagnostics,
      timings:{classify:classified-started,mask:masked-classified,color:performance.now()-masked}},transfer);
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error),noRegion:error instanceof NoFillRegion});}
};

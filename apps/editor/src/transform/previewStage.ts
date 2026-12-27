import type {CoreDocument,LayerId,LayerNode} from '@illustro/core';
import {TILE} from '@illustro/brush-rt';
import {captureExportLayers,compositeArtworkRegion,type FrozenExport} from '../export/basicExport';
import {readGpuTiles,type TileReadRequest} from '../gpuReadback';
import type {InspectableDrawingRenderer} from '../selection/tileCapture';

type Layers=FrozenExport['layers'];
type Reader=NonNullable<ReturnType<CoreDocument['resolvedRasterReader']>>;
const sheetStyle='position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;aspect-ratio:auto;background:transparent;pointer-events:none';

// Keep at most one detached pair per renderer. No active frame, transformed
// pixels or document history are retained. Layer order and inherited group
// settings matter even when all the layer objects are unchanged.
type Plane={signature:string;layers:WeakRef<LayerNode>[];canvas:HTMLCanvasElement};
const recent=new WeakMap<InspectableDrawingRenderer,Plane[]>();
const lost=new WeakSet<HTMLCanvasElement>();

// Use the same sampling origin across neighbouring tiles. Bound each
// static plane to 16 MiB even on very large works.
async function staticPlane(layers:Layers,host:InspectableDrawingRenderer,width:number,height:number,
  valid:()=>boolean,readers:Map<string,Reader>){
  const ids=new Set(layers.filter(l=>l.visible&&l.opacity>0&&!l.baseColor).map(l=>l.surfaceId));
  if(!ids.size)return;
  const groups=new Map<string,TileReadRequest[]>();
  for(const {surfaceKey,key} of host.backend.tiles.values()){
    if(!ids.has(surfaceKey))continue;
    const group=groups.get(key)??[];
    group.push({surfaceId:surfaceKey,key});groups.set(key,group);
  }
  if(!groups.size)return;
  const step=width*height>16_777_216?4:width*height>4_194_304?2:1;
  const plane=document.createElement('canvas');
  plane.width=Math.ceil(width/step);plane.height=Math.ceil(height/step);
  plane.style.cssText=sheetStyle;
  plane.style.width=plane.width*step+'px';plane.style.height=plane.height*step+'px';
  plane.addEventListener('contextlost',()=>lost.add(plane),{once:true});
  const ctx=plane.getContext('2d')!;
  const tile=document.createElement('canvas');tile.width=tile.height=TILE;
  const temp=tile.getContext('2d')!,empty=new Uint8Array(TILE*TILE*4);
  const tables=new Map<object,Uint8Array>();
  const pending=new Map<string,Map<string,Uint8Array>>();
  // Missing ordinary raster layers contribute nothing. Keep the complete
  // order for adjustments, clip sources and isolated group boundaries.
  const independent=layers.every(l=>!l.clipSurfaceId&&!l.isolation&&!l.blend?.gradientMap&&!l.blend?.adjustment);
  let batch:TileReadRequest[]=[],started=performance.now();
  async function flush(){
    const requests=batch.filter(r=>!readers.has(r.surfaceId));
    const rows=requests.length?await readGpuTiles(host.backend,requests,valid):[];
    let index=0;
    for(const {key,surfaceId} of batch){
      const reader=readers.get(surfaceId);
      let pixels:Uint8Array;
      if(reader){
        const [u=0,v=0]=key.split(',').map(Number);
        const value=reader(u,v);
        pixels=typeof value==='number'?(value===0?empty:new Uint8Array(new Uint32Array(TILE*TILE).fill(value).buffer))
          :new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
      }else pixels=rows[index++]!.pixels;
      const inputs=pending.get(key)??new Map<string,Uint8Array>();
      inputs.set(surfaceId,pixels);
      if(inputs.size<groups.get(key)!.length){pending.set(key,inputs);continue;}
      pending.delete(key);
      const [tx=0,ty=0]=key.split(',').map(Number),x=tx*TILE,y=ty*TILE;
      const stack=independent?layers.filter(l=>l.baseColor||inputs.has(l.surfaceId)):layers;
      const only=stack.length===1?stack[0]:undefined;
      const raw=only&&only.opacity===1&&!only.mask&&!only.blend&&!only.clipSurfaceId&&!only.isolation
        ?inputs.get(only.surfaceId):undefined;
      const rgba=raw?new Uint8ClampedArray(raw.buffer,raw.byteOffset,raw.byteLength):
        await compositeArtworkRegion(stack,{x,y,width:TILE,height:TILE},async id=>inputs.get(id)??empty,undefined,tables);
      if(!rgba)throw Error('変形中の背景を準備できませんでした。');
      const image=new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>,TILE,TILE);
      if(step===1)ctx.putImageData(image,x,y);
      else{
        temp.putImageData(image,0,0);
        ctx.drawImage(tile,x/step,y/step,TILE/step,TILE/step);
      }
    }
    batch=[];
  }
  for(const group of groups.values())for(const request of group){
    if(batch.length===16){
      await flush();
      // Resolved blocks can complete without a single worker round trip.
      if(performance.now()-started>8){
        await new Promise<void>(resolve=>setTimeout(resolve,0));
        if(!valid())throw Error('変形する対象が変わりました。');
        started=performance.now();
      }
    }
    batch.push(request);
  }
  if(batch.length)await flush();
  return plane;
}

// All three planes appear and disappear in one DOM change. The live renderer
// stays intact underneath, including while a cancelled edit is being dropped.
export async function prepareTransformStage(doc:CoreDocument,id:LayerId,solo:LayerId|undefined,
  host:InspectableDrawingRenderer,valid:()=>boolean){
  const root=doc.root,head=doc.head,{width,height}=root;
  const layers=captureExportLayers(root,solo),index=root.rootLayerIds.indexOf(id);
  const below=layers.slice(0,index),above=layers.slice(index+1),edited=layers[index]!;
  const nodes=new Map(layers.map((l,i)=>[l.surfaceId,root.getLayer(root.rootLayerIds[i]!)]));
  const prior=recent.get(host)??[],planes:Plane[]=[];
  recent.delete(host);
  let inspected=false;
  async function prepare(stack:Layers){
    if(!stack.some(l=>l.visible&&l.opacity>0&&!l.baseColor))return;
    const signature=JSON.stringify([width,height,solo,stack.map(l=>[l.visible,l.clipSurfaceId,l.isolation])]);
    const cached=prior.find(p=>p.signature===signature&&!lost.has(p.canvas)&&
      stack.every((l,i)=>p.layers[i]?.deref()===nodes.get(l.surfaceId)));
    if(cached){
      cached.canvas.style.display='';
      planes.push(cached);
      return cached.canvas;
    }
    if(!inspected){
      await host.drain(false);
      // The remote drain already publishes the exact inventory via stats(true).
      if(!('remote' in host&&host.remote))await host.inspect();
      if(!valid())throw Error('変形する対象が変わりました。');
      inspected=true;
    }
    // The renderer inventory determines which tiles are present. Materialized
    // layers can supply exactly those bytes without a GPU transfer. Layers
    // with pending stroke mutations must still come from the renderer.
    const readers=new Map<string,Reader>();
    for(const l of stack)if(l.visible&&l.opacity>0&&!l.baseColor){
      const reader=doc.resolvedRasterReader(nodes.get(l.surfaceId)!.id,head);
      if(reader)readers.set(l.surfaceId,reader);
    }
    const canvas=await staticPlane(stack,host,width,height,valid,readers);
    if(canvas)planes.push({signature,layers:stack.map(l=>new WeakRef(nodes.get(l.surfaceId)!)),canvas});
    return canvas;
  }
  const frame=document.createElement('div'),active=document.createElement('div');
  frame.dataset.transformStage='';
  frame.style.cssText=sheetStyle+';overflow:hidden;transform-origin:0 0;z-index:3;background:#fff';
  frame.style.width=width+'px';frame.style.height=height+'px';
  active.style.cssText=sheetStyle+';isolation:isolate';
  active.style.opacity=String(edited.opacity);
  const bottom=await prepare(below);
  // A clip must never turn into an unmasked sheet when the source is
  // temporarily in the moving plane. Resolve dependent clips at rest.
  const topIds=new Set(above.map(l=>l.surfaceId));
  const top=await prepare(above.filter(l=>!l.clipSurfaceId||topIds.has(l.clipSurfaceId)));
  prior.length=0;
  if(!valid())throw Error('変形する対象が変わりました。');
  if(bottom)frame.append(bottom);
  frame.append(active);
  if(top)frame.append(top);
  let raster:HTMLCanvasElement|undefined;
  let merged=false;
  function show(node:HTMLElement,composite=false){
    if(composite!==merged){
      merged=composite;
      if(bottom)bottom.style.display=merged?'none':'';
      if(top)top.style.display=merged?'none':'';
      active.style.opacity=merged?'1':String(edited.opacity);
    }
    if(active.firstChild!==node)active.replaceChildren(node);
    return frame;
  }
  function showPixels(image:ImageData,composite=false){
    // A resize clears a canvas. Populate a different one before the swap.
    if(!raster||raster.width!==image.width||raster.height!==image.height){
      raster=document.createElement('canvas');
      raster.width=image.width;raster.height=image.height;raster.style.cssText=sheetStyle;
    }
    raster.getContext('2d')!.putImageData(image,0,0);
    return show(raster,composite);
  }
  function release(){
    if(frame.isConnected)return;
    // Two 3000×3000 half-scale neighbours fit, but not two dense 4K sheets.
    let budget=18*1024*1024;
    const detached=planes.filter(({canvas})=>{
      if(canvas.parentElement!==frame||lost.has(canvas))return false;
      const bytes=canvas.width*canvas.height*4;
      if(bytes>budget)return false;
      budget-=bytes;canvas.remove();return true;
    });
    if(detached.length)recent.set(host,detached);
  }
  return {show,showPixels,visible:()=>frame.isConnected,release};
}
export type TransformStage=Awaited<ReturnType<typeof prepareTransformStage>>;

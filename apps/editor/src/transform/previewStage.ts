import type {DocumentRoot,LayerId} from '@illustro/core';
import {TILE} from '@illustro/brush-rt';
import {captureExportLayers,compositeArtworkRegion,type FrozenExport} from '../export/basicExport';
import {readGpuTiles,type TileReadRequest} from '../gpuReadback';
import type {InspectableDrawingRenderer} from '../selection/tileCapture';

type Layers=FrozenExport['layers'];
const sheetStyle='position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;aspect-ratio:auto;background:transparent;pointer-events:none';

// Static neighbours are read once, in occupied tiles. Keep only the joined
// planes, not a copy of every layer or a second editable document.
async function staticPlane(layers:Layers,host:InspectableDrawingRenderer,width:number,height:number,valid:()=>boolean){
  const ids=new Set(layers.filter(l=>l.visible&&l.opacity>0&&!l.baseColor).map(l=>l.surfaceId));
  if(!ids.size)return;
  const groups=new Map<string,TileReadRequest[]>();
  for(const {surfaceKey,key} of host.backend.tiles.values()){
    if(!ids.has(surfaceKey))continue;
    const group=groups.get(key)??[];
    group.push({surfaceId:surfaceKey,key});groups.set(key,group);
  }
  if(!groups.size)return;
  // Use the same sampling origin across neighbouring tiles. Bound each
  // static plane to 16 MiB even on very large works.
  const step=width*height>16_777_216?4:width*height>4_194_304?2:1;
  const plane=document.createElement('canvas');
  plane.width=Math.ceil(width/step);plane.height=Math.ceil(height/step);
  plane.style.cssText=sheetStyle;
  plane.style.width=plane.width*step+'px';plane.style.height=plane.height*step+'px';
  const ctx=plane.getContext('2d')!;
  const tile=document.createElement('canvas');tile.width=tile.height=TILE;
  const temp=tile.getContext('2d')!,empty=new Uint8Array(TILE*TILE*4);
  const tables=new Map<object,Uint8Array>();
  const pending=new Map<string,Map<string,Uint8Array>>();
  let batch:TileReadRequest[]=[];
  async function flush(){
    const rows=await readGpuTiles(host.backend,batch,valid);
    batch=[];
    for(const {key,surfaceId,pixels} of rows){
      const inputs=pending.get(key)??new Map<string,Uint8Array>();
      inputs.set(surfaceId,pixels);
      if(inputs.size<groups.get(key)!.length){pending.set(key,inputs);continue;}
      pending.delete(key);
      const [tx=0,ty=0]=key.split(',').map(Number),x=tx*TILE,y=ty*TILE;
      const rgba=await compositeArtworkRegion(layers,{x,y,width:TILE,height:TILE},async id=>inputs.get(id)??empty,undefined,tables);
      if(!rgba)throw Error('変形中の背景を準備できませんでした。');
      const image=new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>,TILE,TILE);
      if(step===1)ctx.putImageData(image,x,y);
      else{
        temp.putImageData(image,0,0);
        ctx.drawImage(tile,x/step,y/step,TILE/step,TILE/step);
      }
    }
  }
  for(const group of groups.values())for(const request of group){
    batch.push(request);
    if(batch.length===16)await flush();
  }
  if(batch.length)await flush();
  return plane;
}

// All three planes appear and disappear in one DOM change. The live renderer
// stays intact underneath, including while a cancelled edit is being dropped.
export async function prepareTransformStage(root:DocumentRoot,id:LayerId,solo:LayerId|undefined,
  host:InspectableDrawingRenderer,valid:()=>boolean){
  const {width,height}=root;
  const layers=captureExportLayers(root,solo),index=root.rootLayerIds.indexOf(id);
  const below=layers.slice(0,index),above=layers.slice(index+1),edited=layers[index]!;
  if(layers.some((l,i)=>i!==index&&l.visible&&l.opacity>0&&!l.baseColor)){
    await host.drain(false);await host.inspect();
    if(!valid())throw Error('変形する対象が変わりました。');
  }
  const frame=document.createElement('div'),active=document.createElement('div');
  frame.dataset.transformStage='';
  frame.style.cssText=sheetStyle+';overflow:hidden;transform-origin:0 0;z-index:3;background:#fff';
  frame.style.width=width+'px';frame.style.height=height+'px';
  active.style.cssText=sheetStyle+';isolation:isolate';
  active.style.opacity=String(edited.opacity);
  const bottom=await staticPlane(below,host,width,height,valid);
  // A clip must never turn into an unmasked sheet when the source is
  // temporarily in the moving plane. Resolve dependent clips at rest.
  const topIds=new Set(above.map(l=>l.surfaceId));
  const top=await staticPlane(above.filter(l=>!l.clipSurfaceId||topIds.has(l.clipSurfaceId)),host,width,height,valid);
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
  return {show,showPixels,visible:()=>frame.isConnected};
}
export type TransformStage=Awaited<ReturnType<typeof prepareTransformStage>>;

import type {Transform} from './geometry';
import {changedMotion,type MotionRegion} from './motionRegion';
import {CANONICAL_TILE_SIZE} from '@illustro/core';
import type {CoreDocument,LayerId,LayerNode} from '@illustro/core';
import {TILE} from '@illustro/brush-rt';
import {captureExportLayers,compositeArtworkRegion,type FrozenExport} from '../export/basicExport';
import {orderedReads,readGpuTiles,type TileReadRequest} from '../gpuReadback';
import type {InspectableDrawingRenderer} from '../selection/tileCapture';

type Layers=FrozenExport['layers'];
type Reader=NonNullable<ReturnType<CoreDocument['resolvedRasterReader']>>;
type StageRenderer=InspectableDrawingRenderer&{
  captureStack?:(rect:{surfaces:{surfaceId:string;opacity:number}[];width:number;height:number;pad:number})=>
    Promise<{bitmap:ImageBitmap;x:number;y:number}|undefined>;
};
// A fully opaque normal tile is a complete starting image for every
// independent layer above it. Inspect the exact straight-alpha bytes and
// preserve even a single translucent pixel. Padding counts as transparent.
const alphaMask=new Uint32Array(Uint8Array.of(0,0,0,255).buffer)[0]!;
function hidesBackground(value:ReturnType<Reader>){
  if(typeof value==='number')return !(~value&alphaMask);
  if(value.length!==TILE*TILE)return false;
  // Reject soft borders before scanning an otherwise solid cell.
  if(~(value[0]!&value[TILE-1]!&value[value.length-TILE]!&value[value.length-1]!&value[value.length>>>1]!)&alphaMask)return false;
  for(let i=0;i<value.length;i+=4){
    if(~(value[i]!&value[i+1]!&value[i+2]!&value[i+3]!)&alphaMask)return false;
  }
  return true;
}

const sheetStyle='position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;aspect-ratio:auto;background:transparent;pointer-events:none';

// Keep at most one detached set of planes per renderer. No active frame, transformed
// pixels or document history are retained. Layer order and inherited group
// settings matter even when all the layer objects are unchanged.
type Plane={signature:string;layers:WeakRef<LayerNode>[];canvas:HTMLCanvasElement};
const recent=new WeakMap<InspectableDrawingRenderer,Plane[]>();
const lost=new WeakSet<HTMLCanvasElement>();

// Use the same sampling origin across neighbouring tiles. Bound each
// static plane to 16 MiB even on very large works.
async function staticPlane(layers:Layers,host:InspectableDrawingRenderer,width:number,height:number,step:number,
  valid:()=>boolean,readers:Map<string,Reader>,nodes:Map<string,LayerNode>,crop=false){
  const ids=new Set(layers.filter(l=>l.visible&&l.opacity>0&&!l.baseColor).map(l=>l.surfaceId));
  if(!ids.size)return;
  const groups=new Map<string,TileReadRequest[]>();
  const insert=(surfaceId:string,key:string)=>{
    const group=groups.get(key)??[];
    group.push({surfaceId,key});groups.set(key,group);
  };
  // A resolved layer has a complete immutable inventory in Core. Waiting for
  // a GPU fence to discover these same tiles can stall a new gesture.
  for(const surfaceId of readers.keys()){
    for(const [key,value] of nodes.get(surfaceId)!.surface.tiles.entries()){
      if(!value.baseBlockId)continue;
      const [u=0,v=0]=key.split(',').map(Number),n=CANONICAL_TILE_SIZE/TILE;
      for(let j=0;j<n;j++)for(let i=0;i<n;i++){
        const x=u*n+i,y=v*n+j;
        if(x>=0&&y>=0&&x*TILE<width&&y*TILE<height)insert(surfaceId,x+','+y);
      }
    }
  }
  if(readers.size<ids.size)for(const {surfaceKey,key} of host.backend.tiles.values()){
    if(ids.has(surfaceKey)&&!readers.has(surfaceKey))insert(surfaceKey,key);
  }
  // A stationary clipping source may sit below the moving layer. Its
  // pixels are inputs to the upper plane, never an extra painted layer.
  // Avoid fetching a whole background where no upper content exists.
  const references=new Set(layers.filter(l=>l.referenceOnly).map(l=>l.surfaceId));
  if(references.size)for(const [key,group] of groups){
    if(group.every(r=>references.has(r.surfaceId)))groups.delete(key);
  }
  if(!groups.size)return;
  // A stationary plane need only cover occupied tiles. Keep one transparent
  // sample around the edges for subpixel CSS filtering. Mask and follower
  // textures retain their documented full-image coordinate systems.
  let left=0,top=0,right=width,bottom=height;
  if(crop){
    left=width;top=height;right=bottom=0;
    for(const key of groups.keys()){
      const [u=0,v=0]=key.split(',').map(Number);
      left=Math.min(left,u*TILE);right=Math.max(right,(u+1)*TILE);
      top=Math.min(top,v*TILE);bottom=Math.max(bottom,(v+1)*TILE);
    }
    left=Math.max(0,left-step);top=Math.max(0,top-step);
    right=Math.min(width,right+step);bottom=Math.min(height,bottom+step);
    // Spend spare capacity on the original sample grid for sparse art.
    while(step>1&&(right-left)*(bottom-top)<=4_194_304*(step/2)**2)step/=2;
  }
  const plane=document.createElement('canvas');
  plane.width=Math.ceil((right-left)/step);plane.height=Math.ceil((bottom-top)/step);
  plane.style.cssText=sheetStyle;
  if(left)plane.style.left=left+'px';
  if(top)plane.style.top=top+'px';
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
  // Visit the resolved foreground first. A brush-only lower layer may
  // require a GPU fence. Do not even request it behind opaque paint.
  // The compositor still sees the original back-to-front layer order.
  const rank=new Map(layers.map((l,i)=>[l.surfaceId,i] as const));
  const prepared=new Map<TileReadRequest,ReturnType<Reader>>();
  const cuts=new Map<string,number>();
  const index=(r:TileReadRequest)=>rank.get(r.surfaceId)!;
  const front=(a:TileReadRequest,b:TileReadRequest)=>index(b)-index(a);
  function* batches(){
    let batch:TileReadRequest[]=[];
    for(const group of groups.values()){
      const canSkip=independent&&readers.size&&group.length>1;
      if(canSkip)group.sort(front);
      for(let i=0;i<group.length;i++){
        const request=group[i]!;
        if(canSkip&&i+1<group.length){
          const at=index(request),layer=layers[at]!,reader=readers.get(request.surfaceId);
          if(reader&&layer.opacity===1&&!layer.mask&&!layer.blend&&!layer.referenceOnly){
            const [u=0,v=0]=request.key.split(',').map(Number);
            const value=reader(u,v);
            // Reuse the probe in the regular install pass. Never look ahead
            // past the same two bounded batches used for GPU transfers.
            prepared.set(request,value);
            if(hidesBackground(value)){
              group.length=i+1;
              cuts.set(request.key,at);
            }
          }
        }
        batch.push(request);
        if(batch.length===16){yield batch;batch=[];}
      }
    }
    if(batch.length)yield batch;
  }
  const overlap=!!('remote' in host&&host.remote&&readers.size<ids.size);
  await orderedReads(batches(),overlap,async batch=>{
    if(!valid())throw Error('変形する対象が変わりました。');
    const requests=batch.filter(r=>!readers.has(r.surfaceId));
    return requests.length?readGpuTiles(host.backend,requests,valid):[];
  },async(batch,rows)=>{
    if(!valid())throw Error('変形する対象が変わりました。');
    let index=0;
    for(const request of batch){
      const {key,surfaceId}=request;
      const reader=readers.get(surfaceId);
      let pixels:Uint8Array;
      if(reader){
        const [u=0,v=0]=key.split(',').map(Number);
        const value=prepared.get(request)??reader(u,v);
        prepared.delete(request);
        pixels=typeof value==='number'?(value===0?empty:new Uint8Array(new Uint32Array(TILE*TILE).fill(value).buffer))
          :new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
      }else pixels=rows[index++]!.pixels;
      const inputs=pending.get(key)??new Map<string,Uint8Array>();
      inputs.set(surfaceId,pixels);
      if(inputs.size<groups.get(key)!.length){pending.set(key,inputs);continue;}
      pending.delete(key);
      const [tx=0,ty=0]=key.split(',').map(Number),x=tx*TILE,y=ty*TILE;
      const start=cuts.get(key)??0;
      const stack=independent?layers.filter((l,i)=>i>=start&&(l.baseColor||inputs.has(l.surfaceId))):layers;
      const only=stack.length===1?stack[0]:undefined;
      const raw=only&&only.opacity===1&&!only.mask&&!only.blend&&!only.clipSurfaceId&&!only.isolation
        ?inputs.get(only.surfaceId):undefined;
      const rgba=raw?new Uint8ClampedArray(raw.buffer,raw.byteOffset,raw.byteLength):
        await compositeArtworkRegion(stack,{x,y,width:TILE,height:TILE},async id=>inputs.get(id)??empty,undefined,tables);
      if(!rgba)throw Error('変形中の背景を準備できませんでした。');
      const image=new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>,TILE,TILE);
      if(step===1)ctx.putImageData(image,x-left,y-top);
      else{
        temp.putImageData(image,0,0);
        ctx.drawImage(tile,(x-left)/step,(y-top)/step,TILE/step,TILE/step);
      }
    }
  });
  if(!valid())throw Error('変形する対象が変わりました。');
  return plane;
}

// All three planes appear and disappear in one DOM change. The live renderer
// stays intact underneath, including while a cancelled edit is being dropped.
export async function prepareTransformStage(doc:CoreDocument,id:LayerId,solo:LayerId|undefined,
  host:StageRenderer,valid:()=>boolean){
  const root=doc.root,head=doc.head,{width,height}=root;
  const layers=captureExportLayers(root,solo),index=root.rootLayerIds.indexOf(id);
  const below=layers.slice(0,index),above=layers.slice(index+1),edited=layers[index]!;
  const nodes=new Map(layers.map((l,i)=>[l.surfaceId,root.getLayer(root.rootLayerIds[i]!)]));
  const prior=recent.get(host)??[],planes:Plane[]=[];
  recent.delete(host);
  let inspected=false;
  const step=width*height>16_777_216?4:width*height>4_194_304?2:1;
  async function prepare(stack:Layers,role='static',sample=step){
    if(!stack.some(l=>!l.referenceOnly&&l.visible&&l.opacity>0&&!l.baseColor))return;
    const signature=JSON.stringify([width,height,solo,role,sample,stack.map(l=>[l.visible,l.clipSurfaceId,l.isolation,l.referenceOnly])]);
    const cached=prior.find(p=>p.signature===signature&&!lost.has(p.canvas)&&
      stack.every((l,i)=>p.layers[i]?.deref()===nodes.get(l.surfaceId)));
    if(cached){
      cached.canvas.style.display='';
      planes.push(cached);
      return cached.canvas;
    }
    const readers=new Map<string,Reader>();
    let needGpu=false;
    for(const l of stack)if(l.visible&&l.opacity>0&&!l.baseColor){
      const reader=doc.resolvedRasterReader(nodes.get(l.surfaceId)!.id,head);
      if(reader)readers.set(l.surfaceId,reader);
      else needGpu=true;
    }
    // The worker owns both the exact tile inventory and their textures.
    // Capture the pair together, before a full drain and inspection would
    // start another round trip. Complex and oversized stacks fall back.
    if(needGpu&&role==='static'&&host.remote&&host.captureStack){
      const visible=stack.filter(l=>l.visible&&l.opacity>0);
      if(visible.every(l=>!l.mask&&!l.blend&&!l.baseColor&&!l.clipSurfaceId&&!l.isolation&&!l.referenceOnly)){
        const surfaces=visible.map(({surfaceId,opacity})=>({surfaceId,opacity}));
        const sheet=await host.captureStack({surfaces,width,height,pad:sample});
        if(sheet){
          const {bitmap,x,y}=sheet;
          try{
            if(!valid())throw Error('変形する対象が変わりました。');
            const canvas=document.createElement('canvas');
            canvas.width=bitmap.width;canvas.height=bitmap.height;
            canvas.style.cssText=sheetStyle;
            canvas.style.left=x+'px';canvas.style.top=y+'px';
            canvas.style.width=bitmap.width+'px';canvas.style.height=bitmap.height+'px';
            const display=canvas.getContext('bitmaprenderer');
            if(display){
              display.transferFromImageBitmap(bitmap);
              canvas.addEventListener('contextlost',()=>lost.add(canvas),{once:true});
              planes.push({signature,layers:stack.map(l=>new WeakRef(nodes.get(l.surfaceId)!)),canvas});
              return canvas;
            }
          }finally{bitmap.close();}
        }
        if(!valid())throw Error('変形する対象が変わりました。');
      }
    }
    if(needGpu&&!inspected){
      await host.drain(false);
      // The remote drain already publishes the exact inventory via stats(true).
      if(!('remote' in host&&host.remote))await host.inspect();
      if(!valid())throw Error('変形する対象が変わりました。');
      inspected=true;
    }
    const canvas=await staticPlane(stack,host,width,height,sample,valid,readers,nodes,role==='static');
    if(canvas)planes.push({signature,layers:stack.map(l=>new WeakRef(nodes.get(l.surfaceId)!)),canvas});
    return canvas;
  }
  const frame=document.createElement('div'),active=document.createElement('div');
  frame.dataset.transformStage='';
  frame.style.cssText=sheetStyle+';overflow:hidden;transform-origin:0 0;z-index:3;background:#fff';
  frame.style.width=width+'px';frame.style.height=height+'px';
  const stack=document.createElement('div');
  // Keep transparent pixels transparent when evaluating CSS blend modes.
  // The white UI paper is outside this isolated compositing group.
  stack.style.cssText=sheetStyle;
  if(below.some(l=>l.visible&&l.baseColor==='white'&&l.opacity===1&&!l.mask&&!l.clipSurfaceId&&!l.isolation))
    stack.style.background='#fff';
  const blend=edited.blend;
  const nativeBlend=blend&&!edited.isolation&&blend.space==='encoded'&&!blend.effect?.enabled&&
    !blend.tone&&!blend.gradientMap&&!blend.adjustment&&
    ['multiply','screen','lighten','darken','difference','exclusion','overlay','color-burn','color-dodge','hard-light','soft-light','hue','saturation','color','luminosity'].includes(blend.mode)
    ?blend.mode:'normal';
  active.style.cssText=sheetStyle;
  // Normal source-over is associative. Do not ask the compositor to
  // isolate two extra full-page groups unless CSS needs a blend backdrop.
  if(nativeBlend!=='normal')stack.style.isolation=active.style.isolation='isolate';
  const bottom=await prepare(below);
  // A moving clipped layer uses the stationary source alpha. Conversely the
  // ordinary layers clipped to the moving image follow its live alpha.
  const base=below.find(l=>l.surfaceId===edited.clipSurfaceId);
  const following:Layers[number][]=[];
  if(nativeBlend==='normal')for(const child of above){
    if(!child.visible||!child.opacity)continue;
    if(child.clipSurfaceId!==edited.surfaceId||child.isolation||child.blend&&(
      child.blend.mode!=='normal'||child.blend.tone?.source==='backdrop'||
      child.blend.adjustment||child.blend.gradientMap))break;
    following.push(child);
  }
  // Source-only effects and tone ranges on a follower are stationary.
  // Bake those once. A clip source itself contributes only its masked alpha.
  const single=(l:Layers[number],paint=false)=>[{surfaceId:l.surfaceId,visible:l.visible,opacity:l.opacity,
    ...(l.mask?{mask:l.mask}:{}),...(paint&&l.blend?{blend:l.blend}:{})}];
  const clip=base&&!base.baseColor?await prepare(single(base),'clip'):undefined;
  const coverage=base?(base.baseColor?(base.visible?base.opacity:0):clip?1:0):1;
  const followers:HTMLCanvasElement[]=[];
  // Keep the first sheet at the usual static resolution. Cap the total
  // backing stores for additional followers within the live 32 MiB budget.
  // Idle refinement and commit always composite the original full layers.
  const texels=(sample:number)=>Math.ceil(width/sample)*Math.ceil(height/sample);
  let extra=step;
  const available=Math.max(1,8*1024*1024-texels(step));
  while(texels(extra)*(following.length-1)>available&&extra<Math.max(width,height))extra*=2;
  // The last document column/row may occupy a fraction of a texel. Keep
  // the same origin and scale across CSS, GL and 2D fallback pictures.
  const steps=[step];
  for(const child of following){
    const sample=followers.length?extra:step;
    const sheet=await prepare(single(child,true),'follower',sample);
    if(sheet){followers.push(sheet);steps.push(sample);}
  }
  const opacity=edited.opacity*coverage;
  active.style.opacity=String(opacity);
  active.style.mixBlendMode=nativeBlend;
  // Only clips that track the edited source leave the static plane.
  // For a fixed sibling above the edit, supply the lower source's alpha,
  // mask and opacity without painting its colour over the moving layer.
  const stationary=above.filter(l=>l.clipSurfaceId!==edited.surfaceId);
  const needed=new Set(stationary.filter(l=>l.visible&&l.opacity>0).map(l=>l.clipSurfaceId));
  const references=below.filter(l=>needed.has(l.surfaceId)).map(l=>({...l,referenceOnly:true}));
  const top=await prepare([...references,...stationary]);
  prior.length=0;
  if(!valid())throw Error('変形する対象が変わりました。');
  if(bottom)stack.append(bottom);
  stack.append(active);
  // Simple independent siblings can surround an incoming brush preview.
  // A clip, effect or isolation boundary requires a real recomposition.
  const acceptsInk=!solo&&edited.visible&&opacity===1&&!edited.blend&&!edited.mask&&
    !edited.clipSurfaceId&&!edited.isolation&&above.every(l=>!l.visible||
      (!l.clipSurfaceId&&!l.blend&&!l.isolation&&!l.mask&&!l.baseColor));
  if(acceptsInk){
    active.dataset.inkSurface=edited.surfaceId;
    // Contain the moving plane (z=3) and the preview (z=4) below
    // the next positioned sibling, even if the edited layer is opaque.
    active.style.zIndex='0';
  }
  if(top)stack.append(top);
  frame.append(stack);
  let raster:HTMLCanvasElement|undefined,lower:HTMLCanvasElement|undefined,upper:HTMLCanvasElement|undefined;
  let merged=false,painted:Transform|undefined;
  function show(node:HTMLElement,composite=false){
    if(composite!==merged){
      merged=composite;
      if(acceptsInk){
        if(merged)delete active.dataset.inkSurface;
        else active.dataset.inkSurface=edited.surfaceId;
      }
      if(bottom)bottom.style.display=merged?'none':'';
      if(top)top.style.display=merged?'none':'';
      active.style.mixBlendMode=merged?'normal':nativeBlend;
    }
    const alpha=merged||node.hasAttribute('data-with-clip')?'1':String(opacity);
    if(active.style.opacity!==alpha)active.style.opacity=alpha;
    if(active.firstChild!==node)active.replaceChildren(node);
    return frame;
  }
  function motionRegion(pose:Transform,w:number,h:number){
    if(!painted||!raster||active.firstChild!==raster||!frame.isConnected||merged||clip||followers.length||
      raster.width!==w||raster.height!==h||lost.has(raster))return;
    return changedMotion(painted,pose,width,height,w,h);
  }
  function showPixels(image:ImageData,composite=false,pose?:Transform,region?:MotionRegion){
    if(region){
      if(!raster||lost.has(raster)||active.firstChild!==raster)throw Error('変形表示を更新できません。');
      raster.getContext('2d')!.putImageData(image,region.x,region.y);
      painted=pose;
      return frame;
    }
    painted=undefined;
    // A resize clears a canvas. Populate a different one before the swap.
    if(!raster||lost.has(raster)||raster.width!==image.width||raster.height!==image.height){
      raster=document.createElement('canvas');
      raster.width=image.width;raster.height=image.height;raster.style.cssText=sheetStyle;
      raster.addEventListener('contextlost',e=>lost.add(e.target as HTMLCanvasElement),{once:true});
    }
    const ctx=raster.getContext('2d')!;
    ctx.putImageData(image,0,0);
    // Preserve the mask and both directions of clipping even on frames
    // rendered before the GL device is ready or after a lost context.
    if(!composite&&(clip||followers.length)){
      function draw(context:CanvasRenderingContext2D,sheet:HTMLCanvasElement,index:number){
        const sample=steps[index]!;
        context.drawImage(sheet,0,0,width/sample,height/sample,0,0,image.width,image.height);
      }
      ctx.save();
      if(clip){
        ctx.globalCompositeOperation='destination-in';
        draw(ctx,clip,0);
      }
      if(followers.length){
        lower??=document.createElement('canvas');
        if(lower.width!==image.width)lower.width=image.width;
        if(lower.height!==image.height)lower.height=image.height;
        const base=lower.getContext('2d')!;
        base.globalCompositeOperation='copy';base.globalAlpha=opacity;
        base.drawImage(raster,0,0);
        if(followers.length===1){
          ctx.globalCompositeOperation='source-in';ctx.globalAlpha=opacity;
          draw(ctx,followers[0]!,1);
          ctx.globalCompositeOperation='destination-over';ctx.globalAlpha=1;
          ctx.drawImage(lower,0,0);
        }else{
          // Each clip references the original moving alpha. The accumulated
          // composite grows more opaque and cannot be used as the next mask.
          upper??=document.createElement('canvas');
          if(upper.width!==image.width)upper.width=image.width;
          if(upper.height!==image.height)upper.height=image.height;
          const paint=upper.getContext('2d')!;
          ctx.globalCompositeOperation='copy';ctx.drawImage(lower,0,0);
          ctx.globalCompositeOperation='source-over';
          for(const [i,follower] of followers.entries()){
            paint.globalCompositeOperation='copy';
            draw(paint,follower,i+1);
            paint.globalCompositeOperation='destination-in';paint.drawImage(lower,0,0);
            ctx.drawImage(upper,0,0);
          }
        }
        raster.dataset.withClip='';
      }
      ctx.restore();
    }
    painted=pose;
    return show(raster,composite);
  }
  function release(){
    if(frame.isConnected)return;
    // Two 3000×3000 half-scale neighbours fit, but not two dense 4K sheets.
    let budget=18*1024*1024;
    const detached=planes.filter(({canvas})=>{
      if((canvas.parentElement!==stack&&canvas!==clip&&!followers.includes(canvas))||lost.has(canvas))return false;
      const bytes=canvas.width*canvas.height*4;
      if(bytes>budget)return false;
      budget-=bytes;canvas.remove();return true;
    });
    if(detached.length){
      recent.set(host,detached);
      // Keep adjacent moves fast, but do not pin a closed work or leave
      // up to 18 MiB of stationary canvases attached for the whole session.
      const owner=new WeakRef(host),batch=new WeakRef(detached);
      setTimeout(()=>{
        const h=owner.deref(),held=batch.deref();
        if(!h||!held||recent.get(h)!==held)return;
        recent.delete(h);
        for(const {canvas} of held)if(!canvas.parentElement)canvas.width=canvas.height=1;
      },4000);
    }
  }
  return {show,showPixels,motionRegion,visible:()=>frame.isConnected,release,motion:{clip,followers,opacity,steps}};
}
export type TransformStage=Awaited<ReturnType<typeof prepareTransformStage>>;

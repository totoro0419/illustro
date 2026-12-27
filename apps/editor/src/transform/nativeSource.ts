import type {DocumentRoot,LayerNode} from '@illustro/core';

// A completed projection can be a lossless native-size source for the drag
// plane when its sole visible content is exactly the unmodified layer. Do
// not use a viewport screenshot, a scaled/cropped plane or a live overlay.
type Style={
  surfaceKey:string;visible:boolean;opacity:number;white?:boolean;
  mask?:unknown;clipKey?:string;isolation?:unknown;blend?:unknown;
};
type RetainedHost={
  sentStyles?:readonly Style[];epoch:number;sequence:number;documentVersion:number;
  pendingCoverage:Map<unknown,unknown>;layers:Map<unknown,unknown>;
  disposed?:boolean;mirror?:unknown;errors:unknown[];
  documentPresentation?:{
    dirty:Map<unknown,unknown>;mirror?:boolean;
    plane?:{x:number;y:number;step:number;canvas:HTMLCanvasElement;
      color:string;context:CanvasRenderingContext2D};
  };
};
type Projection={source:WeakRef<LayerNode['surface']>;version:number;epoch:number};
const current=new WeakMap<object,Projection>();

// The host restores through a FIFO picture/receipt barrier. Freeze the
// exact set of styles at submission and accept only its own completion.
export function beginProjection(host:object,root:DocumentRoot){
  current.delete(host);
  const renderer=host as RetainedHost;
  const styles=renderer.sentStyles;
  if(root.width*root.height<2_000_000||Math.max(root.width,root.height)>4096||
    !renderer.documentPresentation||styles?.length!==root.rootLayerIds.length||typeof WeakRef==='undefined')return;
  let source:LayerNode['surface']|undefined;
  for(let i=0;i<styles.length;i++){
    const style=styles[i]!,layer=root.getLayer(root.rootLayerIds[i]!);
    if(style.surfaceKey!==layer.surface.descriptor.surfaceId)return;
    if(!style.visible||!style.opacity)continue;
    if(style.white||style.mask||style.clipKey||style.isolation||style.blend)return;
    if(!layer.surface.tiles.size)continue;
    if(source||style.opacity!==1||layer.surface.hasMutations())return;
    source=layer.surface;
  }
  if(!source)return;
  const ref=new WeakRef(source);
  return ()=>{
    const {documentVersion:version,sequence,epoch}=renderer;
    if(version&&version===sequence&&styles===renderer.sentStyles)
      current.set(host,{source:ref,version,epoch});
  };
}

export function projectedSource(host:object,layer:LayerNode,width:number,height:number){
  const record=current.get(host);
  if(!record||record.source.deref()!==layer.surface)return;
  const h=host as RetainedHost,p=h.documentPresentation,plane=p?.plane;
  if(!p||!plane||p.dirty.size||p.mirror||h.disposed||h.errors.length||h.mirror||
     h.epoch!==record.epoch||h.sequence!==record.version||h.documentVersion!==record.version||
     h.layers.size||h.pendingCoverage.size||plane.x||plane.y||plane.step!==1||
     plane.color!=='#fff'||plane.canvas.width!==width||plane.canvas.height!==height||
     plane.context.isContextLost?.())return;
  return plane.canvas;
}

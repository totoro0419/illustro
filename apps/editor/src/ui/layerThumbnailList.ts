import type {LayerId,LayerNode} from '@illustro/core';

type Thumbnail={data:Uint8ClampedArray|null;bounds:readonly [number,number,number,number]|null};
type CurrentView={
 document:object;width:number;height:number;busy:()=>boolean;
 layers:readonly LayerNode[];read:(id:LayerId)=>Promise<Thumbnail|null>;
};
type Cached={layer:LayerNode;image:Thumbnail};

export class LayerThumbnailList{
 private timer:number|undefined;
 private view:CurrentView|null=null;
 private cache=new Map<LayerId,Cached>();
 // Undo retains immutable layer nodes. Bound the extra image payloads
 // even when every one of those nodes is still reachable from history.
 private prior=new WeakMap<LayerNode,Thumbnail>();
 private priorCount=0;
 private reading:symbol|null=null;
 private painted=new WeakMap<HTMLCanvasElement,Thumbnail>();
 constructor(private lists:readonly HTMLElement[]){
  for(const list of lists)list.addEventListener('scroll',()=>this.schedule(45),{passive:true});
 }

 // Search reuses the same artwork cache. Only visible rows enter the queue.
 attachList(list:HTMLElement){
  const refresh=()=>this.schedule(45);
  this.lists=[...this.lists,list];
  list.addEventListener('scroll',refresh,{passive:true});
  return refresh;
 }

 update(view:CurrentView|null){
  const size=view?view.width+'×'+view.height:'';
  const replaced=view&&(view.document!==this.cachedDocument||size!==this.cachedSize);
  // A previous surface may never finish its read. Retire only that read,
  // retaining same-work cached thumbnails when the UI is briefly hidden.
  if(!view||replaced)this.reading=null;
  if(replaced){
   this.cache.clear();this.prior=new WeakMap();this.priorCount=0;
   const target=document.getElementById('studioLayerThumb');
   if(target)target.dataset.empty='';
   this.cachedDocument=view.document;
   this.cachedSize=size;
   this.painted=new WeakMap();
  }
  this.view=view;
  if(!this.reading)this.schedule(32);
 }
 private cachedDocument:object|null=null;
 private cachedSize='';

 private entries(){
  const entries=this.lists.filter(list=>list.checkVisibility()).flatMap(list=>{
   const rows=[...list.querySelectorAll<HTMLCanvasElement>('canvas[data-thumbnail-layer]')];
   if(rows.length<8||list.scrollHeight<=list.clientHeight)return rows;
   const bounds=list.getBoundingClientRect();
   return rows.filter(canvas=>{
    const r=canvas.getBoundingClientRect();
    return r.bottom>=bounds.top-64&&r.top<=bounds.bottom+64;
   });
  });
  const target=document.getElementById('studioLayerThumb') as HTMLCanvasElement|null;
  if(target?.dataset.thumbnailLayer&&target.parentElement?.checkVisibility())entries.unshift(target);
  return entries;
 }
 private paintCached(entries=this.entries()){
  if(!this.view)return;
  for(const canvas of entries){
   const cached=this.cache.get(canvas.dataset.thumbnailLayer as LayerId);
   if(!cached||this.painted.get(canvas)===cached.image)continue;
   const {data,bounds}=cached.image,ctx=canvas.getContext('2d');
   if(!ctx)continue;
   ctx.clearRect(0,0,canvas.width,canvas.height);
   if(data){
     const rgba=data.buffer instanceof ArrayBuffer?new Uint8ClampedArray(data.buffer,data.byteOffset,data.byteLength):new Uint8ClampedArray(data);
     ctx.putImageData(new ImageData(rgba,canvas.width,canvas.height),0,0);
   }
   this.painted.set(canvas,cached.image);
   if(canvas.id==='studioLayerThumb'){
    // [hidden] participates in many workspace :has() rules. A local state
    // on this decorative thumbnail only affects it and the fallback icon.
    if(data)delete canvas.dataset.empty;
    else if(canvas.dataset.empty===undefined)canvas.dataset.empty='';
    continue;
   }
   const location=canvas.nextElementSibling as HTMLElement|null;
   if(!location)continue;
   const hidden=!bounds||bounds[2]-bounds[0]>.92&&bounds[3]-bounds[1]>.92;
   if(hidden){
    if(location.dataset.empty===undefined)location.dataset.empty='';
   }else if(location.dataset.empty!==undefined)delete location.dataset.empty;
   if(bounds&&!hidden){
    const [x0,y0,x1,y1]=bounds;
    const dot=location.firstElementChild as HTMLElement;
    dot.style.left=(x0+x1)*50+'%';
    dot.style.top=(y0+y1)*50+'%';
   }
  }
 }
 private schedule(delay:number){
  window.clearTimeout(this.timer);
  if(this.view)this.timer=window.setTimeout(()=>void this.refresh(),delay);
 }
 private async refresh(){
  const view=this.view;
  if(!view||this.reading)return;
  // Don't force layout while the layer stack is being rebuilt. Read once after
  // the updates settle, and wait for painting and file writes to finish.
  if(view.busy()){this.schedule(65);return;}
  const entries=this.entries();
  this.paintCached(entries);
  const displayed=new Set(entries.map(canvas=>canvas.dataset.thumbnailLayer));
  if(!displayed.size)return;
  const byId=new Map(view.layers.map(layer=>[layer.id,layer]));
  for(const id of this.cache.keys())if(!byId.has(id))this.cache.delete(id);
  const layer=[...displayed].map(id=>byId.get(id as LayerId)).find(layer=>{
   if(!layer)return false;
   const old=this.cache.get(layer.id)?.layer;
   return !old||old.surface!==layer.surface||old.baseColor!==layer.baseColor||old.editable!==layer.editable||
    old.deformation!==layer.deformation||old.imageLink!==layer.imageLink||old.vectorMask!==layer.vectorMask;
  });
  if(!layer)return;
  const owner=this.reading=Symbol();
  let retry=40;
  try{
   const image=this.prior.get(layer)??await view.read(layer.id);
   if(this.reading!==owner)return;
   if(!image){retry=180;return;}
   const current=this.view;
   if(current&&current.document===view.document&&current.width===view.width&&current.height===view.height&&
      current.layers.some(item=>item===layer)&&!current.busy()){
      this.cache.set(layer.id,{layer,image});
      if(!this.prior.has(layer)){
       if(this.priorCount>=64){this.prior=new WeakMap();this.priorCount=0;}
       this.prior.set(layer,image);this.priorCount++;
      }
    }
  }catch{
   // A surface can close while the worker is reading it.
   retry=500;
  }finally{
   if(this.reading===owner){
    this.reading=null;
    if(this.view&&!this.view.busy())this.paintCached(this.view===view?entries:this.entries());
    this.schedule(retry);
   }
  }
 }
}

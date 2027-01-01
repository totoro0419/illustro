// Reuse immutable composed cells for retransmission. Only the outgoing copy
// changes ownership. Each packet can replace an arbitrary set of disjoint cells.
const BYTES=32*32*4;
export class WorkerStrokeSink {
 constructor(notify,id=null){
  this.atomic=true;this.sparse=true;this.notify=notify;this.id=id;
  this.layers=new Map;this.changed=new Set;this.retired=new Set;
  this.cells=new Map;this.dirty=new Set;this.allocations=0;
 }
 updateOrigin(){}
 forStroke(id){
  let layer=this.layers.get(id);
  if(!layer){
   layer=new WorkerStrokeSink(()=>{this.changed.add(id);this.notify();},id);
   this.layers.set(id,layer);
  }
  return layer;
 }
 configure(plan){
  if(this.plan!==plan){
   this.cells.clear();this.dirty.clear();this.reset=true;this.plan=plan;
   return true;
  }
  return false;
 }
 draw(_plan,_rects,_guards,cells){
  for(const {key,image} of cells){
   if(!this.cells.has(key))this.allocations++;
   this.cells.set(key,image.data);this.dirty.add(key);
  }
  this.notify();
 }
 reproject(from){this.view=Array.from(from);}
 retireStroke(id){const layer=this.layers.get(id);if(!layer)return;layer.destroy();this.layers.delete(id);this.changed.delete(id);this.retired.add(id);this.notify();}
 hide(){for(const id of [...this.layers.keys()])this.retireStroke(id);}
 resend(){for(const [id,layer]of this.layers){layer.reset=true;this.changed.add(id);}}
 takeRetired(){
  const ids=[...this.retired];this.retired.clear();return ids;
 }
 snapshot(){return {layers:this.takeInk(),retired:this.takeRetired()};}
 takeInk(){
  const layers=[];
  for(const id of this.changed){
   const s=this.layers.get(id);if(!s?.view)continue;
   const {scale,polygon,smooth,screenWidth,screenHeight}=s.plan;
   const keys=s.reset?[...s.cells.keys()]:[...s.dirty];
   const bytes=new Uint8ClampedArray(keys.length*BYTES);
   for(let i=0;i<keys.length;i++)bytes.set(s.cells.get(keys[i]),i*BYTES);
   layers.push({id,view:s.view,rect:[0,0,screenWidth,screenHeight],scale,polygon,smooth,keys,bytes,reset:s.reset});
   s.dirty.clear();s.reset=false;
  }
  this.changed.clear();return layers;
 }
 get pixels(){return this.cells.size*BYTES/4+[...this.layers.values()].reduce((n,s)=>n+s.pixels,0);}
 get totalAllocations(){return this.allocations+[...this.layers.values()].reduce((n,s)=>n+s.totalAllocations,0);}
 destroy(){for(const s of this.layers.values())s.destroy();this.layers.clear();this.cells.clear();this.dirty.clear();this.changed.clear();this.retired.clear();}
}

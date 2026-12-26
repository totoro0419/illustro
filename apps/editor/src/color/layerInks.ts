import {hex,type RGB} from './model';

// A few last-used pigments per actual target, never the currently hovered
// layer or the final pixel colour of a blend. No pixel reads or journal writes.
const empty:readonly RGB[]=[];
export class LayerInks {
 private works=new WeakMap<object,Map<string,RGB[]>>();
 clear(){this.works=new WeakMap();}
 remember(work:object,layer:string,color:RGB){
   let layers=this.works.get(work);
   if(!layers){layers=new Map();this.works.set(work,layers);}
   const recent=layers.get(layer)??[];
   const code=hex(color);
   if(recent[0]&&hex(recent[0])===code)return;
   layers.delete(layer);
   layers.set(layer,[color,...recent.filter(c=>hex(c)!==code)].slice(0,4));
   if(layers.size>128)layers.delete(layers.keys().next().value!);
 }
 read(work:object,layer:string):readonly RGB[]{return this.works.get(work)?.get(layer)??empty;}
}
export function otherInks(current:RGB,previous:RGB,recent:readonly RGB[],limit=5){
 const seen=new Set([hex(current),hex(previous)]),result:RGB[]=[];
 for(const c of recent){
   const value=hex(c);
   if(seen.has(value))continue;
   seen.add(value);result.push(c);
   if(result.length>=limit)break;
 }
 return result;
}

// Exclude clear-water brushes and tools that can only move existing pigment.
export function depositsColor({mode,pigment,pigmentInput,pigmentSpeed}:Pick<import('../wet/paint').WetSettings,'mode'|'pigment'|'pigmentInput'|'pigmentSpeed'>){
 return ['mix','water','oil','pastel'].includes(mode)&&!!(pigment||pigmentInput||pigmentSpeed);
}

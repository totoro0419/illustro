// Materialized, immutable fill inputs only. A key denotes a tile which
// MIGHT have data, including hidden RGB. Absence is proof of zero RGBA.
// This records no pixels and does not keep either image or layer alive.
const occupancy=new WeakMap<Uint8Array,{width:number;height:number;keys:Set<number>}>();
export function indexInput(image:Uint8Array,width:number,height:number,keys:Set<number>){
 if(keys.size<Math.ceil(width/128)*Math.ceil(height/128))occupancy.set(image,{width,height,keys});
}
export function sparseInput(image:Uint8Array|undefined,width:number,height:number){
 const hit=image&&occupancy.get(image);
 return hit&&hit.width===width&&hit.height===height?hit.keys:undefined;
}

// Immutable captures from fillRasterReader. A missing child is known to
// be entirely transparent, including RGB below zero alpha.
// Never infer this from the boundary mask: e.g. white paper is not ink.
const occupancy=new WeakMap<Uint8Array,{width:number;height:number;blocks:Uint8Array}>();
export function markRasterSnapshot(pixels:Uint8Array,width:number,height:number,blocks:Uint8Array){
 occupancy.set(pixels,{width,height,blocks});
}
export function emptyTiles(pixels:Uint8Array|undefined,width:number,height:number){
 const grid=pixels&&occupancy.get(pixels);
 if(!grid||grid.width!==width||grid.height!==height||grid.blocks.length!==Math.ceil(width/128)*Math.ceil(height/128))return;
 const columns=Math.ceil(width/128);
 return (x:number,y:number)=>!grid.blocks[(y>>>7)*columns+(x>>>7)];
}

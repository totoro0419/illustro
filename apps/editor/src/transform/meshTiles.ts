import type {Point} from './geometry';
import type {triangles} from './mesh';

export type Patches=ReturnType<typeof triangles>;

// The one-pixel guard covers both the shared-edge tolerance and double
// rounding on ordinary meshes. Near collapse or far outside the document,
// keep the original point lookup and its complete, uncropped input.
export function stablePatches(patches:Patches){
  return patches.every(({target:[a,b,c]})=>
    Math.max(Math.abs(a.x),Math.abs(a.y),Math.abs(b.x),Math.abs(b.y),Math.abs(c.x),Math.abs(c.y))<=32768&&
    (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)>=16);
}

type Vertex={x:number;y:number;u:number;v:number};
function cut(polygon:Vertex[],axis:'x'|'y',edge:number,sign:1|-1){
  const result:Vertex[]=[];
  let a=polygon[polygon.length-1]!;
  for(const b of polygon){
    const inside=(b[axis]-edge)*sign>=0;
    if(inside!==((a[axis]-edge)*sign>=0)){
      const k=(edge-a[axis])/(b[axis]-a[axis]);
      result.push({x:a.x+k*(b.x-a.x),y:a.y+k*(b.y-a.y),u:a.u+k*(b.u-a.u),v:a.v+k*(b.v-a.v)});
    }
    if(inside)result.push(b);
    a=b;
  }
  return result;
}

export function meshFootprint(patches:Patches,x:number,y:number,right:number,bottom:number,
  include:(p:Point)=>void,visit?:(index:number)=>void){
  // Affine interpolation reaches its extrema on the clipped polygon,
  // not the whole triangle or extrapolated corners outside it. Carry
  // both sets of coordinates through each cut, even on thin triangles.
  for(let i=0;i<patches.length;i++){
    const {source,target}=patches[i]!;
    const [a,b,c]=target;
    if(Math.max(a.x,b.x,c.x)<x-1||Math.min(a.x,b.x,c.x)>right+1||
      Math.max(a.y,b.y,c.y)<y-1||Math.min(a.y,b.y,c.y)>bottom+1)continue;
    let polygon=target.map(({x,y},i)=>({x,y,u:source[i]!.x,v:source[i]!.y}));
    if(Math.min(a.x,b.x,c.x)<x-1)polygon=cut(polygon,'x',x-1,1);
    if(Math.max(a.x,b.x,c.x)>right+1)polygon=cut(polygon,'x',right+1,-1);
    if(Math.min(a.y,b.y,c.y)<y-1)polygon=cut(polygon,'y',y-1,1);
    if(Math.max(a.y,b.y,c.y)>bottom+1)polygon=cut(polygon,'y',bottom+1,-1);
    if(polygon.length)visit?.(i);
    for(const {u,v} of polygon)include({x:u,y:v});
  }
}

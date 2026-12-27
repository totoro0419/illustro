import type {Point} from './geometry';
import type {triangles} from './mesh';

export type Patches=ReturnType<typeof triangles>;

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

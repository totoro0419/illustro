import type {MaskData} from '../selection/mask';

// A translated center can only contribute at its own or its destination
// pixel. Combine both contributions before the same 8-bit threshold as RGBA.
export function moveSelectedCenters(path:readonly number[],mask:MaskData,dx:number,dy:number){
  const {width,height,alpha}=mask;
  const values=new Uint8Array(width*height);
  for(const p of path){
    const x=p%width+dx,y=Math.floor(p/width)+dy;
    if(x>=0&&x<width&&y>=0&&y<height)values[y*width+x]=alpha[p]!;
  }
  for(const p of path)values[p]=Math.min(255,values[p]!+255-alpha[p]!);
  const moved:number[]=[];
  for(let p=0;p<values.length;p++)if(values[p]!>=64)moved.push(p);
  return moved;
}

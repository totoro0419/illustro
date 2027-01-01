import type {Point} from './geometry';
import type {Projection} from './quadrilateral';

// A projective inverse has corner extrema only on one side of its pole.
// A free quad uses a nonlinear inverse, so bound its *forward* map instead.
// For fixed u or v each component is linear; all four corner values therefore
// enclose the entire source cell, even when part lies outside the quad.
export function quadFootprint(p:Projection,width:number,height:number){
  const {matrix:m,box}=p;
  if(p.kind==='projective')return (x:number,y:number,right:number,bottom:number,include:(p:Point)=>void)=>{
    const l=Math.max(x,p.minX),r=Math.min(right,p.maxX);
    const t=Math.max(y,p.minY),b=Math.min(bottom,p.maxY);
    if(r<l||b<t)return true;
    let sign=0;
    for(const u of [l,r])for(const v of [t,b]){
      const w=m[6]*u+m[7]*v+m[8];
      if(Math.abs(w)<1e-10||sign&&Math.sign(w)!==sign)return false;
      sign=Math.sign(w);
      include({x:box.x+(m[0]*u+m[1]*v+m[2])/w*box.width,
        y:box.y+(m[3]*u+m[4]*v+m[5])/w*box.height});
    }
    return true;
  };
  if(!(box.width>=1&&box.height>=1)||Math.max(width,height,Math.abs(box.x),Math.abs(box.y),
    Math.abs(p.minX),Math.abs(p.maxX),Math.abs(p.minY),Math.abs(p.maxY))>32768)return;
  const side=Math.max(32,Math.ceil(Math.max(width,height)/96));
  const columns=Math.ceil(width/side),rows=Math.ceil(height/side);
  const table=new Float64Array(columns*rows*4);
  for(let j=0,k=0;j<rows;j++)for(let i=0;i<columns;i++,k+=4){
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    // Expand by a source texel for the full bilinear footprint. The last
    // cell can have transparent padding beyond the edge of the document.
    for(const x of [i*side-1,Math.min(width,(i+1)*side)+1]){
      for(const y of [j*side-1,Math.min(height,(j+1)*side)+1]){
        const u=(x-box.x)/box.width,v=(y-box.y)/box.height;
        const a=m[0]+m[2]*u+m[4]*v+m[6]*u*v,d=m[1]+m[3]*u+m[5]*v+m[7]*u*v;
        l=Math.min(l,a);r=Math.max(r,a);t=Math.min(t,d);b=Math.max(b,d);
      }
    }
    // The scalar inverse stops below 1e-6 target pixels. One pixel also
    // covers floating-point error in the extrapolated corner coordinates.
    table[k]=l-1;table[k+1]=r+1;table[k+2]=t-1;table[k+3]=b+1;
  }
  return (x:number,y:number,right:number,bottom:number,include:(p:Point)=>void)=>{
    let left=columns,top=rows,end=0,base=0;
    for(let k=0;k<table.length;k+=4){
      if(table[k]!>right||table[k+1]!<x||table[k+2]!>bottom||table[k+3]!<y)continue;
      const i=(k/4)%columns,j=Math.floor(k/(4*columns));
      left=Math.min(left,i);end=Math.max(end,i+1);
      top=Math.min(top,j);base=Math.max(base,j+1);
    }
    if(left<end&&top<base){
      include({x:left*side,y:top*side});
      include({x:Math.min(end*side,width),y:Math.min(base*side,height)});
    }
    return true;
  };
}

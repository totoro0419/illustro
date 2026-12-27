import type {TransformBounds,TransformPoint,TransformQuad} from '@illustro/core';

import type {Coordinates} from './resample';

type Point=TransformPoint;
type Matrix=readonly [number,number,number,number,number,number,number,number,number];
export type Projection={
  kind:'projective'|'free';matrix:Matrix;box:TransformBounds;
  minX:number;minY:number;maxX:number;maxY:number;
};
const subtract=(a:Point,b:Point)=>({x:a.x-b.x,y:a.y-b.y});
const cross=(a:Point,b:Point)=>a.x*b.y-a.y*b.x;

export function rectCorners(box:TransformBounds):TransformQuad{
  const {x,y,width,height}=box;
  return [{x,y},{x:x+width,y},{x:x+width,y:y+height},{x,y:y+height}];
}

export function validQuadrilateral(corners:TransformQuad){
  const turns=corners.map((point,index)=>cross(
    subtract(corners[(index+1)%4]!,point),
    subtract(corners[(index+2)%4]!,corners[(index+1)%4]!)
  ));
  if(corners.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y))||
    !(turns.every(turn=>turn>.002)||turns.every(turn=>turn<-.002)))
    throw Error('角が交差したか、角同士が近すぎます。四隅を順に並べてください。');
}

function invert(matrix:Matrix):Matrix{
  const [a,b,c,d,e,f,g,h,i]=matrix;
  const inverse:Matrix=[e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d];
  const det=a*inverse[0]+b*inverse[3]+c*inverse[6];
  if(Math.abs(det)<1e-12||!Number.isFinite(det))throw Error('元に戻せない遠近変形です。');
  return inverse;
}

function matrixPoint(matrix:Matrix,x:number,y:number):Point{
  const [a,b,c,d,e,f,g,h,i]=matrix,w=g*x+h*y+i;
  if(Math.abs(w)<1e-10)return {x:Infinity,y:Infinity};
  return {x:(a*x+b*y+c)/w,y:(d*x+e*y+f)/w};
}

export function quadrilateralMapping(box:TransformBounds,corners:TransformQuad,mode:'free'|'projective'|'skew'){
  validQuadrilateral(corners);
  const [a,b,c,d]=corners;
  const ab=subtract(b,a),ad=subtract(d,a),bend=subtract(subtract(c,d),ab);
  const minX=Math.min(...corners.map(p=>p.x))-1,maxX=Math.max(...corners.map(p=>p.x))+1;
  const minY=Math.min(...corners.map(p=>p.y))-1,maxY=Math.max(...corners.map(p=>p.y))+1;
  const outside={x:-Infinity,y:-Infinity};
  const drawBox=(u:number,v:number)=>({x:box.x+u*box.width,y:box.y+v*box.height});
  const sourceBox=(x:number,y:number)=>({x:(x-box.x)/box.width,y:(y-box.y)/box.height});
  const missing=(x:number,y:number)=>x<minX||x>maxX||y<minY||y>maxY;
  if(mode!=='free'){
    const bc=subtract(b,c),dc=subtract(d,c),det=cross(bc,dc);
    const g=cross(bend,dc)/det,h=cross(bc,bend)/det;
    if([1+g,1+h,1+g+h].some(w=>w<=1e-8))throw Error('遠近変形が消失点をまたいでいます。');
    const matrix:Matrix=[ab.x+g*b.x,ad.x+h*d.x,a.x,ab.y+g*b.y,ad.y+h*d.y,a.y,g,h,1];
    const projection:Projection={kind:'projective',matrix:invert(matrix),box,minX,minY,maxX,maxY};
    const [xx,xy,tx,yx,yy,ty,wx,wy,tw]=projection.matrix;
    // CSS takes column-major coefficients. First translate and scale the
    // document-space rectangle to the same unit square used by forward().
    const cssMatrix=()=>{
      const [u,v,w,s,t,r,k,l]=matrix;
      return [u/box.width,s/box.width,0,k/box.width,
        v/box.height,t/box.height,0,l/box.height,0,0,1,0,
        w-u*box.x/box.width-v*box.y/box.height,
        r-s*box.x/box.width-t*box.y/box.height,
        0,1-k*box.x/box.width-l*box.y/box.height];
    };
    // Keep the order of the double-precision inverse, including the
    // division before scaling back into the source bounds.
    function rows(start:number,end:number,sx:number,limit=true,shared?:Coordinates){
      const xs=shared?.xx??new Float64Array(end),ys=shared?.yy??new Float64Array(end);
      // The horizontal limits are identical on every row. Compare the
      // original sample centres once, including fractional tie cases.
      let first=start,last=end;
      if(limit){
        while(first<last&&(first+.5)*sx<minX)first++;
        while(last>first&&(last-.5)*sx>maxX)last--;
        xs.fill(-Infinity,start,first);ys.fill(-Infinity,start,first);
        xs.fill(-Infinity,last,end);ys.fill(-Infinity,last,end);
      }
      const fill=(y:number)=>{
        if(limit&&(y<minY||y>maxY)){xs.fill(-Infinity,first,last);ys.fill(-Infinity,first,last);return;}
        const X=xy*y,Y=yy*y,W=wy*y;
        for(let i=first;i<last;i++){
          const x=(i+.5)*sx,w=wx*x+W+tw;
          if(Math.abs(w)<1e-10){xs[i]=ys[i]=-Infinity;continue;}
          xs[i]=box.x+(xx*x+X+tx)/w*box.width;
          ys[i]=box.y+(yx*x+Y+ty)/w*box.height;
        }
      };
      return {xx:xs,yy:ys,fill};
    }
    return {
      cssMatrix,
      forward:(x:number,y:number)=>{const p=sourceBox(x,y);return matrixPoint(matrix,p.x,p.y);},
      inverse:Object.assign((x:number,y:number,limit=true)=>{
        if(limit&&missing(x,y))return outside;
        const w=wx*x+wy*y+tw;
        if(Math.abs(w)<1e-10)return drawBox(Infinity,Infinity);
        return drawBox((xx*x+xy*y+tx)/w,(yx*x+yy*y+ty)/w);
      },{projection,rows,denominator:(x:number,y:number)=>wx*x+wy*y+tw})
    };
  }
  const projection:Projection={kind:'free',box,minX,minY,maxX,maxY,
    matrix:[a.x,a.y,ab.x,ab.y,ad.x,ad.y,bend.x,bend.y,0]};
  const draw=(u:number,v:number)=>({
    x:a.x+ab.x*u+ad.x*v+bend.x*u*v,y:a.y+ab.y*u+ad.y*v+bend.y*u*v
  });
  return {
    forward:(x:number,y:number)=>{const p=sourceBox(x,y);return draw(p.x,p.y);},
    inverse:Object.assign((x:number,y:number,limit=true)=>{
      if(limit&&missing(x,y))return outside;
      let u=.5,v=.5;
      for(let iteration=0;iteration<14;iteration++){
        const ex=a.x+ab.x*u+ad.x*v+bend.x*u*v-x,ey=a.y+ab.y*u+ad.y*v+bend.y*u*v-y;
        if(Math.abs(ex)+Math.abs(ey)<1e-6)return drawBox(u,v);
        const ux=ab.x+bend.x*v,uy=ab.y+bend.y*v,vx=ad.x+bend.x*u,vy=ad.y+bend.y*u;
        const det=ux*vy-uy*vx;
        if(Math.abs(det)<1e-10)return outside;
        u-=(ex*vy-ey*vx)/det;v-=(ux*ey-uy*ex)/det;
      }
      return outside;
    },{projection})
  };
}

export function alphaBounds(pixels:Uint8Array,width:number,height:number):TransformBounds|null{
  let left=width,top=height,right=0,bottom=0;
  // Only the first and last covered pixel of a row can expand the bounds.
  for(let y=0;y<height;y++){
    const row=y*width*4+3;
    let x=0;
    while(x<width&&!pixels[row+x*4])x++;
    if(x===width)continue;
    left=Math.min(left,x);top=Math.min(top,y);bottom=y+1;
    let end=width;
    while(end>right&&end>x+1&&!pixels[row+(end-1)*4])end--;
    right=Math.max(right,end);
    if(left===0&&right===width){
      // When both side edges are known, search upwards for the bottom.
      for(let i=pixels.length-1;i>=(y+1)*width*4;i-=4)if(pixels[i]){
        bottom=Math.floor(i/(width*4))+1;break;
      }
      break;
    }
  }
  return right&&bottom?{x:left,y:top,width:right-left,height:bottom-top}:null;
}

export function cornersTowardVanishingPoint(corners:TransformQuad,point:Point):TransformQuad{
  const [topLeft,topRight,bottomRight,bottomLeft]=corners;
  const upperMiddle={x:(topLeft.x+topRight.x)/2,y:(topLeft.y+topRight.y)/2};
  const lowerMiddle={x:(bottomLeft.x+bottomRight.x)/2,y:(bottomLeft.y+bottomRight.y)/2};
  const vertical=subtract(upperMiddle,lowerMiddle),direction=subtract(point,lowerMiddle);
  const along=(direction.x*vertical.x+direction.y*vertical.y)/(direction.x**2+direction.y**2);
  if(!Number.isFinite(along)||along<=0||along>=.99)throw Error('消失点は、絞りたい上辺より奥に置いてください。');
  const toward=(corner:Point)=>({x:corner.x+(point.x-corner.x)*along,y:corner.y+(point.y-corner.y)*along});
  return [toward(bottomLeft),toward(bottomRight),bottomRight,bottomLeft];
}

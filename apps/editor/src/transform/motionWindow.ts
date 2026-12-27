import {triangles} from './mesh';
import type {Transform} from './geometry';
import type {MotionView} from './motionMesh';

// Keep the original camera and screen-pixel grid. A negative GL viewport
// offset can trim transparent margins without resampling the mesh.
export function motionWindow(view:MotionView,pose:Transform,previous?:MotionView){
  if(!pose.mesh||pose.mode!=='mesh-grid'&&pose.mode!=='cage')return view;
  const {left,top,w,d,rw,rh}=view;
  let x0=rw,y0=rh,x1=0,y1=0;
  for(const p of pose.mesh.controls.points){
    const x=(p.x-left)*rw/w,y=(p.y-top)*rh/d;
    x0=Math.min(x0,x);x1=Math.max(x1,x);
    y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  x0=Math.max(0,Math.floor(x0)-2);y0=Math.max(0,Math.floor(y0)-2);
  x1=Math.min(rw,Math.ceil(x1)+2);y1=Math.min(rh,Math.ceil(y1)+2);
  if(!(x0<x1&&y0<y1))return view;
  if(previous&&left===previous.left&&top===previous.top&&w===previous.w&&d===previous.d&&rw===previous.rw&&rh===previous.rh){
    const old=previous.crop;
    if(!old)return previous;
    // A border drag should not resize the buffer for every single pixel.
    const x2=old.x+old.width,y2=old.y+old.height;
    if(x0>=old.x&&y0>=old.y&&x1<=x2&&y1<=y2)return previous;
    x0=x0<old.x?Math.max(0,x0-32):old.x;
    y0=y0<old.y?Math.max(0,y0-32):old.y;
    x1=x1>x2?Math.min(rw,x1+32):x2;
    y1=y1>y2?Math.min(rh,y1+32):y2;
  }
  // Derivatives used for mip choice are evaluated in 2x2 fragment quads.
  // Preserve their alignment with the uncropped drawing buffer.
  x0-=x0%2;y1+=(rh-y1)%2;
  if((x1-x0)*(y1-y0)>.9*rw*rh)return view;
  return {...view,crop:{x:x0,y:y0,width:x1-x0,height:y1-y0}};
}

// Bound the maximum screen stretch of every source triangle. Below half
// a pixel, a bilinear mip sampler never needs level zero. Leave a margin.
export function minifiedMesh(view:MotionView|undefined,pose:Transform){
  if(view&&pose.mode==='affine')return useHalfPlane(pose,Math.max(view.rw/view.w,view.rh/view.d));
  if(!view||pose.interpolation==='nearest'||!pose.mesh||
     (pose.mode!=='mesh-grid'&&pose.mode!=='cage'))return false;
  const {w,d,rw,rh}=view,limit=.43**2;
  let faces:ReturnType<typeof triangles>;
  try{faces=triangles(pose.mesh.bounds,pose.mesh.controls);}catch{return false;}
  if(!faces.length)return false;
  for(const {source:[a,b,c],target:[A,B,C]} of faces){
    const u=b.x-a.x,v=b.y-a.y,p=c.x-a.x,q=c.y-a.y;
    const det=u*q-v*p;
    if(!Number.isFinite(det)||Math.abs(det)<1e-5)return false;
    const sx=rw/(w*det),sy=rh/(d*det);
    const xx=((B.x-A.x)*q-(C.x-A.x)*v)*sx,xy=((C.x-A.x)*u-(B.x-A.x)*p)*sx;
    const yx=((B.y-A.y)*q-(C.y-A.y)*v)*sy,yy=((C.y-A.y)*u-(B.y-A.y)*p)*sy;
    const x=limit-xx*xx-yx*yx,y=limit-xy*xy-yy*yy;
    if(!(x>0&&y>0&&x*y>(xx*xy+yx*yy)**2))return false;
  }
  return true;
}

// A true 2x2 box mip for the moving layer. It may replace the full
// texture only when even the most stretched direction is minified by
// more than 2:1. Keep the exact source for zoom, nearest and commit.
export function useHalfPlane(t:Transform,zoom:number){
  if(t.mode!=='affine'||t.interpolation==='nearest'||!(zoom>0))return false;
  // Rotation preserves singular values. Test positive definiteness of
  // limit^2 * I - transpose(A) * A, including shear and reflections.
  const {sx,sy,shear}=t,limit=(.43/zoom)**2,x=limit-sx*sx,y=limit-sy*sy-shear*shear;
  return x>0&&y>0&&x*y>(sx*shear)**2;
}

export function boxMip(input:Uint8ClampedArray,stride:number,x:number,y:number,w:number,h:number){
  if((w|h)&1||input.byteOffset%4)return;
  const src=new Uint32Array(input.buffer,input.byteOffset,input.length>>>2);
  const out=new Uint32Array((w*h)>>>2);
  if(new Uint8Array(Uint32Array.of(1).buffer)[0]!==1)return;
  const lo=0x00ff00ff,round=0x00020002;
  let k=0;
  for(let j=0;j<h;j+=2){
    let q=(y+j)*stride+x;
    for(let i=0;i<w;i+=2,q+=2){
      const a=src[q]!,b=src[q+1]!,c=src[q+stride]!,d=src[q+stride+1]!;
      if(a===b&&a===c&&a===d){out[k++]=a;continue;}
      if(((a&b&c&d)>>>24)===255){
        // Two non-overlapping pairs of channels at once, no cross carry.
        const rb=(a&lo)+(b&lo)+(c&lo)+(d&lo)+round;
        const ga=((a>>>8)&lo)+((b>>>8)&lo)+((c>>>8)&lo)+((d>>>8)&lo)+round;
        out[k++]=((rb>>>2)&lo)|(((ga>>>2)&lo)<<8);
      }else{
        // Transparent pixels must never tint their neighbours.
        const A=a>>>24,B=b>>>24,C=c>>>24,D=d>>>24,sum=A+B+C+D;
        if(!sum){out[k++]=0;continue;}
        let word=((sum+2)>>>2)<<24;
        for(let shift=0;shift<24;shift+=8){
          const v=((a>>>shift)&255)*A+((b>>>shift)&255)*B+((c>>>shift)&255)*C+((d>>>shift)&255)*D;
          word|=Math.round(v/sum)<<shift;
        }
        out[k++]=word;
      }
    }
  }
  return new Uint8ClampedArray(out.buffer);
}

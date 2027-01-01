import {triangles} from './mesh';
import {quadrilateralMapping} from './quadrilateral';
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

// A mipmapped mesh never looks at level zero when every source direction
// maps to less than half a screen pixel. Bound the largest singular value
// of each triangle's source -> framebuffer matrix. Keep a safety margin
// for derivative precision, the device scale and trilinear transitions.
export function minifiedMesh(view:MotionView|undefined,pose:Transform){
  if(!view||pose.interpolation==='nearest')return false;
  const zoom=Math.max(view.rw/view.w,view.rh/view.d);
  if(pose.mode==='affine')return useHalfPlane(pose,zoom);
  if(pose.quadrilateral&&['free','projective','skew'].includes(pose.mode)){
    const {bounds,corners}=pose.quadrilateral;
    if(pose.mode!=='free'){
      try{
        const matrix=quadrilateralMapping(bounds,corners,'projective').cssMatrix!();
        return projectiveMip(matrix,{x:bounds.x,y:bounds.y,w:bounds.width,h:bounds.height},zoom);
      }catch{return false;}
    }
    // In a bilinear warp each Jacobian column varies linearly between
    // opposite edges. The operator norm is convex, so all four extreme
    // pairs bound every intermediate stretch, including diagonal shear.
    const [a,b,c,d]=corners;
    for(const [u,v] of [[a,b],[d,c]] as const)for(const [p,q] of [[a,d],[b,c]] as const){
      if(!fits((v.x-u.x)/bounds.width,(v.y-u.y)/bounds.width,
        (q.x-p.x)/bounds.height,(q.y-p.y)/bounds.height,(.43/zoom)**2))return false;
    }
    return true;
  }
  if(!pose.mesh||(pose.mode!=='mesh-grid'&&pose.mode!=='cage'))return false;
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

// A filtered mip may stand in for full pixels only while *every* source
// direction projects to less than one texel. Test the spectral norm via
// positive definiteness of limit^2 I - transpose(J) J. A separate check
// of each axis would undersample a sheared or strongly oblique image.
function fits(a:number,b:number,c:number,d:number,limit:number){
  const x=limit-a*a-b*b,y=limit-c*c-d*d;
  return x>0&&y>0&&x*y>(a*c+b*d)**2;
}
export function useHalfPlane(t:Transform,zoom:number){
  return t.mode==='affine'&&t.interpolation!=='nearest'&&zoom>0&&
    fits(t.sx,0,t.shear,t.sy,(.43/zoom)**2);
}

export type SourceBox={x:number;y:number;w:number;h:number};

// A homography's Jacobian has an affine numerator and a shared squared
// linear denominator. The matrix norm is convex. Its maximum over the
// source rectangle is bounded by the largest corner numerator divided
// by the minimum denominator squared. Never cross a vanishing line.
export function projectiveMip(m:readonly number[],r:SourceBox,zoom:number){
  if(!(zoom>0))return false;
  const a=m[0]!,b=m[1]!,c=m[4]!,d=m[5]!,e=m[12]!,f=m[13]!,p=m[3]!,q=m[7]!,o=m[15]!;
  const den=o+p*r.x+q*r.y+Math.min(0,p*r.w)+Math.min(0,q*r.h);
  if(!(den>1e-8))return false;
  const limit=(.43*den*den/zoom)**2;
  for(let i=0;i<4;i++){
    const x=r.x+(i&1?r.w:0),y=r.y+(i&2?r.h:0);
    const n=a*x+c*y+e,v=b*x+d*y+f,z=p*x+q*y+o;
    if(!fits(a*z-p*n,b*z-p*v,c*z-q*n,d*z-q*v,limit))return false;
  }
  return true;
}

// Position a clipped source bitmap in document space, then apply the
// original projective mapping. Preserve the homogeneous coordinate.
export function mapMip(matrix:readonly number[],r:SourceBox,step:number){
  const out=matrix.slice();
  for(const i of [0,1,3]){
    out[12+i]=matrix[12+i]!+r.x*matrix[i]!+r.y*matrix[4+i]!;
    out[i]=matrix[i]!*step;
    out[4+i]=matrix[4+i]!*step;
  }
  return out;
}

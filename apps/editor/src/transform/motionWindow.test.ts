import {expect,it} from 'vitest';
import {initialTransform,type Transform} from './geometry';
import {gridMesh,cageMesh} from './mesh';
import {minifiedMesh,motionWindow,useHalfPlane,projectiveMip,mapMip} from './motionWindow';

const bounds={x:137,y:73,width:392,height:276};
const view={left:13,top:7,w:735,d:503,rw:991,rh:705};
const grid=gridMesh(bounds,7,7);
const pose:Transform={...initialTransform,mode:'mesh-grid',mesh:{bounds,controls:grid}};

it('keeps the GL pixel grid and the 2x2 derivative groups aligned on odd-sized views',()=>{
  for(const t of [pose,{...pose,mode:'cage' as const,mesh:{bounds,controls:cageMesh(bounds)}}]){
    const {crop}=motionWindow(view,t);
    expect(crop).toBeDefined();
    const {x,y,width,height}=crop!;
    expect(x%2).toBe(0);
    expect((view.rh-y-height)%2).toBe(0);
    expect(width*height).toBeLessThan(view.rw*view.rh/2);
    for(const p of t.mesh!.controls.points){
      const col=(p.x-view.left)*view.rw/view.w,row=(p.y-view.top)*view.rh/view.d;
      expect(col).toBeGreaterThanOrEqual(x+2);expect(col).toBeLessThanOrEqual(x+width-2);
      expect(row).toBeGreaterThanOrEqual(y+2);expect(row).toBeLessThanOrEqual(y+height-2);
    }
  }
});

it('reuses the installed extent between edits and clears it for a new camera or mode',()=>{
  const start=motionWindow(view,pose);
  const drag=(i:number,dx:number)=>({...pose,mesh:{bounds,controls:{...grid,
    points:grid.points.map((p,j)=>i===j?{...p,x:p.x+dx}:p)}}});
  expect(motionWindow(view,drag(24,10),start)).toBe(start);
  const expanded=motionWindow(view,drag(0,-10),start);
  expect(expanded.crop!.x).toBeLessThan(start.crop!.x);
  expect(motionWindow(view,drag(0,-14),expanded)).toBe(expanded);
  const next={...view,left:215,top:100,w:220,d:200};
  expect(motionWindow(next,pose,expanded)).toBe(next);
  expect(motionWindow(view,{...pose,mode:'liquify'},expanded)).toBe(view);
});

it('allows dropping only the unused mip for minified mesh and cage faces',()=>{
  const small={...view,rw:210,rh:144};
  expect(minifiedMesh(small,pose)).toBe(true);
  expect(minifiedMesh(small,{...pose,mode:'cage',mesh:{bounds,controls:cageMesh(bounds)}})).toBe(true);
  expect(minifiedMesh(view,pose)).toBe(false);
  expect(minifiedMesh(small,{...pose,interpolation:'nearest'})).toBe(false);
  expect(minifiedMesh(small,{...pose,mode:'free'})).toBe(false);
  // The off-diagonal stretch is invisible to a check of the axes alone.
  const shear={...grid,points:grid.points.map(p=>({...p,x:p.x+p.y}))};
  expect(minifiedMesh(small,{...pose,mesh:{bounds,controls:shear}})).toBe(false);
  const fold={...grid,points:grid.points.map((p,i)=>i===8?{...p,x:-200}:p)};
  expect(minifiedMesh(small,{...pose,mesh:{bounds,controls:fold}})).toBe(false);
});

it('chooses native affine pixels on zoom, a strongly stretched axis, and nearest',()=>{
  const t={...initialTransform,mode:'affine' as const,sx:-1,sy:2,shear:0,interpolation:'bilinear' as const};
  expect(useHalfPlane(t,.2)).toBe(true);
  expect(useHalfPlane(t,.23)).toBe(false);
  expect(useHalfPlane({...t,shear:1.7},.2)).toBe(false);
  expect(useHalfPlane({...t,interpolation:'nearest'},.2)).toBe(false);
});

it('keeps projective pixels at a vanishing line or an enlarged edge',()=>{
  const box={x:30,y:126,w:2600,h:2140};
  const m=[1,0,0,.000007,0,1,0,-.000014,0,0,1,0,25,70,0,1];
  expect(projectiveMip(m,box,.21)).toBe(true);
  expect(projectiveMip(m,box,.6)).toBe(false);
  const pole=m.slice();pole[7]=-.00049;
  expect(projectiveMip(pole,box,.03)).toBe(false);
  const folded=m.slice();folded[4]=1.8;
  expect(projectiveMip(folded,box,.22)).toBe(false);
  function at(a:number[],x:number,y:number){
    const w=a[3]!*x+a[7]!*y+a[15]!;
    return [(a[0]!*x+a[4]!*y+a[12]!)/w,(a[1]!*x+a[5]!*y+a[13]!)/w];
  }
  for(const step of [2,4]){
    const adjusted=mapMip(m,box,step);
    for(const [x,y] of [[0,0],[172.5,23.75],[box.w/step,box.h/step]] as const){
      const a=at(m,box.x+step*x,box.y+step*y),b=at(adjusted,x,y);
      expect(a[0]).toBeCloseTo(b[0]!,9);expect(a[1]).toBeCloseTo(b[1]!,9);
    }
  }
});

it('bounds free and perspective stretches at every corner before using a filtered plane',()=>{
  const small={...view,rw:210,rh:144};
  const {x,y,width:w,height:h}=bounds;
  const a={x,y},b={x:x+w,y},c={x:x+w,y:y+h},d={x,y:y+h};
  for(const mode of ['free','skew','projective'] as const){
    const t:Transform={...pose,mode,quadrilateral:{bounds,corners:[a,b,c,d]}};
    expect(minifiedMesh(small,t)).toBe(true);
    expect(minifiedMesh(view,t)).toBe(false);
    expect(minifiedMesh(small,{...t,interpolation:'nearest'})).toBe(false);
    const stretch={...c,x:c.x+w};
    expect(minifiedMesh(small,{...t,quadrilateral:{bounds,corners:[a,b,stretch,d]}})).toBe(false);
    const shear={...c,x:c.x+h},lower={...d,x:d.x+h};
    expect(minifiedMesh(small,{...t,quadrilateral:{bounds,corners:[a,b,shear,lower]}})).toBe(false);
  }
});

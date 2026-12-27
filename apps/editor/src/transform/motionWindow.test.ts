import {expect,it} from 'vitest';
import {initialTransform,type Transform} from './geometry';
import {gridMesh,cageMesh} from './mesh';
import {boxMip,useHalfPlane,minifiedMesh,motionWindow} from './motionWindow';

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

it('only drops level zero when all faces remain minified in both screen directions',()=>{
  const small={...view,rw:210,rh:144};
  expect(minifiedMesh(small,pose)).toBe(true);
  expect(minifiedMesh(small,{...pose,mode:'cage',mesh:{bounds,controls:cageMesh(bounds)}})).toBe(true);
  expect(minifiedMesh(view,pose)).toBe(false);
  expect(minifiedMesh(small,{...pose,interpolation:'nearest'})).toBe(false);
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
it('averages cropped 2x2 texels in premultiplied colour, never leaking hidden RGB',()=>{
  const row=[0,0,0,0, 255,100,90,255, 0,0,0,255, 255,0,255,0, 12,33,85,100];
  const bytes=new Uint8ClampedArray([...row,...row]);
  expect(Array.from(boxMip(bytes,5,1,0,4,2)!)).toEqual([128,50,45,255,12,33,85,50]);
  expect(boxMip(bytes,5,0,0,5,2)).toBeUndefined();
});

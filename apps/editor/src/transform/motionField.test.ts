import {expect,it} from 'vitest';
import type {LiquifyStroke} from '@illustro/core';
import {bucketSize,liquifyMapping} from './liquify';
import {motionField} from './motionField';

// Decode the two-texel records in shader order independently of the CPU map.
function sample(grid:NonNullable<ReturnType<ReturnType<typeof motionField>>>,x:number,y:number){
  const a=grid.values;
  const list=(x:number,y:number,guard:boolean,visit:(mode:number,u:number,v:number,w:number,dx:number,dy:number)=>void)=>{
    const col=Math.floor(x/bucketSize)-grid.x,row=Math.floor(y/bucketSize)-grid.y;
    if(col<0||row<0||col>=grid.w||row>=grid.h)return;
    const entry=(row*grid.w+col)*4+(guard?2:0);
    for(let i=a[entry]!*4,j=0;j<a[entry+1]!;i+=8,j++){
      const u=x-a[i]!,v=y-a[i+1]!,w=Math.max(0,1-(u*u+v*v)*a[i+2]!)**2*a[i+3]!;
      visit(a[i+6]!,u,v,w,a[i+4]!,a[i+5]!);
    }
  };
  const coverage=(x:number,y:number)=>{
    let guard=0;
    list(x,y,true,(mode,_u,_v,w)=>{guard=mode===5?Math.max(guard,w):guard*(1-w);});
    return guard;
  };
  const guard=coverage(x,y);
  let du=0,dv=0;
  if(guard<.999)list(x,y,false,(mode,u,v,w,dx,dy)=>{
    if(mode===0){du*=1-w;dv*=1-w;}
    else if(mode===1){du-=dx*w;dv-=dy*w;}
    else if(mode===2){du-=v*w*.18;dv+=u*w*.18;}
    else{const k=w*(mode===3?-.18:.18);du+=u*k;dv+=v*k;}
  });
  const scale=1-Math.max(guard,coverage(x+du,y+dv));
  return {x:x+du*scale,y:y+dv*scale,guard};
}

it('keeps liquify and protection order on both sides of bucket and texture row boundaries',()=>{
  const modes:LiquifyStroke['mode'][]=['push','protect','twist','unprotect','expand','pinch','restore','push'];
  const strokes=modes.map((mode,i)=>({mode,radius:135-i,strength:.81,
    points:[{x:75-i,y:111,pressure:.8},{x:95+i,y:89,pressure:1}]}));
  const pack=motionField(),grid=pack(strokes)!,reference=liquifyMapping(strokes);
  expect(grid.rows).toBeGreaterThan(1);
  for(const x of [-5,0,32,79,95.9,96,96.1,113,156,210,327])for(let y=-1;y<200;y+=7){
    const expected=reference.inverse(x,y),actual=sample(grid,x,y);
    expect(actual.x).toBeCloseTo(expected.x,4);expect(actual.y).toBeCloseTo(expected.y,4);
    expect(actual.guard).toBeCloseTo(reference.coverage(x,y),5);
  }
  expect(sample(pack([])!,3,5)).toEqual({x:3,y:5,guard:0});
  expect(pack(Array(65).fill(strokes[0]))).toBeUndefined();
  expect(pack([{...strokes[0]!,points:[{x:1,y:1,pressure:1},{x:1e8,y:1e8,pressure:1}]}])).toBeUndefined();
});

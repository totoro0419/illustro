import {expect,it,vi} from 'vitest';
import {initialTransform,inverseTransform,transformRaster,type Transform} from './geometry';
import {liquifyMapping} from './liquify';
import {gridMesh} from './mesh';
import {planTransformTiles,prepareTransformHelpers} from './parallelAffine';
import {renderPartition} from './resample';

it('preserves every byte through odd-sized strips, projected crops and the original-plane tile',()=>{
  const width=259,height=143,bounds={x:0,y:0,width,height};
  const source=Uint8Array.from({length:width*height*4},(_,i)=>
    i%4===3?(i%11===0?0:i%7===0?255:i*79):i*151+(i>>5));
  // An unaligned source selects the scalar reference in transformRaster.
  const reference=new Uint8Array(source.length+1).subarray(1);reference.set(source);
  const base={...initialTransform,cx:width/2,cy:height/2},grid=gridMesh(bounds,7,7);
  const controls={...grid,points:grid.points.map((p,i)=>({...p,x:p.x+Math.sin(i)*width/54,y:p.y+Math.cos(i)*height/49}))};
  const poses:Transform[]=[
    {...base,angle:17},{...base,sx:-1,sy:-1,dx:2,dy:-4},{...base,sx:-1,sy:1,dy:3.5},{...base,dx:3.125,dy:-5.75},
    {...base,sx:1.567,sy:-1.04531},{...base,mode:'mesh-grid',mesh:{bounds,controls}},
    {...base,mode:'projective',quadrilateral:{bounds,corners:[
      {x:30,y:0},{x:234,y:2},{x:width,y:137},{x:0,y:height}]}}
  ];
  for(const pose of poses){
    const expected=transformRaster(reference,width,height,pose),inverse=inverseTransform(pose,width,height);
    const {first,jobs}=planTransformTiles(width,height,pose,false,pose.mode==='affine'&&!pose.angle)!;
    expect(jobs.reduce((sum,j)=>sum+j.crop.w*j.crop.h,0)).toBeLessThanOrEqual(width*height*1.5);
    const output=new Uint8ClampedArray(source.length);
    for(const job of [first,...jobs]){
      const {tile}=job,local=job===first;
      const crop=local?{x:0,y:0,w:width,h:height}:job.crop;
      const input=local?source:new Uint8Array(crop.w*crop.h*4);
      if(!local){
        const left=Math.max(0,crop.x),right=Math.min(width,crop.x+crop.w);
        for(let y=Math.max(0,crop.y);y<Math.min(height,crop.y+crop.h);y++)
          input.set(source.subarray((y*width+left)*4,(y*width+right)*4),((y-crop.y)*crop.w+left-crop.x)*4);
      }
      const data=renderPartition(input,width,height,pose,inverse,tile,local?undefined:crop,local?output:undefined);
      if(!local)for(let y=0;y<tile.h;y++)output.set(data.subarray(y*tile.w*4,(y+1)*tile.w*4),((y+tile.y)*width+tile.x)*4);
    }
    expect(output.findIndex((v,i)=>v!==expected[i])).toBe(-1);
  }
});

it('keeps protected liquify dabs in order when revisiting a row across a bucket edge',()=>{
  const modes=['push','twist','restore','protect','unprotect'] as const;
  const field=liquifyMapping(modes.map((mode,k)=>({mode,radius:21+k*.25,strength:.7,
    points:[{x:79.5+k,y:91,pressure:.8},{x:94+k,y:99.5,pressure:.63}]})));
  const points=[
    [95.5,98.5,94.87392954918383,98.17001277554547],
    [96.5,98.5,95.89146357554084,98.18921335910642],
    [80,90,80.03343923724903,89.98328038137548],
    [96.5,130,96.5,130],[96.5,98.5,95.89146357554084,98.18921335910642]
  ] as const;
  for(const [x,y,sx,sy] of points){
    const p=field.inverse(x,y);
    expect(p.x).toBeCloseTo(sx,11);expect(p.y).toBeCloseTo(sy,11);
  }
});

it('loads at most three helpers for a dense request and releases them even if it is abandoned',()=>{
  const started=vi.fn(),stopped=vi.fn();
  vi.useFakeTimers();
  vi.stubGlobal('navigator',{hardwareConcurrency:4,deviceMemory:4});
  vi.stubGlobal('Worker',class{
    constructor(){started();}
    terminate(){stopped();}
  });
  try{
    const prepare=(p:Partial<Transform>)=>prepareTransformHelpers(3000,3000,{...initialTransform,...p});
    prepare({dx:45});prepare({mode:'liquify'});prepare({angle:90});
    expect(started).not.toHaveBeenCalled();
    prepare({angle:7});prepare({dx:7.5});
    expect(started).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1600);
    expect(stopped).toHaveBeenCalledTimes(3);
    prepareTransformHelpers(3000,3000,initialTransform,true);
    prepareTransformHelpers(3000,3000,initialTransform,true);
    vi.advanceTimersByTime(2000);
    expect(started).toHaveBeenCalledTimes(6);
    expect(stopped).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(2600);
    expect(stopped).toHaveBeenCalledTimes(6);
    vi.stubGlobal('Worker',class{constructor(){throw Error('not supported');}});
    expect(()=>prepare({angle:5})).not.toThrow();
  }finally{
    vi.runOnlyPendingTimers();vi.useRealTimers();vi.unstubAllGlobals();
  }
});

it('transfers only intersecting parts of a displaced centre cell in the default mesh',()=>{
  const bounds={x:200,y:250,width:2600,height:2500},grid=gridMesh(bounds);
  const controls={...grid,points:grid.points.map((p,i)=>i===4?{...p,x:p.x+390,y:p.y+240}:p)};
  const pose:Transform={...initialTransform,mode:'mesh-grid',mesh:{bounds,controls}};
  const {jobs}=planTransformTiles(3000,3000,pose,true)!;
  expect(jobs).toHaveLength(3);
  expect(jobs.reduce((sum,j)=>sum+j.crop.w*j.crop.h*4,0)).toBeLessThan(24_000_000);
});

it('covers extrapolated texels of free quadrilaterals when distributing large images',()=>{
  const width=2173,height=2005;
  const quadrilateral={
    bounds:{x:132,y:96,width:1941,height:1800},
    corners:[{x:242,y:-40},{x:2166,y:168},{x:1932,y:2020},{x:-122,y:1803}] as const
  };
  const pose:Transform={...initialTransform,mode:'free',quadrilateral};
  const plan=planTransformTiles(width,height,pose,true)!;
  expect(plan.jobs).toHaveLength(3);
  for(const {tile,crop} of plan.jobs)for(let y=tile.y;y<tile.y+tile.h;y+=7)for(let x=tile.x;x<tile.x+tile.w;x+=7){
    const q=plan.inverse(x+.5,y+.5);
    if(q.x<=-.5||q.y<=-.5||q.x>=width+.5||q.y>=height+.5)continue;
    const u=Math.floor(q.x-.5),v=Math.floor(q.y-.5);
    if(u<crop.x||v<crop.y||u+1>=crop.x+crop.w||v+1>=crop.y+crop.h)
      throw Error('escaped crop at '+x+', '+y);
  }
});

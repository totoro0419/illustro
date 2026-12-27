import {expect,it,vi} from 'vitest';
import {blockWarp} from './blockWarp';
import {initialTransform,inverseTransform,transformRaster,type Transform} from './geometry';
import {cageMesh,gridMesh} from './mesh';
import {renderBlocks} from './resample';

it('writes the same bytes as scalar sampling at mesh ties, frame edges and transparent texels',()=>{
  const width=519,height=513,bounds={x:0,y:0,width,height};
  const pixels=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;
    pixels[i]=x>>4;pixels[i+1]=y>>5;pixels[i+2]=(x+y)>>7;
    pixels[i+3]=x<221?255:x>360?0:(x+y)*31;
  }
  const unaligned=new Uint8Array(pixels.length+1).subarray(1);unaligned.set(pixels);
  const grid=gridMesh(bounds,7,7),cage=cageMesh(bounds);
  const quadrilateral={bounds,corners:[{x:-19,y:33},{x:498,y:-6.7},{x:525.5,y:480},{x:33,y:537.1}] as const};
  const poses:Transform[]=[
    {...initialTransform,mode:'free',quadrilateral},
    {...initialTransform,mode:'projective',quadrilateral},
    {...initialTransform,mode:'mesh-grid',mesh:{bounds,controls:gridMesh(bounds)}},
    {...initialTransform,mode:'mesh-grid',mesh:{bounds,controls:{...grid,
      points:grid.points.map((p,i)=>({...p,x:p.x+Math.sin(i)*17-.5,y:p.y+Math.cos(i)*21+.5}))}}},
    {...initialTransform,mode:'cage',mesh:{bounds,controls:{...cage,
      points:cage.points.map((p,i)=>({...p,x:p.x-37.5+(i%2)*15,y:p.y+12.5}))}}},
    {...initialTransform,angle:7.25,cx:260,cy:245,sx:-1,dx:.125,shear:.12}
  ];
  for(const pose of poses){
    const full={x:0,y:0,w:width,h:height},inverse=inverseTransform(pose,width,height);
    const first=blockWarp(pixels,width,height,pose,inverse,full)?.(0,0,256,256);
    expect(first,pose.mode).toBeInstanceOf(Uint8Array);
    const blocks=renderBlocks(pixels,width,height,pose,inverse,full);
    expect(first!.buffer).not.toBe(blocks[0]!.buffer);
    const expected=transformRaster(unaligned,width,height,pose);
    blocks.forEach((bytes,index)=>{
      const x0=index%3*256,y0=Math.floor(index/3)*256;
      for(let i=0;i<bytes.length;i++){
        const x=x0*4+i%1024,y=y0+(i>>10);
        if(bytes[i]!== (x<width*4&&y<height?expected[y*width*4+x]:0))
          throw Error(pose.mode+' at byte '+x+', row '+y);
      }
    });
  }
});

it('declines oversized footprints and falls back without WebAssembly support',async()=>{
  const tile={x:0,y:0,w:256,h:256},pixels=new Uint8Array(256*256*4).fill(211);
  const t={...initialTransform,angle:13,cx:130,cy:119,sx:.32,sy:.28};
  expect(blockWarp(pixels,256,256,t,inverseTransform(t,256,256),tile)?.(0,0,256,256)).toBeUndefined();
  vi.resetModules();
  const isolated=await import('./blockWarp');
  vi.stubGlobal('WebAssembly',undefined);
  try{
    const pose={...t,sx:1,sy:1};
    expect(isolated.blockWarp(pixels,256,256,pose,inverseTransform(pose,256,256),tile)).toBeUndefined();
  }finally{vi.unstubAllGlobals();vi.resetModules();}
});

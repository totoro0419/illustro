import {expect,it,vi} from 'vitest';
import {blockWarp} from './blockWarp';
import {initialTransform,inverseTransform,transformRaster,type Transform} from './geometry';
import {cageMesh,gridMesh} from './mesh';
import {renderBlocks} from './resample';
import {parallelAffine} from './parallelAffine';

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
      points:grid.points.map((p,i)=>i===24?{...p,x:p.x+33.5,y:p.y-18.5}:p)}}},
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

it('uses exact commit blocks without nested workers and keeps the original preview path',async()=>{
  const width=1027,height=993,bounds={x:0,y:0,width,height},grid=gridMesh(bounds,7,7);
  const pixels=new Uint8Array(width*height*4);
  const pose:Transform={...initialTransform,mode:'mesh-grid',mesh:{bounds,controls:{...grid,
    points:grid.points.map((p,i)=>i===24?{...p,x:p.x-45.5,y:p.y+53.125}:p)}}};
  for(let i=0;i<width*height;i++){
    pixels[i*4]=i*19;pixels[i*4+1]=i*37;pixels[i*4+2]=i>>3;
    // A barely visible centre and a transparent neighbour with hidden
    // colour must not be treated as equivalent on a stationary triangle.
    pixels[i*4+3]=i%5===0?0:i%11===0?1:255;
  }
  async function check(t:Transform){
    const expected=transformRaster(pixels,width,height,t);
    const result=await parallelAffine(pixels,width,height,t,true,true);
    if(!result||!('blocks' in result))throw Error('expected direct blocks');
    const columns=Math.ceil(width/256);
    for(const [i,block] of result.blocks.entries()){
      const x=(i%columns)*256,y=Math.floor(i/columns)*256;
      const w=Math.min(256,width-x),h=Math.min(256,height-y);
      if(!block)throw Error('unexpected blank block');
      for(let j=0;j<h;j++)for(let k=0;k<4*w;k++)
        if(block[j*1024+k]!==expected[((y+j)*width+x)*4+k])throw Error('block mismatch '+i+' row '+j+' byte '+k);
    }
  }
  vi.stubGlobal('Worker',undefined);
  try{
    await check(pose);
    expect(await parallelAffine(pixels,width,height,pose,true,false)).toBeNull();
    for(let i=0;i<pixels.length;i+=4){
      const p=i>>2,g=(p%width+Math.floor(p/width))>>4;
      pixels[i]=g;pixels[i+1]=g+11;pixels[i+2]=233-g;pixels[i+3]=255;
    }
    await check({...initialTransform,angle:13.2,cx:width/2,cy:height/2});
  }finally{vi.unstubAllGlobals();}
});

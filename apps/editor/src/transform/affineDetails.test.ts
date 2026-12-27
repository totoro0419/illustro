import {expect,it} from 'vitest';
import {transformCenters,moveSelection} from './affineDetails';
import {initialTransform,transformRaster} from './geometry';

it('preserves center coverage, soft edges and the general rotation sampler',()=>{
  const width=67,height=48;
  const mask={width,height,alpha:Uint8Array.from({length:width*height},(_,i)=>i*103%256)};
  const pixels=Uint8Array.from({length:width*height*4},(_,i)=>i*79%256);
  const path=Uint32Array.from(Array.from(mask.alpha.keys()).filter(i=>i%13===1||i%97===0));
  const binary=new Uint8Array(pixels.length);
  for(const p of path)binary[4*p+3]=255;
  for(const interpolation of ['nearest','bilinear'] as const)for(const angle of [0,30,90,-131.5]){
    const t={...initialTransform,angle,interpolation,cx:32,cy:22.5,dx:-1.5,dy:7,sx:-.7,sy:1.2,shear:.1};
    const general={...t,mode:'perspective' as const,perspective:0};
    for(const selection of [mask,null]){
      const reference=transformRaster(binary,width,height,general,selection);
      const expected=Array.from(mask.alpha.keys()).filter(p=>reference[p*4+3]!>=64);
      expect([...transformCenters(path,selection,width,height,t)]).toEqual(expected);
    }
    const result=transformRaster(pixels,width,height,t,mask);
    const ref=transformRaster(pixels,width,height,general,mask);
    expect(result.every((x,i)=>x===ref[i])).toBe(true);
    expect(moveSelection(mask,t,{x:0,y:0,width,height})).toEqual(moveSelection(mask,t));
  }
});

it('matches the reference sampler at full coverage, including transparent RGB and clipped edges',()=>{
  const width=61,height=43,mask={width,height,alpha:new Uint8Array(width*height).fill(255)};
  const pixels=Uint8Array.from({length:width*height*4},(_,i)=>i%13===0?0:i*41%256);
  for(const angle of [90,180,-30,41.25])for(const sx of [1,-1,.89]){
    const t={...initialTransform,angle,cx:width/2,cy:height/2,sx,dx:3};
    const ref=transformRaster(pixels,width,height,{...t,mode:'perspective'},mask);
    const result=transformRaster(pixels,width,height,t,mask);
    expect(result.every((v,i)=>v===ref[i])).toBe(true);
  }
});

it('keeps exact full-mask edges with reversed, clipped and rotated axes',()=>{
  const width=203,height=112,mask={width,height,alpha:new Uint8Array(width*height).fill(255)};
  for(const angle of [0,30,90,180,-90,42.5])for(const sx of [1,-1,.73]){
    const t={...initialTransform,angle,cx:width/2,cy:height/2,sx,sy:-1,dx:32,dy:-9.5};
    const ref=moveSelection(mask,{...t,mode:'perspective'});
    const result=moveSelection(mask,t,{x:0,y:0,width,height});
    expect(result.alpha.every((v,i)=>v===ref.alpha[i])).toBe(true);
  }
});

it('keeps the unselected picture between two distant moving regions',()=>{
  const width=539,height=491,mask={width,height,alpha:new Uint8Array(width*height)};
  const pixels=Uint8Array.from({length:width*height*4},(_,i)=>i*19%256);
  for(let y=140;y<179;y++)for(const x of [20,477])mask.alpha.fill(190,y*width+x,y*width+x+12);
  const pose={...initialTransform,dx:7.5,dy:1.5,angle:.9,cx:230,cy:188};
  const expected=transformRaster(pixels,width,height,{...pose,mode:'perspective'},mask);
  expect(transformRaster(pixels,width,height,pose,mask).every((v,i)=>v===expected[i])).toBe(true);
});

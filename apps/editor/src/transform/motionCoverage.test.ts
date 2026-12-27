import {expect,it} from 'vitest';
import {samplePixelMask} from '@illustro/brush-rt';
import type {PixelLayerMask} from '@illustro/core';
import {initialTransform,type Transform} from './geometry';
import {gridMesh} from './mesh';
import {transformLinkedMask} from './mask';
import {applyMotionMask,maskPixels,motionStencil} from './motionCoverage';

const width=159,height=134;
const mask:PixelLayerMask={shape:'pixels',enabled:true,inverted:true,density:.67,x:9.25,y:-14.125,scaleX:1.61,scaleY:.88,
  tiles:{'-1,0':'9c','0,0':btoa(String.fromCharCode(...Uint8Array.from({length:4096},(_,i)=>i*41%255))),
    '1,0':'51','-1,1':'00','1,1':'00','2,1':'ba','1,2':'dd'}};

it('matches the committed pixel mask with density, inversion, negative tile coordinates and missing inverse samples',()=>{
  const bounds={x:20,y:23,width:130,height:90},controls=gridMesh(bounds,5,5);
  const poses:(Transform|undefined)[]=[undefined,{...initialTransform,dx:17,dy:-23},
    {...initialTransform,angle:25.2,cx:60,cy:42,shear:.25},
    {...initialTransform,mode:'projective',quadrilateral:{bounds,corners:[
      {x:22,y:24},{x:121,y:11},{x:133,y:117},{x:17,y:99}
    ]}},
    {...initialTransform,mode:'mesh-grid',mesh:{bounds,controls}},
    {...initialTransform,mode:'liquify',liquify:[
      {mode:'push',radius:60,strength:.9,points:[{x:108,y:106,pressure:1},{x:122,y:95,pressure:.8}]}
    ]}];
  for(const pose of poses){
    const final=(pose?transformLinkedMask(mask,pose,width,height):mask) as PixelLayerMask;
    const expected=Uint8Array.from({length:width*height},(_,i)=>samplePixelMask(final,i%width+.5,Math.floor(i/width)+.5));
    expect(maskPixels(final,width,height)).toEqual(expected);
    const rgba=new Uint8ClampedArray(width*height*4).fill(255);
    applyMotionMask(rgba,mask,width,height,width,height,pose);
    expect(expected.findIndex((v,i)=>rgba[i*4+3]!==v),pose?.mode).toBe(-1);
    expect(rgba.every((v,i)=>i%4===3||v===255)).toBe(true);
  }
});

it('preserves mask cells in the GPU upload and caps its allocation at one document channel',()=>{
  const stencil=motionStencil(mask,width,height,true);
  expect(stencil.pixels.length).toBeLessThanOrEqual(width*height);
  for(let y=.25;y<height;y+=.75)for(let x=.15;x<width;x+=.65){
    const u=Math.floor((x-stencil.x)*stencil.width/stencil.w);
    const v=Math.floor((y-stencil.y)*stencil.height/stencil.h);
    if(stencil.pixels[u+v*stencil.width]!==samplePixelMask(mask,x,y))throw Error(x+','+y);
  }
  const dense={...mask,scaleX:.1,scaleY:.1};
  expect(motionStencil(dense,width,height,true).pixels).toEqual(maskPixels(dense,width,height));
  expect(motionStencil(mask,width,height,false).pixels).toEqual(maskPixels(mask,width,height));
});

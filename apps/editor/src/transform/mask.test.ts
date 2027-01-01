import {expect,it,vi} from 'vitest';
import {samplePixelMask} from '@illustro/brush-rt';
import {validateLayerMask,type PixelLayerMask} from '@illustro/core';
import {initialTransform,inverseTransform,type Transform} from './geometry';
import {quadrilateralMapping} from './quadrilateral';
import {gridMesh} from './mesh';
import {digestLayerMask,readSelectionMask,transformLinkedMask} from './mask';
import {prepareLinkedMask,previewLinkedMask} from './runMask';

const width=197,height=139;
const mask:PixelLayerMask={shape:'pixels',x:25.25,y:42.5,scaleX:.81,scaleY:1.1,
  density:.67,inverted:true,enabled:false,linked:true,tiles:{
    '-1,-1':'11','0,-1':'00','0,0':'5e','2,0':'a0',
    '1,0':btoa(String.fromCharCode(...Uint8Array.from({length:4096},(_,i)=>i*113%255))),
    '0,1':'00','1,1':'00','2,1':'00',
  }};
const bounds={x:31,y:21,width:130,height:100};
const controls=gridMesh(bounds,7,7);

it('keeps raw linked coverage, extension outside a quad, missing tiles and edge padding exact',()=>{
  const poses:Transform[]=[
    {...initialTransform,dx:45,dy:-12,sx:-.81,angle:12.5,shear:.07,cx:16.3,cy:20},
    {...initialTransform,mode:'projective',quadrilateral:{bounds,corners:[
      {x:14,y:31},{x:148,y:30},{x:134,y:94},{x:29,y:82}
    ]}},
    {...initialTransform,mode:'mesh-grid',mesh:{bounds,controls:{...controls,
      points:controls.points.map((p,i)=>i===24?{...p,x:p.x+3.5,y:p.y-5}:p)}}},
    {...initialTransform,mode:'liquify',liquify:[
      {mode:'protect',strength:.7,radius:35,points:[{x:152,y:14,pressure:.9}]},
      {mode:'push',strength:.8,radius:31,points:[{x:111,y:24,pressure:.8},{x:155,y:38,pressure:.7}]}
    ]},
  ];
  const raw={...mask,enabled:true,inverted:false,density:1};
  for(const pose of poses){
    const result=transformLinkedMask(mask,pose,width,height) as PixelLayerMask;
    expect(result).toMatchObject({shape:'pixels',enabled:false,inverted:true,linked:true,density:.67});
    const rendered={...result,inverted:false,density:1};
    const quad=pose.quadrilateral&&quadrilateralMapping(bounds,pose.quadrilateral.corners,'projective');
    const inverse=inverseTransform(pose,width,height);
    for(let y=0;y<192;y++)for(let x=0;x<256;x++){
      const p=quad?quad.inverse(x+.5,y+.5,false):inverse(x+.5,y+.5);
      const expected=x>=width||y>=height||!Number.isFinite(p.x)||!Number.isFinite(p.y)?255:
        samplePixelMask(raw,p.x,p.y);
      if(samplePixelMask(rendered,x+.5,y+.5)!==expected)throw Error(pose.mode+' '+x+','+y);
    }
  }
});

it('keeps metadata-only placement, adjusted selection bytes and digest across mask preparation',async()=>{
  const pose={...initialTransform,dx:13.5,dy:-5,sx:.73,sy:1.32};
  const {mask:placed,digest}=await prepareLinkedMask(mask,pose,width,height);
  const pixels=placed as PixelLayerMask;
  expect(pixels.tiles).toBe(mask.tiles);
  expect(digest).toBe(await digestLayerMask(pixels));
  expect(digest).not.toBe(await digestLayerMask(validateLayerMask({...pixels,linked:false})!));
  for(const source of [pixels,{...mask,inverted:false,x:0,y:0,scaleX:1,scaleY:1,density:1}]){
    const result=readSelectionMask(source,width,height);
    expect(result.alpha.every((v,i)=>v===samplePixelMask(source,i%width+.5,Math.floor(i/width)+.5))).toBe(true);
  }
});

it('terminates a superseded mask preview without cancelling the independent commit',async()=>{
  const closed=vi.fn();
  const posts:Array<{preview:boolean}>=[];
  class WorkerStub{
    onmessage?:({data}:{data:{mask:PixelLayerMask;digest:string}})=>void;
    postMessage(message:{preview:boolean}){
      posts.push(message);
      if(!message.preview)queueMicrotask(()=>this.onmessage?.({data:{mask,digest:'verified'}}));
    }
    terminate(){closed();}
  }
  vi.stubGlobal('Worker',WorkerStub);
  try{
    const pose={...initialTransform,angle:3},controller=new AbortController();
    const preview=previewLinkedMask(mask,pose,1024,1024,controller.signal);
    const formal=prepareLinkedMask(mask,pose,1024,1024);
    controller.abort(Error('superseded'));
    await expect(preview).rejects.toThrow('superseded');
    await expect(formal).resolves.toMatchObject({digest:'verified'});
    expect(posts.map(item=>item.preview)).toEqual([true,false]);
    expect(closed).toHaveBeenCalledTimes(2);
  }finally{vi.unstubAllGlobals();}
});

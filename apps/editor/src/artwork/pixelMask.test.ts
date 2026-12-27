import {expect,it,vi} from 'vitest';
import {layerMaskCoverage} from '@illustro/brush-rt';
import type {EditableGradient,PixelLayerMask} from '@illustro/core';
import {projectPixelMask} from './pixelMask';
import {renderArtwork} from './render';
import type {ArtworkWorkerJob} from './worker';

const mask:PixelLayerMask={
  shape:'pixels',enabled:true,x:-21.37,y:89.13,scaleX:.7,scaleY:1.1,inverted:true,density:.61,
  tiles:{'0,0':'00','1,-1':'11','1,1':btoa(String.fromCharCode(...Uint8Array.from({length:4096},(_,i)=>i*31%256)))}
};
it('matches document sampling across fractional tile boundaries and partial edge pixels',()=>{
  const width=395,height=245;
  for(const source of [mask,{...mask,inverted:false,x:37,density:1},{...mask,density:0},{...mask,enabled:false}]){
    for(const [w,h] of [[181,131],[width,height]] as const){
      const alpha=projectPixelMask(source,width,height,w,h);
      expect(alpha.every((value,i)=>value===layerMaskCoverage(source,
        (i%w+.5)*(width/w),(Math.floor(i/w)+.5)*(height/h))*255)).toBe(true);
    }
  }
});

it('reuses a preview only for the same mask revision and dimensions and never for a full render',async()=>{
  const postMessage=vi.fn(),worker={postMessage,onmessage:null! as (event:{data:ArtworkWorkerJob})=>Promise<void>};
  vi.stubGlobal('self',worker);
  vi.stubGlobal('OffscreenCanvas',class{});
  try{
    await import('./worker');
    const content:EditableGradient={
      kind:'gradient',mode:'linear',follow:'mask',start:{x:0,y:0},end:{x:48,y:0},
      stops:[{at:0,color:'#ef3264',opacity:.9,midpoint:.25},{at:1,color:'#3492af',opacity:1,midpoint:.5}]
    };
    const base={content,width:193,height:209,outputWidth:39,outputHeight:43,previewMask:true};
    const preview={...base,projectionId:7};
    const invoke=async(data:ArtworkWorkerJob)=>{
      postMessage.mockClear();await worker.onmessage({data});return postMessage.mock.calls[0]![0];
    };
    expect((await invoke({...preview,mask})).pixels).toBeDefined();
    const changed={...content,end:{x:75,y:10}};
    const result=await invoke({...preview,content:changed,mask:null});
    const reference=renderArtwork(changed,{...base,mask},{} as HTMLCanvasElement);
    expect(result.pixels).toEqual(reference);
    expect((await invoke({...preview,mask:null,outputWidth:40})).error).toBeTruthy();
    expect((await invoke({...preview,mask:null,projectionId:9})).error).toBeTruthy();
    expect((await invoke({...base,previewMask:false,mask:null})).error).toBeTruthy();
    expect((await invoke({...preview,mask:null})).error).toBeTruthy();
  }finally{vi.unstubAllGlobals();}
});

import {expect,it,vi} from 'vitest';
import type {EditorController} from '../controller';
import {CanvasSampler,readCanvasSample,type EyedropperOptions} from './canvasSampler';

const point={x:1,y:1};
it('coalesces old previews without losing a queued release when the next preview arrives',async()=>{
  const notify=vi.fn(),read=vi.fn(async(p:typeof point)=>[p.x,0,0,255]);
  const sampler=new CanvasSampler(read,notify,vi.fn());
  sampler.request(point,'preview');
  sampler.request({x:2,y:1},'preview');
  sampler.request({x:3,y:1},'commit');
  sampler.request({x:4,y:1},'preview');
  expect(sampler.pendingCommit).toBe(true);
  await vi.waitFor(()=>expect(notify).toHaveBeenCalledTimes(2));
  expect(notify.mock.calls.map(([rgba,phase])=>[rgba[0],phase])).toEqual([[3,'commit'],[4,'preview']]);
  expect(read).toHaveBeenCalledTimes(3);
  expect(sampler.pendingCommit).toBe(false);
});

it('does not leave a pending commit or report a stale read error after cancellation and disposal',async()=>{
  const notify=vi.fn(),failed=vi.fn(),sampler=new CanvasSampler(async()=>{throw Error('old');},notify,failed);
  sampler.request(point,'commit');
  sampler.cancel();
  expect(sampler.pendingCommit).toBe(false);
  await Promise.resolve();
  sampler.request(point,'commit');
  sampler.dispose();
  await Promise.resolve();
  expect(failed).not.toHaveBeenCalled();
  expect(notify.mock.calls).toEqual([[null,'cancel',null]]);
  expect(sampler.pendingCommit).toBe(false);
});

it('uses exactly one clipped read for a 5px sample and a fixed source for a legacy fallback',async()=>{
  const makeLayer=(surfaceId:string)=>({surface:{descriptor:{surfaceId}}});
  const target={document:{root:{width:2,height:2}},selectedLayer:makeLayer('A')};
  const controller=target as unknown as EditorController;
  const settings:EyedropperOptions={source:'layer',layerId:null,diameter:5,transparency:'keep'};
  const bytes=Uint8Array.from([0,0,0,255,10,0,0,255,20,0,0,255,30,0,0,255]);
  const readPixelArea=vi.fn(async()=>bytes);
  const readPixel=vi.fn(async(x:number,y:number,_key:string|null)=>{
    target.selectedLayer=makeLayer('B');
    return [10*(x+2*y),0,0,255];
  });
  const color=await readCanvasSample(point,settings,controller,{readPixelArea,readPixel},null);
  expect(color).toEqual([15,0,0,255]);
  expect(readPixelArea).toHaveBeenCalledExactlyOnceWith(0,0,2,2,'A');
  expect(readPixel).not.toHaveBeenCalled();
  expect(await readCanvasSample(point,settings,controller,{backend:true,readPixel},null)).toEqual(color);
  expect(readPixel.mock.calls.map(([, ,key])=>key)).toEqual(['A','A','A','A']);
});

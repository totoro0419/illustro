import {afterEach,expect,it,vi} from 'vitest';
import {gridMesh} from './mesh';
import {initialTransform} from './geometry';
import {motionMesh,warmMotion,type MotionRequest} from './motionMesh';
import type {BrushSurface} from '../brushSurface';

afterEach(()=>{vi.runOnlyPendingTimers();vi.useRealTimers();vi.unstubAllGlobals();});

it('discards stale GPU pictures before publication and preserves the most recent pose across cancellation',async()=>{
  vi.useFakeTimers();
  const requests:MotionRequest[]=[],install=vi.fn(),terminate=vi.fn();
  const canvas={width:256,height:256,style:{},dataset:{},remove:vi.fn(),
    getContext:()=>({transferFromImageBitmap:install})};
  const drawing={viewState:{cssWidth:256,cssHeight:256,zoom:1},screenToDocument:(p:unknown)=>p} as BrushSurface;
  class FakeWorker{
    onmessage?:(event:{data:unknown})=>void;
    postMessage=(message:MotionRequest)=>{requests.push(message);};
    terminate=terminate;
    constructor(){worker=this;}
  }
  let worker!:FakeWorker;
  vi.stubGlobal('document',{createElement:()=>canvas});
  vi.stubGlobal('window',{setTimeout});
  vi.stubGlobal('devicePixelRatio',1);
  vi.stubGlobal('OffscreenCanvas',class{});
  vi.stubGlobal('createImageBitmap',async()=>({close:vi.fn()}));
  vi.stubGlobal('Worker',FakeWorker);
  warmMotion();warmMotion();
  const state=motionMesh(canvas as unknown as HTMLCanvasElement,0,0,256,256,drawing,
    {followers:[],clip:undefined,steps:[1],opacity:1,mask:undefined,linked:false})!;
  await vi.advanceTimersByTimeAsync(0);
  expect(requests.map(x=>x.kind)).toEqual(['warm','open']);
  const session=requests[1]!.session;
  worker.onmessage!({data:{session,kind:'ready'}});
  const reply=()=>{
    const bitmap={close:vi.fn()};
    worker.onmessage!({data:{session,kind:'picture',bitmap}});
    return bitmap;
  };
  let live=true;
  const old=state.move(initialTransform,false,()=>live);
  live=false;
  expect(reply().close).toHaveBeenCalledOnce();
  expect(await old).toBe(false);
  const abandoned=state.move(initialTransform,false,()=>true);
  state.cancel();
  const skipped=state.move({...initialTransform,dx:1},false,()=>true);
  const newest=state.move({...initialTransform,dx:2},false,()=>true);
  expect(await skipped).toBe(false);
  expect(reply().close).toHaveBeenCalledOnce();
  expect(await abandoned).toBe(false);
  expect(install).not.toHaveBeenCalled();
  expect(requests.at(-1)).toMatchObject({kind:'move',pose:{dx:2}});
  const shown=reply();
  expect(await newest).toBe(true);
  expect(install).toHaveBeenCalledExactlyOnceWith(shown);
  state.release();
  expect(reply().close).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(30001);
  expect(terminate).toHaveBeenCalledOnce();
});

it.each([false,true])('promotes the immutable source once and redraws the latest camera (shared mip %s)',async shared=>{
  vi.useFakeTimers();
  const messages:MotionRequest[]=[],copy=vi.fn(async(_s:HTMLCanvasElement,_o:ImageBitmapOptions)=>({close:vi.fn()}));
  class Mock{
    onmessage?:(e:{data:unknown})=>void;
    constructor(){worker=this;}
    postMessage(msg:MotionRequest){messages.push(msg);}
    terminate(){}
  }
  let worker!:Mock;
  const view={zoom:.2,cssWidth:600,cssHeight:600};
  const drawing={viewState:view,screenToDocument:({x,y}:{x:number;y:number})=>({x:x/view.zoom,y:y/view.zoom})} as BrushSurface;
  vi.stubGlobal('document',{createElement:()=>({style:{},dataset:{},getContext:()=>({transferFromImageBitmap:vi.fn()}),remove:vi.fn()})});
  vi.stubGlobal('window',{setTimeout});vi.stubGlobal('devicePixelRatio',1);
  vi.stubGlobal('OffscreenCanvas',class{});
  vi.stubGlobal('Worker',Mock);vi.stubGlobal('createImageBitmap',copy);
  const bounds={x:0,y:0,width:3000,height:3000};
  const pose={...initialTransform,mode:'mesh-grid' as const,mesh:{bounds,controls:gridMesh(bounds)}};
  const full=bounds as unknown as HTMLCanvasElement,half={width:1500,height:1500} as HTMLCanvasElement;
  const plane=vi.fn((small:boolean)=>small?half:full);
  const state=motionMesh(shared?{...bounds,plane}:full,0,0,3000,3000,drawing,
    {followers:[],clip:undefined,steps:[1],opacity:1,mask:undefined,linked:false},undefined,undefined,pose)!;
  const initial=state.move(pose,false,()=>true,false,true);
  await vi.advanceTimersByTimeAsync(0);
  if(shared){
    expect(plane.mock.calls).toEqual([[true]]);
    expect(copy.mock.calls[0]![0]).toBe(half);
    expect(copy.mock.calls[0]![1].resizeWidth).toBeUndefined();
  }else expect(copy.mock.calls[0]![1]).toMatchObject({resizeWidth:1500,resizeHeight:1500});
  const session=messages[0]!.session,receive=(kind:string)=>worker.onmessage!({data:{session,kind,bitmap:kind==='picture'?{close:vi.fn()}:undefined}});
  expect(messages.map(m=>m.kind)).toEqual(['open']);
  receive('ready');
  expect(messages.at(-1)).toMatchObject({kind:'move',pose});
  receive('picture');expect(await initial).toBe(true);
  view.zoom=.75;
  const obsolete=state.move(pose,false,()=>true,true);
  view.zoom=1;
  const resized=state.move(pose,false,()=>true,true);
  expect(await obsolete).toBe(false);
  await vi.advanceTimersByTimeAsync(0);
  if(shared)expect(plane.mock.calls).toEqual([[true],[false]]);
  expect(copy.mock.calls[1]![0]).toBe(full);
  expect(copy.mock.calls[1]![1].resizeWidth).toBeUndefined();
  expect(messages.map(x=>x.kind)).toEqual(['open','move','open']);
  receive('ready');
  expect(messages.at(-1)).toMatchObject({kind:'move',view:{w:602,d:602}});
  receive('picture');expect(await resized).toBe(true);
  expect(copy).toHaveBeenCalledTimes(2);
  state.release();
});

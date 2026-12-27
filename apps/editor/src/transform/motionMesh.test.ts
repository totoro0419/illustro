import {afterEach,expect,it,vi} from 'vitest';
import {initialTransform} from './geometry';
import {gridMesh} from './mesh';
import {motionMesh,warmMotion,type MotionRequest} from './motionMesh';
import type {BrushSurface} from '../brushSurface';

afterEach(()=>{vi.runOnlyPendingTimers();vi.useRealTimers();vi.unstubAllGlobals();});

it('rejects stale pictures and promotes the source once when the camera needs more detail',async()=>{
  vi.useFakeTimers();
  const requests:MotionRequest[]=[],install=vi.fn(),terminate=vi.fn();
  const copy=vi.fn(async(_source:HTMLCanvasElement,_opts:ImageBitmapOptions)=>({close:vi.fn()}));
  const canvas={width:3000,height:3000,style:{},dataset:{},remove:vi.fn(),
    getContext:()=>({transferFromImageBitmap:install})};
  const view={zoom:.2,cssWidth:600,cssHeight:600};
  const drawing={viewState:view,screenToDocument:({x,y}:{x:number;y:number})=>({x:x/view.zoom,y:y/view.zoom})} as BrushSurface;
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
  vi.stubGlobal('createImageBitmap',copy);
  vi.stubGlobal('Worker',FakeWorker);
  const bounds={x:0,y:0,width:3000,height:3000};
  const pose={...initialTransform,mode:'mesh-grid' as const,mesh:{bounds,controls:gridMesh(bounds)}};
  warmMotion();warmMotion();
  const state=motionMesh(canvas as unknown as HTMLCanvasElement,0,0,3000,3000,drawing,
    {followers:[],clip:undefined,steps:[1],opacity:1,mask:undefined,linked:false},undefined,undefined,pose)!;
  await vi.advanceTimersByTimeAsync(0);
  expect(copy.mock.calls[0]![1]).toMatchObject({resizeWidth:1500,resizeHeight:1500});
  expect(requests.map(x=>x.kind)).toEqual(['warm','open']);
  const session=requests[1]!.session;
  worker.onmessage!({data:{session,kind:'ready'}});
  const reply=()=>{
    const bitmap={close:vi.fn()};
    worker.onmessage!({data:{session,kind:'picture',bitmap}});
    return bitmap;
  };
  let live=true;
  const old=state.move(pose,false,()=>live);
  live=false;
  expect(reply().close).toHaveBeenCalledOnce();
  expect(await old).toBe(false);
  const abandoned=state.move(pose,false,()=>true);
  state.cancel();
  const skipped=state.move(pose,false,()=>true);
  const newest=state.move(pose,false,()=>true);
  expect(await skipped).toBe(false);
  expect(reply().close).toHaveBeenCalledOnce();
  expect(await abandoned).toBe(false);
  expect(install).not.toHaveBeenCalled();
  const shown=reply();
  expect(await newest).toBe(true);
  expect(install).toHaveBeenCalledExactlyOnceWith(shown);
  view.zoom=.75;
  const obsolete=state.move(pose,false,()=>true,true);
  view.zoom=1;
  const resized=state.move(pose,false,()=>true,true);
  expect(await obsolete).toBe(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(copy.mock.calls[1]![1].resizeWidth).toBeUndefined();
  expect(requests.at(-1)?.kind).toBe('open');
  worker.onmessage!({data:{session,kind:'ready'}});
  expect(requests.at(-1)).toMatchObject({kind:'move',view:{w:602,d:602}});
  reply();expect(await resized).toBe(true);
  expect(copy).toHaveBeenCalledTimes(2);
  state.release();
  expect(reply().close).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(30001);
  expect(terminate).toHaveBeenCalledOnce();
});

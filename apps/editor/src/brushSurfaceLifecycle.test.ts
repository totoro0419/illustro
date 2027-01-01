import {afterEach,expect,it,vi} from 'vitest';
import {BrushSurface} from './brushSurface';
import {EmptyStrokeError} from './strokeCommit';
import type {EditorController} from './controller';

afterEach(()=>vi.unstubAllGlobals());

function fixture(){
  vi.stubGlobal('location',{search:'',pathname:'/'});
  vi.stubGlobal('cancelAnimationFrame',vi.fn());
  vi.stubGlobal('window',{clearTimeout});
  const canvas={closest:()=>null,querySelector:()=>null} as unknown as HTMLCanvasElement;
  const controller={document:{root:{},head:'start'}} as unknown as EditorController;
  return new BrushSurface(canvas,controller,()=>{});
}

it('leaves an empty selection alone on tool switches and publishes real changes',()=>{
  const surface=fixture(),changed=surface.onSelectionChanged=vi.fn();
  surface.setSelectionMode(false);
  expect(changed).not.toHaveBeenCalled();
  surface.setSelectionMode(true);
  surface.setSelectionMode(false);
  surface.setSelectionMode(false);
  expect(changed).toHaveBeenCalledTimes(2);
  const selection={width:1,height:1,alpha:Uint8Array.of(255)};
  surface.selectionMask=()=>selection;
  surface.setSelectionMode(false);
  expect(changed).toHaveBeenCalledTimes(3);
  surface.selectionMask=()=>null;
  Object.assign(surface,{selectionRect:{x:0,y:0,width:1,height:1}});
  surface.setSelectionMode(false);
  expect(changed).toHaveBeenCalledTimes(4);
});

it.each(['canvas','selection','error'])('ignores empty strokes but reports commit failures (%s)',async(kind)=>{
  const surface=fixture(),status=vi.fn(),onCommitted=vi.fn(),discardUncommitted=vi.fn();
  const record={commands:[[50,50,4]]},target={width:64,height:64,baseRevision:'start'};
  const alpha=new Uint8Array(64*64);alpha[0]=255;
  const failure=kind==='error'?Error('描画先のレイヤーはロックされています。'):new EmptyStrokeError();
  const fail=vi.fn();
  Object.assign(surface,{
    status,onCommitted,target,pointer:1,pendingBranch:true,reservation:{target},
    strokeMask:kind==='selection'?{width:64,height:64,alpha}:null,
    renderer:{info:{backend:'canvas2d'},setSeamlessPreview(){}},
    session:{predictions(){},end:async()=>record,discardUncommitted},
    handoff:{release:async()=>{throw failure;},owns:()=>false,fail,pending:0},
  });
  surface['finishStroke']();
  await vi.waitFor(()=>expect(kind==='error'?fail:discardUncommitted).toHaveBeenCalledOnce());
  expect(onCommitted).not.toHaveBeenCalled();
  if(kind==='error'){
    expect(status).toHaveBeenCalledWith(expect.stringContaining(failure.message));
  }else{
    expect(surface['pendingBranch']).toBe(false);
    expect(status).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  }
});

it('keeps released contacts and a queued command across geometry reinitialization only for the same work',async()=>{
 const first=fixture(),next=fixture();
 Object.assign(next,{controller:first['controller']});
 const queue=first['deferred'],replay=vi.fn(),undo=vi.fn(async()=>{});
 const e={pointerId:1,preventDefault(){}} as PointerEvent,viewport={setPointerCapture(){}} as unknown as HTMLElement;
 queue.enqueue(e,viewport,{prepare:async()=>{},preview:()=>undefined,replay});queue.append(e,true);
 first.afterInk('undo',undefined,undo);
 const attach=first.releaseQueuedInput()!;
 first.destroy();attach(next);
 expect(first.currentSurface).toBe(next);
 expect(next.waitingForInk).toBe(true);
 await next.settleLogicalStrokes();
 expect(replay).toHaveBeenCalledOnce();expect(undo).toHaveBeenCalledWith(['undo']);
 expect(next.waitingForInk).toBe(false);
 const separate=fixture();
 queue.enqueue(e,viewport,{prepare:async()=>{},preview:()=>undefined,replay});
 const refuse=next.releaseQueuedInput()!;
 next.destroy();refuse(separate);await queue.tail;
 expect(replay).toHaveBeenCalledOnce();separate.destroy();
});

it('settles a failed masked stroke before admitting any later history',async()=>{
 const surface=fixture(),apply=vi.fn();
 let reject!:(error:unknown)=>void;
 const task=new Promise<void>((_done,fail)=>{reject=fail;});
 Object.assign(surface,{maskedCommit:task});
 surface.afterInk('undo',undefined,apply);
 await Promise.resolve();reject(Error('masked stroke rejected'));
 await surface['deferred'].tail;
 expect(apply).not.toHaveBeenCalled();
 expect(surface['deferred'].navigating).toBe(false);
 surface.destroy();
});

it('releases an unattached drawing host just once when initialization stops before session attachment',()=>{
  const surface=fixture(),destroy=vi.fn();
  Object.assign(surface,{renderer:{destroy}});
  surface.destroy();
  surface.destroy();
  expect(surface.abort.signal.aborted).toBe(true);
  expect(destroy).toHaveBeenCalledOnce();
});

it('leaves attached host ownership with the session even when a tool fails to close',()=>{
  const surface=fixture(),destroy=vi.fn(),end=vi.fn();
  Object.assign(surface,{renderer:{destroy},session:{destroy:end}});
  surface.setCanvasEditGesture({path:false,width:1,color:'black',complete(){},end(){throw Error('tool');}});
  expect(()=>surface.destroy()).toThrow('tool');
  expect(surface.abort.signal.aborted).toBe(true);
  expect(end).toHaveBeenCalledOnce();
  expect(destroy).not.toHaveBeenCalled();
});

it('closes the diagnostic bitmap even when preview readback fails',async()=>{
  const surface=fixture(),close=vi.fn();
  Object.defineProperty(surface,'displayDiagnostics',{value:{}});
  vi.stubGlobal('getComputedStyle',()=>({}));
  vi.stubGlobal('createImageBitmap',async()=>({close}));
  vi.stubGlobal('document',{createElement:()=>({getContext:()=>({drawImage(){throw Error('read');}})})});
  expect((await surface.inspectRendering()).gpuVisibleCanvasError).toContain('read');
  expect(close).toHaveBeenCalledOnce();
});

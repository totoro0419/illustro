import {expect,it} from 'vitest';
import {BrushSurface} from '../brushSurface';
import type {HandlePress} from './handlePress';

function gate(){
  let resolve!:(ok:boolean)=>void;
  const ready=new Promise<boolean>(done=>{resolve=done;});
  return {ready,resolve};
}

// Exercise the actual reservation and ordering code without a renderer.
function reserve(continuous=false){
  const surface=Object.create(BrushSurface.prototype) as BrushSurface;
  const applied:number[]=[];
  const record=(event:PointerEvent)=>applied.push(event.clientX);
  const handles={pointEdit:{},queueInputWhileBusy:()=>continuous};
  const state=Object.assign(surface as object,{
    editGesture:handles as typeof handles|null,editPointer:null,
    down:record,move:record,up:record,earlyHandles:undefined as HandlePress|undefined
  });
  Object.defineProperty(surface,'hasPendingStrokes',{value:false});
  const publication=gate(),reopening=gate();
  const next=()=>surface.reserveHandles(()=>true,()=>publication.ready,async()=>{
    await reopening.ready;state.editGesture=handles;
  });
  const replay=next();
  const press=state.earlyHandles!;
  const pointer=(id:number,x:number,type:string)=>({pointerId:id,clientX:x,type} as PointerEvent);
  const down=(x:number,id=1)=>state.earlyHandles?.down(pointer(id,x,'pointerdown'));
  const move=(x:number,id=1)=>state.earlyHandles?.move(pointer(id,x,'pointermove'));
  const up=(x:number,id=1)=>state.earlyHandles?.up(pointer(id,x,'pointerup'));
  down(0);up(1);down(2);
  return {surface,state,applied,publication,reopening,next,replay,press,down,move,up};
}

it('keeps the second contact through publication and reopen, then replays each release once',async()=>{
  const q=reserve();
  const done=q.replay();
  expect(q.applied).toEqual([0,1]);
  expect(q.move(3)).toBe(true);
  q.state.editGesture=null;
  q.publication.resolve(true);
  await Promise.resolve();
  expect(q.up(4)).toBe(true);
  q.down(5);q.up(6);
  expect(q.replay()).toBe(done);
  expect(q.surface.sealHandles()).toBe(q.press.settled);
  const next=q.next();
  q.reopening.resolve(true);
  await done;
  expect(q.applied).toEqual([0,1,2,3,4,5,6]);
  expect(await q.press.settled).toBe(true);
  expect(q.surface.awaitingHandles).toBe(true);
  await next();
});

it('preserves a pinch as one gesture and excludes the interrupted contact only',async()=>{
  const q=reserve();
  const done=q.replay();
  q.move(3);q.down(4,2);q.up(5,2);
  expect(q.press.cancel(1)).toBe(true);
  q.down(6);q.down(7,2);q.move(8,2);q.up(9,2);q.up(10);
  expect(q.press.cancel(1)).toBe(false);
  q.publication.resolve(true);
  await done;
  expect(q.applied).toEqual([0,1,6,7,8,9,10]);
  expect(q.surface.awaitingHandles).toBe(false);
});

it('transfers a live contact to continuous handles without waiting for a prior image',async()=>{
  const q=reserve(true);
  q.move(3);q.move(4);
  const done=q.replay();
  expect(q.applied).toEqual([0,1,2,4]);
  expect(q.surface.awaitingHandles).toBe(false);
  expect(q.press.touching).toBe(false);
  q.publication.resolve(true);
  await done;
  expect(q.applied).toEqual([0,1,2,4]);
});

it('does not apply a second release to an unrelated revision after a failed first publication',async()=>{
  const q=reserve();
  const done=q.replay();
  q.up(3);
  q.publication.resolve(false);
  await done;
  expect(q.applied).toEqual([0,1]);
  expect(await q.press.settled).toBe(false);
  expect(q.surface.awaitingHandles).toBe(false);
});

it('takes a save boundary before a held contact without dropping its moves or splitting a pinch',async()=>{
  const q=reserve();
  q.move(3);q.down(4,2);q.up(5,2);q.move(6);
  expect(q.surface.sealHandles(true)).toBe(q.press.settled);
  const after=q.next();
  expect(q.state.earlyHandles?.touching).toBe(true);
  const done=q.replay();
  expect(q.applied).toEqual([0,1]);
  q.publication.resolve(true);await done;
  expect(await q.press.settled).toBe(true);
  expect(q.surface.sealHandles(true)).toBeUndefined();
  q.up(7);
  await after();
  expect(q.applied).toEqual([0,1,2,3,4,5,6,7]);
});

import {expect,it,vi} from 'vitest';
import {DeferredInk} from './deferredInk';

const event=(type:string,id=1)=>({type,pointerId:id,preventDefault(){}} as PointerEvent);
const viewport={setPointerCapture(){}} as unknown as HTMLElement;
const preview=()=>({accept:vi.fn(),release:vi.fn(),close:vi.fn()});

it('saves released contacts only, irrespective of the next pen-up before publication',async()=>{
  const queue=new DeferredInk(vi.fn(),vi.fn());
  let resolve!:()=>void;
  const blocked=new Promise<void>(done=>{resolve=done;});
  const log:string[]=[];
  const down=(id:string)=>queue.enqueue(event('down'),viewport,{preview,prepare:()=>blocked,replay:()=>log.push(id)});
  down('first');queue.append(event('up'),true);down('second');
  const save=queue.boundary(async()=>{await blocked;log.push('save');return 1;},true);
  queue.append(event('up'),true);
  resolve();await save;await queue.tail;
  expect(log).toEqual(['first','save','second']);
  expect(queue.navigating).toBe(false);
});

it('accepts another contact before the previous raster is ready, then replays the original events in order',async()=>{
  const errors=vi.fn(),changed=vi.fn(),queue=new DeferredInk(errors,changed);
  const first=preview(),second=preview();
  let resolve!:()=>void;
  const pending=new Promise<void>(done=>{resolve=done;});
  const records:string[]=[];
  const replay=(events:readonly PointerEvent[],reason:string)=>{
    expect(queue.replaying).toBe(true);
    expect(queue.append(events[0]!)).toBe(false);
    records.push(events.map(event=>event.type).join('/')+reason);
  };
  queue.enqueue(event('down'),viewport,{preview:()=>first,prepare:()=>pending,replay});
  const move=event('move');
  queue.append(move);
  expect(first.accept).toHaveBeenCalledWith(move);
  queue.append(event('up'),true);
  expect(first.release).toHaveBeenCalledOnce();
  queue.enqueue(event('down'),viewport,{preview:()=>second,prepare:async()=>{},replay});
  expect(queue.interrupt('lostpointercapture',2)).toBe(false);
  expect(queue.interrupt('blur')).toBe(true);
  expect(queue.count).toBe(2);
  expect(records).toEqual([]);
  resolve();
  await queue.tail;
  expect(records).toEqual(['down/move/up','downblur']);
  expect(queue.count).toBe(0);
  expect(queue.replaying).toBe(false);
  expect(first.close).toHaveBeenCalledOnce();
  expect(second.close).toHaveBeenCalledOnce();
  expect(changed).toHaveBeenCalledTimes(2);
  expect(errors).not.toHaveBeenCalled();
});

it('preserves pen, Undo/Redo, pen, Undo order while an earlier commit is held',async()=>{
  const failed=vi.fn(),queue=new DeferredInk(failed,()=>{});
  const trace:string[]=[];
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const apply=async(ds:readonly string[])=>{trace.push(ds.join('/'));};
  const admit=async()=>true;
  const record=vi.fn();
  for(const id of [1,2]){
    queue.enqueue(event('down',id),viewport,{record,preview:()=>undefined,prepare:()=>gate,replay:()=>{trace.push('pen'+id);}});
    expect(queue.navigate('undo',admit,apply)).toBe(false);
    queue.append(event('move',id));queue.append(event('up',id),true);
    expect(queue.navigate('undo',admit,apply)).toBe(true);
    if(id===1)expect(queue.navigate('redo',admit,apply)).toBe(true);
  }
  expect(record).toHaveBeenCalledTimes(6);
  expect(queue.navigating).toBe(true);
  expect(trace).toEqual([]);
  release();await queue.tail;
  expect(trace).toEqual(['pen1','undo/redo','pen2','undo']);
  expect(queue.navigating).toBe(false);
  expect(failed).not.toHaveBeenCalled();
});

it('freezes the requested Save before subsequent Undo while a brush is pending',async()=>{
  const queue=new DeferredInk(vi.fn(),()=>{});
  let revision=0;
  const apply=async(actions:readonly string[])=>{for(const direction of actions)revision+=direction==='redo'?1:-1;};
  queue.navigate('redo',async()=>true,apply);
  const saving=queue.boundary(async()=>revision);
  queue.navigate('undo',async()=>true,apply);
  expect(await saving).toBe(1);
  await queue.tail;expect(revision).toBe(0);expect(queue.navigating).toBe(false);
});

it('does not undo the previous command when a transform or replay failed',async()=>{
  const failed=vi.fn(),queue=new DeferredInk(failed,()=>{}),apply=vi.fn();
  queue.navigate('undo',async()=>false,apply);
  await queue.tail;
  queue.enqueue(event('down'),viewport,{preview:()=>undefined,prepare:async()=>{throw Error('lost');},replay:vi.fn()});
  queue.append(event('up'),true);
  queue.navigate('undo',async()=>true,apply);
  await queue.tail;
  expect(failed).toHaveBeenCalledOnce();
  expect(apply).not.toHaveBeenCalled();
  queue.navigate('redo',async()=>true,apply);await queue.tail;
  expect(apply).toHaveBeenCalledWith(['redo']);
});

it('cancels the held first finger when a second contact starts navigation',async()=>{
  const failed=vi.fn(),queue=new DeferredInk(failed,()=>{}),view=preview(),replay=vi.fn();
  const e=Object.assign(event('down'),{pointerType:'touch'});
  queue.enqueue(e,viewport,{preview:()=>view,prepare:async()=>{},replay});
  expect(queue.touching).toBe(true);
  queue.cancelFinger();
  expect(queue.touching).toBe(false);
  expect(queue.append(event('up'),true)).toBe(false);
  await queue.tail;
  expect(view.close).toHaveBeenCalledOnce();
  expect(replay).not.toHaveBeenCalled();expect(failed).not.toHaveBeenCalled();
});

it('releases provisional canvases immediately on teardown even when a replacement is unresolved',async()=>{
  const errors=vi.fn(),changed=vi.fn(),queue=new DeferredInk(errors,changed),view=preview();
  const replay=vi.fn();
  let reject!:(reason:string)=>void;
  const pending=new Promise<void>((_,fail)=>{reject=fail;});
  queue.enqueue(event('down'),viewport,{preview:()=>view,prepare:()=>pending,replay});
  await Promise.resolve();
  queue.dispose();
  expect(queue.count).toBe(0);
  expect(view.close).toHaveBeenCalledOnce();
  reject('old work');
  await queue.tail;
  expect(replay).not.toHaveBeenCalled();
  expect(errors).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});

it('a failed capture cannot leak a preview or block the next contact',async()=>{
  const queue=new DeferredInk(vi.fn(),vi.fn()),start=vi.fn(),replay=vi.fn();
  const invalid={setPointerCapture(){throw new DOMException('cancelled','NotFoundError');}} as unknown as HTMLElement;
  const entry={prepare:async()=>{},preview:start,replay};
  queue.enqueue(event('down'),invalid,entry);
  expect(start).not.toHaveBeenCalled();
  queue.enqueue(event('down'),viewport,entry);
  await queue.tail;
  expect(replay).toHaveBeenCalledOnce();
});

it('a late transform cannot release its replacement and rejection leaves the next contact usable',async()=>{
  const failed=vi.fn(),queue=new DeferredInk(failed,vi.fn()),replay=vi.fn();
  let reject!:(reason:string)=>void;
  const ready=new Promise<boolean>((_,fail)=>{reject=fail;});
  queue.holdTransform(Promise.resolve(true));
  queue.holdTransform(ready);
  await Promise.resolve();
  expect(queue.transform?.ready).toBe(ready);
  queue.enqueue(event('down'),viewport,{preview:()=>undefined,prepare:async()=>{await ready;},replay});
  reject('cancelled');
  await queue.tail;
  expect(queue.transform).toBeUndefined();
  expect(failed).toHaveBeenCalledWith('cancelled');
  expect(replay).not.toHaveBeenCalled();
  queue.enqueue(event('down'),viewport,{preview:()=>undefined,prepare:async()=>{},replay});
  await queue.tail;
  expect(replay).toHaveBeenCalledOnce();
});

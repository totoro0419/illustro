import {expect,it,vi} from 'vitest';
import {DeferredInk} from './deferredInk';

const event=(type:string,id=1)=>({type,pointerId:id,preventDefault(){}} as PointerEvent);
const viewport={setPointerCapture(){}} as unknown as HTMLElement;
const preview=()=>({accept:vi.fn(),release:vi.fn(),close:vi.fn()});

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

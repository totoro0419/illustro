import {it,expect,vi} from 'vitest';
import {StorageQueue} from './storageQueue';

it('yields between completed batches to ordered edits, respecting a work switch and index publication',async()=>{
 const order:string[]=[];
 let finish!:()=>void;
 const done=new Promise<void>(r=>{finish=r;});
 const q=new StorageQueue<{type:string}>(async({type})=>{
  if(type==='store-projection-delta'){
   order.push('staged');
   await Promise.resolve();
   await q.checkpointBreak();
   order.push('publish');
  }else order.push(type);
  if(type==='flush')finish();
 });
 for(const type of ['store-projection-delta','protect','set-head','init','protect','flush'])q.post({type});
 await done;
 expect(order).toEqual(['staged','protect','set-head','publish','init','protect','flush']);
});

it('interrupts optional work on input and wakes immediately for mandatory recovery without a timer',async()=>{
 vi.useFakeTimers();
 try{
  const order:string[]=[];
  let finish!:()=>void;
  const done=new Promise<void>(r=>{finish=r;});
  const q=new StorageQueue<{type:string}>(async({type})=>{
   if(type==='store-projection-delta'){
    await Promise.resolve();
    await q.checkpointBreak();
    order.push('checkpoint');
    finish();
   }else order.push(type);
  });
  q.post({type:'store-projection-delta'});q.post({type:'projection-input'});
  await Promise.resolve();expect(vi.getTimerCount()).toBe(1);
  q.post({type:'protect'});await done;
  expect(order).toEqual(['protect','checkpoint']);expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers();}
});

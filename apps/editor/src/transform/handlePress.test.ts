import {expect,it} from 'vitest';
import {HandlePress} from './handlePress';

const sample=(type:string,pointerId:number,clientX:number)=>({type,pointerId,clientX} as PointerEvent);
it('records the latest position before every change of contacts',()=>{
 const queue=new HandlePress(()=>true);
 queue.down(sample('pointerdown',1,0));
 expect(queue.touching).toBe(true);
 for(let x=1;x<=10000;x++)queue.move(sample('pointermove',1,x));
 queue.down(sample('pointerdown',2,4));
 queue.move(sample('pointermove',1,11));queue.move(sample('pointermove',2,12));
 queue.up(sample('pointerup',2,13));queue.move(sample('pointermove',1,14));
 expect(queue.released).toBe(false);
 expect(queue.touching).toBe(true);
 expect(queue.take().map(e=>e.clientX)).toEqual([0,10000,4,11,12,13,14]);
});
it('keeps a released change when a later pinch is interrupted',()=>{
 const queue=new HandlePress(()=>true);
 queue.down(sample('pointerdown',1,0));queue.up(sample('pointerup',1,3));
 expect(queue.released).toBe(true);
 expect(queue.touching).toBe(false);
 expect(queue.cancel(1)).toBe(false); // automatic capture loss
 queue.down(sample('pointerdown',1,1));queue.down(sample('pointerdown',2,4));
 queue.up(sample('pointerup',2,7));
 expect(queue.cancel(1)).toBe(true);
 expect(queue.take().map(e=>e.clientX)).toEqual([0,3]);
});
it('never applies input after the tool or document changes',()=>{
 let current=true;
 const queue=new HandlePress(()=>current);
 queue.down(sample('pointerdown',1,0));current=false;
 expect(queue.take()).toEqual([]);
});
